import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BuildResult, Report } from "../src/blender.ts";
import { createChange, createJob, jobDir, saveJob, type JobState } from "../src/job.ts";
import { ROOT, WINDOWS } from "../src/paths.ts";
import type { PresetBuild } from "../src/preset-build.ts";

export const xyz = join(ROOT, "presets/xyz");
export const report = (more = {}): Report => ({
  ok: true, triangles: 3000, height: 1.7, speeds: { walk: .7, run: 2 }, checks: [],
  meta: { name: "Old Smith", tags: ["old", "smith"], weapon_type: "heavy", preset: "XYZ", preset_version: 1 }, ...more,
});
export const FILES = ["character.py", "character.blend", "character.glb", "thumb.png", "still.png", "motion.png"];

/** A time limit for tests that draw. Without a graphics card that takes much longer. */
export const drawing = (ms: number) => process.env.GALLIUM_DRIVER ? ms * 5 : ms;

/** The processes that still have this folder in their command line. */
export function leftovers(dir: string) {
  if (WINDOWS) return execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($env:LEFT_IN) } | ForEach-Object { $_.Name }"], { encoding: "utf8", env: { ...process.env, LEFT_IN: dir } }).trim();
  try { return execFileSync("pgrep", ["-f", dir], { encoding: "utf8" }).trim(); } catch { return ""; }
}

/** What a build leaves behind. */
export function fillRound(dir: string, r = report()) {
  mkdirSync(dir, { recursive: true });
  for (const f of FILES) writeFileSync(join(dir, f), `${f} of ${dir}`);
  writeFileSync(join(dir, "report.json"), JSON.stringify(r));
}
export const fakeBuild = async (o: { outDir: string }): Promise<BuildResult> => { fillRound(o.outDir); return { ok: true, dir: o.outDir, report: report() }; };

/** A job that ended well, with its files, without running anything. */
export function finishedJob(home: string, more: Partial<JobState> = {}, r = report()) {
  const job: JobState = {
    ...createJob({ description: "an old blacksmith", presetDir: xyz, home }), status: "done", sessionId: "s-1", sessionCost: 1, costUsd: 1, bestRound: 1,
    rounds: [{ n: 1, seconds: 1, failed: [] }], ...more,
  };
  fillRound(join(jobDir(home, job.workJob), "rounds", String(job.bestRound)), r);
  saveJob(home, job);
  return job;
}
export function finishedChange(home: string, modelId: string, workJob: string, n: number, r = report()) {
  const job: JobState = {
    ...createChange({ home, presetDir: xyz, request: "longer beard", script: "x", version: 1, model: { id: modelId, workJob, description: "an old blacksmith" } }),
    status: "done", sessionId: "s-2", sessionCost: 3, costUsd: 2, bestRound: n, rounds: [{ n, seconds: 1, failed: [] }],
  };
  fillRound(join(jobDir(home, workJob), "rounds", String(n)), r);
  saveJob(home, job);
  return job;
}

/** Stands in for the preset build: a complete preset folder and both samples. */
export async function fakePresetBuild(o: PresetBuild): Promise<BuildResult> {
  mkdirSync(join(o.outDir, "preset"), { recursive: true });
  for (const f of ["GUIDE.md", "parts.py", "example.py", "stocky.py", "STYLE.md"]) writeFileSync(join(o.outDir, "preset", f), f);
  writeFileSync(join(o.outDir, "preset/preset.json"), JSON.stringify({ name: o.name, version: o.version, palette: { a: "FFFFFF" }, metals: [], motion: {}, triangle_budget: 3000, rules: ["r"], bodies: ["humanoid"] }));
  for (const s of ["slim", "stocky"]) fillRound(join(o.outDir, s));
  return { ok: true, dir: "", report: report() };
}
