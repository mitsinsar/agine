import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { KIT, ROOT } from "./paths.ts";
import { runProcess } from "./process.ts";

export type Check = {
  id: string; ok: boolean; value: number; limit: number; unit: string; detail: string;
  frames: Record<string, number[]>; warn_only: boolean;
};
export type Report = {
  ok: boolean; checks: Check[]; triangles: number; height: number; speeds: { walk: number; run: number };
  meta: { name: string; tags: string[]; weapon_type: string; preset: string; preset_version: number };
};
export type BuildError = { type: string; message: string; line?: number };
export type BuildResult = { ok: true; dir: string; report: Report } | { ok: false; error: BuildError };
export type BuildOptions = { jobDir: string; outDir: string; presetDir: string; signal?: AbortSignal; timeoutMs?: number };

// the program itself, not the Homebrew wrapper script, so the sandbox can forbid starting anything else
export const BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender";
const MARK = "AGINE_ERROR ";

/** Builds <jobDir>/character.py into outDir, then checks and renders it. Generated code can only touch outDir. */
export async function buildAndInspect(o: BuildOptions): Promise<BuildResult> {
  mkdirSync(o.outDir, { recursive: true });
  const out = realpathSync(o.outDir), preset = realpathSync(o.presetDir), blend = join(out, "character.blend");
  copyFileSync(join(o.jobDir, "character.py"), join(out, "character.py"));
  for (const old of ["character.blend", "report.json"]) rmSync(join(out, old), { force: true });

  const steps = [
    { args: ["-P", join(KIT, "build.py"), "--", out, preset], makes: blend },
    { args: ["--disable-autoexec", "-P", join(KIT, "inspect_blend.py"), "--", blend, out, preset], makes: join(out, "report.json") },
  ];
  for (const step of steps) {
    const error = await blender(step.args, out, preset, o);
    if (error) return { ok: false, error };
    if (!existsSync(step.makes)) return { ok: false, error: { type: "Crash", message: "Blender stopped before it finished" } };
  }
  return { ok: true, dir: out, report: JSON.parse(readFileSync(join(out, "report.json"), "utf8")) };
}

async function blender(args: string[], out: string, preset: string, o: BuildOptions): Promise<BuildError | undefined> {
  const temp = join(out, ".tmp"), timeoutMs = o.timeoutMs ?? 120_000;
  mkdirSync(temp, { recursive: true });
  const program = realpathSync(process.env.AGINE_BLENDER ?? BLENDER);
  const params = { BLENDER: program, HOME: realpathSync(homedir()), JOB: out, KIT: realpathSync(KIT), PRESET: preset };
  try {
    const r = await runProcess("/usr/bin/sandbox-exec", [
      ...Object.entries(params).flatMap(([k, v]) => ["-D", `${k}=${v}`]), "-f", join(ROOT, "src/sandbox.sb"),
      program, "-b", "--factory-startup", ...args,
    ], { cwd: out, env: { ...process.env, TMPDIR: temp }, timeoutMs, signal: o.signal });
    if (r.timedOut) return { type: "Timeout", message: `not finished after ${timeoutMs / 1000} seconds. Look for an endless loop or far too many shapes` };
    const line = r.stdout.split("\n").find((l) => l.startsWith(MARK));
    if (line) {
      const e = JSON.parse(line.slice(MARK.length));
      return { type: e.type, message: e.message, ...(e.line ? { line: e.line } : {}) };
    }
    if (r.code !== 0) return { type: "Crash", message: `Blender stopped with code ${r.code}. ${r.stderr.trim().split("\n").slice(-3).join(" ")}`.trim() };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
