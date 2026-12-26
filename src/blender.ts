import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Colors } from "./colors.ts";
import { remove } from "./files.ts";
import { KIT, ROOT, WINDOWS } from "./paths.ts";
import { runProcess } from "./process.ts";
import { helper, sandboxArgs } from "./windows/helper.ts";

export type Check = {
  id: string; ok: boolean; value: number; limit: number; unit: string; detail: string;
  frames: Record<string, number[]>; warn_only: boolean;
};
export type Report = {
  ok: boolean; checks: Check[]; triangles: number; height: number; /** Width, length and height of what stands in the world, in meters. */ size?: [number, number, number]; /** The speed in meters per second at which its wheels do not slip. */ drive?: number; /** Only for what walks. */ speeds?: { walk: number; run: number };
  meta: { name: string; tags: string[]; weapon_type: string; weapon_note?: string; body?: string; /** For an item: whether a character can hold it. */ held?: boolean; gear?: string[]; preset: string; preset_version: number;
    /** Of what stands in the world: see blender/agine/world.py. */ wheels?: number; moving?: { name: string; move: string }[]; clips?: Record<string, number> };
};
export type BuildError = { type: string; message: string; line?: number };
export type BuildResult = { ok: true; dir: string; report: Report } | { ok: false; error: BuildError };
export type BuildOptions = { jobDir: string; outDir: string; presetDir: string; /** Builds <jobDir>/item.py: a weapon, shield or item on its own. */ item?: boolean; /** Painted over the preset's colors. */ colors?: Colors; /** Takes <jobDir>/character.blend as it is instead of building it again. */ finished?: boolean; signal?: AbortSignal; timeoutMs?: number };

// the program itself, not the Homebrew wrapper script, so the sandbox can forbid starting anything else
export const BLENDER = WINDOWS ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Blender Foundation", "Blender 5.2", "blender.exe") : "/Applications/Blender.app/Contents/MacOS/Blender";
const MARK = "AGINE_ERROR ";

/** What Claude writes. In a finished version both are kept as character.py, so every version has the same files. */
export const scriptName = (item?: boolean) => item ? "item.py" : "character.py";

/** Builds <jobDir>/character.py into outDir, then checks and renders it. Generated code can only touch outDir. */
export async function buildAndInspect(o: BuildOptions): Promise<BuildResult> {
  mkdirSync(o.outDir, { recursive: true });
  const kit = realpathSync(KIT), own = join(o.presetDir, "kit"), buildKit = !o.item && existsSync(own) ? realpathSync(own) : kit;       // an approved preset keeps its own
  const out = realpathSync(o.outDir), preset = realpathSync(o.presetDir), blend = join(out, "character.blend");
  copyFileSync(join(o.jobDir, o.finished ? "character.py" : scriptName(o.item)), join(out, "character.py"));
  if (o.finished) copyFileSync(join(o.jobDir, "character.blend"), blend);
  const steps: { name: string; kit: string; args: string[]; makes?: string }[] = [
    ...(o.finished ? [] : [{ name: "build", kit: buildKit, args: ["-P", join(buildKit, o.item ? "build_item.py" : "build.py"), "--", out, preset], makes: blend }]),
    ...(o.colors ? [{ name: "recolor", kit, args: ["--disable-autoexec", "-P", join(kit, "recolor.py"), "--", blend, preset, JSON.stringify(o.colors)] }] : []),
    { name: "inspect", kit, args: ["--disable-autoexec", "-P", join(kit, o.item ? "inspect_item.py" : "inspect_blend.py"), "--", blend, out, preset], makes: join(out, "report.json") },
  ];
  for (const step of steps) {
    if (step.makes) remove(step.makes);          // also anything the generated code may have put there
    const error = await blender(step.name, step.args, out, preset, step.kit, o);
    if (error) return { ok: false, error };
    if (step.makes && !existsSync(step.makes)) return { ok: false, error: { type: "Crash", message: "Blender stopped before it finished" } };
  }
  return { ok: true, dir: out, report: JSON.parse(readFileSync(join(out, "report.json"), "utf8")) };
}

