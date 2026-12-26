/** Where Blender and Claude Code are on this Mac. */
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { runProcess } from "./process.ts";

/** The oldest Blender the kit works with. */
export const OLDEST = "5.2";
// the program itself, not the Homebrew wrapper script, so the sandbox can forbid starting anything else
const INSIDE = "Contents/MacOS/Blender";

export type FoundBlender = { path?: string; /** Only known for an app. */ version?: string; old?: boolean };
let last: string | undefined;

/** The first Blender that is new enough, else an old one, else nothing. */
export async function findBlender(): Promise<FoundBlender> {
  const chosen = process.env.AGINE_BLENDER;
  if (chosen) return look(chosen.replace(/\/$/, "").endsWith(".app") ? join(chosen, INSIDE) : chosen);
  let old: FoundBlender | undefined;
  const seen = new Set<string>();
  const first = async (apps: string[]) => {
    for (const app of apps) {
      if (seen.has(app)) continue;
      seen.add(app);
      const found = await look(join(app, INSIDE));
      if (found.path && !found.old) return found;
      if (found.path) old ??= found;
    }
  };
  const found = await first(["/Applications/Blender.app", join(homedir(), "Applications/Blender.app")]) ?? await first(await spotlight()) ?? old ?? {};
  last = found.path;
  return found;
}

/** The program to start. Looks again only when the last one is gone. */
export async function blenderPath(): Promise<string> {
  if (!process.env.AGINE_BLENDER && last && existsSync(last)) return last;
  const { path } = await findBlender();
  if (!path) throw new Error("Blender was not found.");
  return path;
}

async function look(path: string): Promise<FoundBlender> {
  if (!existsSync(path)) return {};
  const app = appOf(path);
  if (!app) return { path };
  const r = await runProcess("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents/Info.plist")], { timeoutMs: 5000 });
  const version = r.code === 0 ? /^\d+\.\d+(\.\d+)?/.exec(r.stdout.trim())?.[0] : undefined;
  return { path, ...(version ? { version, old: older(version, OLDEST) } : {}) };
}

/** The app a program is in, if it is in one. */
export const appOf = (path: string) => /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(path)?.[1];

export function older(a: string, b: string) {
  const [x = 0, y = 0] = a.split(".").map(Number), [major = 0, minor = 0] = b.split(".").map(Number);
  return x < major || (x === major && y < minor);
}

/** Finds a Blender that was renamed or put somewhere else. One in the Trash or on a disk image will soon be gone. */
async function spotlight() {
  const r = await runProcess("/usr/bin/mdfind", ["kMDItemCFBundleIdentifier == 'org.blenderfoundation.blender'"], { timeoutMs: 5000 });
  return r.stdout.split("\n").filter((p) => p.endsWith(".app") && !p.includes("/.Trash/") && !p.startsWith("/Volumes/")).sort();
}

/** The places the installers use, for when Claude Code was installed after this terminal was opened. */
const claudePlaces = () => [join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", dirname(process.execPath), join(homedir(), ".claude/local"), join(homedir(), ".npm-global/bin")];

/** The program to start. When it is nowhere, starting it by this name fails with ENOENT. */
export function claudePath(): string {
  if (process.env.AGINE_CLAUDE) return process.env.AGINE_CLAUDE;
  return claudeIn((process.env.PATH ?? "").split(delimiter).filter(Boolean)) ?? claudeIn(claudePlaces()) ?? "claude";
}

function claudeIn(folders: string[]) {
  return folders.map((f) => join(f, "claude")).find((p) => { try { accessSync(p, constants.X_OK); return statSync(p).isFile(); } catch { return false; } });
}

/** What to type in a terminal to sign in. */
export function signInCommand() {
  const path = claudePath(), known = path === "claude" || (process.env.PATH ?? "").split(delimiter).includes(dirname(path));
  const quoted = /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
  return `${known ? "claude" : quoted} auth login`;
}
