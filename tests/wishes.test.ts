import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildOptions, Report } from "../src/blender.ts";
import type { ClaudeOptions } from "../src/claude.ts";
import { runJob, wishProblems, type JobOptions } from "../src/job.ts";
import { Library } from "../src/library.ts";
import type { Options } from "../src/options.ts";
import { Presets } from "../src/presets.ts";
import { Queue } from "../src/queue.ts";
import { fillRound, report, xyz } from "./helpers.ts";

let home: string, prompts: string[], builds: { preset: Record<string, unknown>; dir: string }[], made: Report;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); prompts = []; builds = []; made = report(); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

const tools = {
  claude: async (o: ClaudeOptions) => {
    prompts.push(o.prompt);
    if (!o.prompt.includes("was built")) writeFileSync(join(o.cwd, "character.py"), `# ${prompts.length}`);
    return { sessionId: "s-1", text: "ok", costUsd: 1 };
  },
  build: async (o: BuildOptions) => {
    builds.push({ preset: JSON.parse(readFileSync(join(o.presetDir, "preset.json"), "utf8")), dir: o.presetDir });
    fillRound(o.outDir, made);
    return { ok: true as const, dir: o.outDir, report: made };
  },
};
const job = (more: Partial<JobOptions> = {}) => runJob({ description: "an old smith", presetDir: xyz, home, ...more }, tools);
const check = (id: string, warn_only: boolean) => ({ id, ok: false, warn_only, detail: `${id} detail`, value: 1, limit: 0, unit: "", frames: {} });

test("without choices the preset itself is used", async () => {
  await job();
  expect(builds[0]!.dir).toBe(xyz);
  expect(prompts[0]).not.toMatch(/The user chose/);
});

test("the chosen triangles and movement reach the build and Claude", async () => {
  const s = await job({ triangles: 1500, options: { motion: { stride: .8 } } });
  expect(s).toMatchObject({ triangles: 1500, options: { motion: { stride: .8 } } });
  expect(builds[0]!.preset).toMatchObject({ triangle_budget: 1500, triangle_target: 1500, motion: { stride: .8, bounce: 1, lean: 1 } });
  expect(builds[0]!.dir).toBe(join(home, "jobs", s.id, "preset"));                // beside the rounds, where generated code cannot write
  expect(existsSync(join(builds[0]!.dir, "parts.py"))).toBe(true);
  expect(existsSync(join(builds[0]!.dir, "samples"))).toBe(false);
  expect(prompts[0]).toMatch(/1,500 triangles/);
  expect(prompts[0]).toMatch(/1,050/);
  expect(readFileSync(join(home, "jobs", s.id, "reference/GUIDE.md"), "utf8")).toMatch(/At most 1,500 triangles/);
});

test("every option is in the first message, and wins over the description", async () => {
  await job({ options: { height: "tall", build: "slim", age: "old", colors: ["cloth_red", "steel"], weapon: "heavy", shield: false } });
  for (const part of ["tall", "slim", "old", "cloth_red, steel", '"heavy"', "no shield", /instead of what the description says/]) expect(prompts[0]).toMatch(part);
});

test("too few triangles are told to Claude but do not fail the round", async () => {
  made = report({ checks: [check("triangles_used", true), check("cloth_legs", true)] });
  const s = await job({ triangles: 5000 });
  expect(s.status).toBe("done");
  expect(s.rounds[0]).toMatchObject({ failed: [], notes: ["triangles_used detail"] });
  expect(prompts[1]).toContain("triangles_used detail");
  expect(prompts[1]).toContain("Every check passed");
});

test("a limit that is too low for the description ends as a draft with the problem", async () => {
  made = report({ checks: [check("triangles", false)] });
  const s = await job({ triangles: 500 });
  expect(s.status).toBe("done_with_problems");
  expect(s.rounds.at(-1)!.failed).toEqual([{ id: "triangles", detail: "triangles detail" }]);
});

test("another weapon or a missing shield is a problem", async () => {
  const has = (weapon_type: string, gear: string[], body?: string) => ({ ...report(), meta: { ...report().meta, weapon_type, gear, ...(body ? { body } : {}) } });
  const wrong = (o: Options, r: Report) => wishProblems(o, r).map((p) => p.id);
  expect(wrong({ weapon: "bow", shield: true }, has("heavy", ["weapon"]))).toEqual(["weapon", "shield"]);
  expect(wrong({ weapon: "heavy", shield: false }, has("heavy", ["weapon"]))).toEqual([]);
  expect(wrong({ shield: false }, has("one_handed", ["weapon", "shield"]))).toEqual(["shield"]);
  expect(wrong({ weapon: "bow" }, has("", [], "quadruped"))).toEqual([]);          // Claude picked four legs, which cannot hold anything
  expect((await job({ options: { weapon: "bow" } })).rounds[0]!.failed[0]).toMatchObject({ id: "weapon" });
});

test("a change keeps the number and the options until another number is chosen", async () => {
  const library = new Library(home), presets = new Presets(home), q = new Queue(home, library, presets, tools);
  presets.seed();
  q.start();
  const until = async (n: number) => { for (let i = 0; i < 200 && (library.list()[0]?.versions.length ?? 0) < n; i++) await new Promise((r) => setTimeout(r, 10)); return library.list()[0]!; };
  q.create({ preset: "xyz", description: "a smith", triangles: 2000, options: { age: "old", motion: { lean: 1.2 } } });
  let m = await until(1);
  expect(m.versions[0]).toMatchObject({ target: 2000, options: { age: "old", motion: { lean: 1.2 } } });
  q.change({ model: m.id, version: 1, request: "longer beard" });
  m = await until(2);
  expect(builds.at(-1)!.preset).toMatchObject({ triangle_target: 2000, motion: { lean: 1.2 } });
  q.change({ model: m.id, version: 2, request: "", triangles: 900 });
  m = await until(3);
  expect(m.versions[2]).toMatchObject({ target: 900, options: { age: "old" }, request: "Use about 900 triangles." });
  expect(builds.at(-1)!.preset).toMatchObject({ triangle_budget: 900 });
  expect(prompts.some((p) => /Use about 900 triangles/.test(p) && /900 triangles, gear included/.test(p))).toBe(true);
  await q.stop();
});
