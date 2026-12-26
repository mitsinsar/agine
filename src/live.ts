import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { blender } from "./blender.ts";
import type { Colors } from "./colors.ts";
import { remove } from "./files.ts";
import { KIT } from "./paths.ts";

/** n goes up by one with every new picture of the same job. */
export type LiveView = { n: number; glb: Buffer };
export type OnLive = (view: LiveView | undefined) => void;
type Preview = { text: string; dir: string; presetDir: string; item?: boolean; /** What the owner painted. */ colors?: Colors; signal?: AbortSignal };
type LiveOptions = Omit<Preview, "text" | "signal"> & { /** The file to follow. */ script: string; onLive: OnLive; draw?: (o: Preview) => Promise<Buffer | undefined>; restMs?: number };

const LONGEST_MS = 10_000, LARGEST = 10_000_000;

/**
 * Draws a script while Claude is still writing it: one preview at a time, always of the newest text.
 * It is only for show. It never throws, nothing waits for it, and the real build never sees what it made.
 */
export class Live {
  private o: LiveOptions;
  private text = "";
  private drawn = "";
  private view: LiveView | undefined;
  private n = 0;
  private stop: AbortController | undefined;
  private rest: NodeJS.Timeout | undefined;
  private busy: Promise<void> = Promise.resolve();
  private ended = false;
  constructor(o: LiveOptions) { this.o = o; }

  draft = (file: string, text: string, done: boolean) => {
    if (this.ended || !this.follows(file)) return;
    // the statement at the end says that everything before it is finished, also a loop
    const now = done ? `${text}\npass\n` : text.slice(0, text.lastIndexOf("\n") + 1);
    if (now.length < this.text.length) this.pause();                      // it writes the file again from the start
    this.text = now;
    this.next();
  };

  /** Stops what is being drawn. The last preview stays until there is something better. */
  pause() {
    this.stop?.abort();
    this.stop = undefined;
    clearTimeout(this.rest);
    this.rest = undefined;
    this.text = this.drawn = "";
  }

  /** The real build is there. */
  clear() {
    this.pause();
    if (this.view) this.o.onLive(this.view = undefined);
  }

  /** Waits until nothing runs and the folder is gone. */
  async end() {
    this.ended = true;
    this.clear();
    await this.busy;
  }

  private follows(file: string) {
    const { script } = this.o;
    if (basename(file) !== basename(script)) return false;
    try { return realpathSync(dirname(resolve(dirname(script), file))) === realpathSync(dirname(script)); } catch { return false; }
  }

  private next() {
    if (this.stop || this.rest || !worthDrawing(this.drawn, this.text)) return;
    const { dir, presetDir, item, colors, draw = drawPreview, restMs = 1000 } = this.o, text = this.drawn = this.text, stop = this.stop = new AbortController(), before = this.busy;
    this.busy = (async () => {
      await before;                                                       // a stopped one still has to clean up the folder
      const began = Date.now();
      const glb = stop.signal.aborted ? undefined : await draw({ text, dir, presetDir, item, colors, signal: stop.signal }).catch(() => undefined);
      if (stop.signal.aborted) return;
      this.stop = undefined;
      // at least half of the time is left to the rest of the computer, and the page is not told more than about once a second
      this.rest = setTimeout(() => { this.rest = undefined; this.next(); }, Math.max(restMs, Date.now() - began));
      if (glb && !this.view?.glb.equals(glb)) this.o.onLive(this.view = { n: ++this.n, glb });
    })();
  }
}

/** Only new whole lines inside a function can add a shape, and only once one of the drawing functions has begun. */
export function worthDrawing(drawn: string, text: string) {
  return /^def (body|weapon|shield|item)\b/m.test(text) && /^[ \t].*\(/m.test(text.startsWith(drawn) ? text.slice(drawn.length) : text);
}

/** Runs the unfinished script like the real build, in the same sandbox but in a folder of its own that is gone afterwards. */
export async function drawPreview(o: Preview): Promise<Buffer | undefined> {
  const folder = join(o.dir, "live");
  remove(folder);
  mkdirSync(folder, { recursive: true });
  try {
    const out = realpathSync(folder), kit = realpathSync(KIT), preset = realpathSync(o.presetDir), own = join(preset, "kit");
    writeFileSync(join(out, "character.py"), o.text);
    const args = ["-P", join(kit, "preview.py"), "--", out, preset, !o.item && existsSync(own) ? realpathSync(own) : kit, o.item ? "item" : "character", JSON.stringify(o.colors ?? {})];
    if (await blender("build", args, out, preset, kit, { signal: o.signal, timeoutMs: LONGEST_MS })) return;
    return readGlb(join(out, "live.glb"));
  } finally { remove(folder); }
}

/**
 * Generated code could have written this file itself, and unlike it the app may read everything.
 * So links are not followed, and only a model that brings all of its data along is passed on.
 */
export function readGlb(path: string): Buffer | undefined {
  let file: number | undefined;
  try {
    if (!lstatSync(path).isFile()) return;                             // Windows has no O_NOFOLLOW. Whatever could change it is gone by now
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const about = fstatSync(file);
    if (!about.isFile() || about.size < 20 || about.size > LARGEST) return;
    const glb = readFileSync(file);
    if (glb.toString("latin1", 0, 4) !== "glTF" || glb.readUInt32LE(4) !== 2 || glb.readUInt32LE(8) !== glb.length || glb.toString("latin1", 16, 20) !== "JSON") return;
    const { meshes, buffers = [], images = [] } = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
    return meshes?.length && [...buffers, ...images].every((x) => x.uri === undefined) ? glb : undefined;
  } catch { return; } finally { if (file !== undefined) closeSync(file); }
}