/** Writes the files for one engine from <versionDir>/character.blend. */
export function exportFiles(versionDir: string, out: string, engine: string) {
  const kit = realpathSync(KIT);
  return blender("export", ["--disable-autoexec", "-P", join(kit, "export.py"), "--", join(versionDir, "character.blend"), out, engine], out, versionDir, kit, {});
}

/** Says what to do when Blender, or what keeps it locked in, is not there. Call it before spending anything on a job. */
export function requireBlender() {
  if (!existsSync(program())) throw new Error(`Blender was not found at ${program()}. Install Blender 5.2 from blender.org, or set AGINE_BLENDER to where it is.`);
  if (WINDOWS) helper();
}
const program = () => process.env.AGINE_BLENDER ?? BLENDER;

function parse(text: string): BuildError | undefined {
  try {
    const e = JSON.parse(text);
    if (typeof e?.type === "string" && typeof e.message === "string") return { type: e.type, message: e.message, ...(typeof e.line === "number" ? { line: e.line } : {}) };
  } catch { /* the script printed something that only looks like an error line */ }
}

/** Generated code runs with this, so keys and tokens in the app's own environment stay out of it. */
// GALLIUM_DRIVER is for PCs that draw with Mesa instead of a graphics card, like those that run the tests
const KEPT = WINDOWS ? ["SystemRoot", "SystemDrive", "windir", "PATH", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "GALLIUM_DRIVER"] : ["PATH", "HOME", "USER", "LANG", "LC_ALL"];
const plainEnv = () => Object.fromEntries(KEPT.flatMap((k) => process.env[k] === undefined ? [] : [[k, process.env[k]]]));

/** What starts Blender locked in: sandbox-exec with sandbox.sb on macOS, and an AppContainer on Windows, which is equally strict for every step. */
function sandbox(step: string, file: string, out: string, preset: string, kit: string): [string, string[]] {
  if (WINDOWS) return [helper(), sandboxArgs([dirname(file), kit, preset], out, [file])];
  const params = { STEP: step, BLENDER: file, HOME: realpathSync(homedir()), JOB: out, KIT: kit, PRESET: preset };
  return ["/usr/bin/sandbox-exec", [...Object.entries(params).flatMap(([k, v]) => ["-D", `${k}=${v}`]), "-f", join(ROOT, "src/sandbox.sb"), file]];
}

/** Runs one script in Blender, inside the sandbox. The step "build" is the strictest, for generated code. */
export async function blender(step: string, args: string[], out: string, preset: string, kit: string, o: Pick<BuildOptions, "signal" | "timeoutMs">): Promise<BuildError | undefined> {
  let line: string | undefined;
  const temp = join(out, ".tmp"), timeoutMs = o.timeoutMs ?? (process.env.GALLIUM_DRIVER ? 600_000 : 120_000);        // without a graphics card, drawing takes long
  mkdirSync(temp, { recursive: true });
  const file = realpathSync(program());
  const [start, first] = sandbox(step, file, out, preset, kit), env = { ...plainEnv(), ...(WINDOWS ? { TEMP: temp, TMP: temp, BLENDER_USER_RESOURCES: temp } : { TMPDIR: temp }) };
  try {
    const r = await runProcess(start, [...first, "-b", "--factory-startup", ...args], { cwd: out, env, timeoutMs, signal: o.signal, onLine: (l) => { if (l.startsWith(MARK)) line ??= l; } });
    if (r.timedOut) return { type: "Timeout", message: `not finished after ${timeoutMs / 1000} seconds. Look for an endless loop or far too many shapes` };
    const said = line && parse(line.slice(MARK.length));
    if (said) return said;
    if (r.code !== 0) return { type: "Crash", message: `Blender stopped with code ${r.code}. ${(r.stderr.trim() || r.stdout.trim()).split("\n").slice(-3).join(" ")}`.trim() };
  } finally {
    remove(temp);
  }
}
