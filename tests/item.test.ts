import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildAndInspect, type BuildOptions, type BuildResult } from "../src/blender.ts";
import type { ClaudeOptions } from "../src/claude.ts";
import { createJob, continueJob, jobDir, wishProblems } from "../src/job.ts";
import { Library } from "../src/library.ts";
import { ROOT } from "../src/paths.ts";
import { Presets } from "../src/presets.ts";
import { Queue } from "../src/queue.ts";
import { drawing, fillRound, report, xyz } from "./helpers.ts";

const { speeds: _, ...still } = report(), sword = { ...still, triangles: 500, height: .8, meta: { ...still.meta, name: "Sword", weapon_type: "one_handed", body: "weapon", held: true } };
let home: string, prompts: string[], builds: BuildOptions[], next: () => string;
const tools = {
  claude: async (o: ClaudeOptions) => {
    prompts.push(o.prompt);
    if (!/Every check passed/.test(o.prompt)) writeFileSync(join(o.cwd, "item.py"), next());
    return { sessionId: "s-1", text: "It is good.", costUsd: 1 };
  },
  build: async (o: BuildOptions): Promise<BuildResult> => {
    builds.push(o);
    fillRound(o.outDir, sword);
    writeFileSync(join(o.outDir, "character.py"), readFileSync(join(o.jobDir, "item.py"), "utf8"));
    return { ok: true, dir: o.outDir, report: sword };
  },
};
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); prompts = []; builds = []; let n = 0; next = () => `# ${++n}`; });
afterEach(() => rmSync(home, { recursive: true }));

test("Claude gets the guide for items, and nothing about bodies", async () => {
  const job = await continueJob(createJob({ home, presetDir: xyz, description: "a red-gem sword", body: "weapon", triangles: 300, options: { weapon: "one_handed" } }), { home, presetDir: xyz }, tools);
  expect(job.status).toBe("done");
  const dir = jobDir(home, job.id), guide = readFileSync(join(dir, "reference/ITEM.md"), "utf8");
  expect(guide).toMatch(/At most 300 triangles/); expect(guide).toMatch(/cloth_navy/); expect(guide).toMatch(/Chunky, friendly/); expect(guide).not.toMatch(/\{\{|parts\.head/);
  expect(existsSync(join(dir, "reference/item.py"))).toBe(true); expect(existsSync(join(dir, "reference/GUIDE.md"))).toBe(false);
  expect(prompts[0]).toMatch(/reference\/ITEM\.md/); expect(prompts[0]).toMatch(/item\.py/); expect(prompts[0]).toMatch(/"kind": "weapon"/); expect(prompts[0]).toMatch(/one_handed/);
  expect(prompts.join()).not.toMatch(/character\.py|cannot\.txt|two legs|shared part/);
  expect(builds[0]!.item).toBe(true);
  expect(JSON.parse(readFileSync(join(builds[0]!.presetDir, "preset.json"), "utf8"))).toMatchObject({ triangle_budget: 300, triangle_target: 300 });
});

test("without a number, the preset's own limit for items holds", async () => {
  await continueJob(createJob({ home, presetDir: xyz, description: "a potion", body: "item" }), { home, presetDir: xyz }, tools);
  const p = JSON.parse(readFileSync(join(builds[0]!.presetDir, "preset.json"), "utf8"));
  expect(p.triangle_budget).toBe(800); expect(p.triangle_target).toBeUndefined();
});

test("choices are checked", () => {
  expect(wishProblems({ weapon: "heavy" }, sword, "weapon").map((p) => p.id)).toEqual(["weapon"]);
  expect(wishProblems({ held: false }, { ...sword, meta: { ...sword.meta, body: "item" } }, "item").map((p) => p.id)).toEqual(["held"]);
  expect(wishProblems(undefined, sword, "shield")[0]!.detail).toMatch(/shield/);
  expect(wishProblems({ weapon: "one_handed" }, sword, "weapon")).toEqual([]);
});

test("an item reaches the library, and a change keeps its kind, number and choices", async () => {
  const library = new Library(home), presets = new Presets(home); presets.seed();
  const queue = new Queue(home, library, presets, tools); queue.start();
  const idle = async () => { for (let i = 0; i < 300 && queue.list().length; i++) await new Promise((r) => setTimeout(r, 10)); expect(queue.list()).toEqual([]); };
  const job = queue.create({ preset: "xyz", description: "a sword", body: "weapon", triangles: 300, options: { weapon: "one_handed" } });
  await idle();
  expect(library.get(job.id)).toMatchObject({ body: "weapon", weapon: "one_handed", versions: [{ body: "weapon", held: true, target: 300 }] });
  expect(library.get(job.id).versions[0]!.speeds).toBeUndefined();
  const before = builds.length;
  queue.change({ model: job.id, version: 1, request: "longer blade" });
  await idle();
  expect(builds.length).toBeGreaterThan(before); expect(builds.at(-1)!.item).toBe(true);
  expect(prompts.find((p) => p.includes("longer blade"))).toMatch(/item\.py/);
  expect(library.get(job.id).versions).toHaveLength(2);
  await queue.stop();
});

test("the real build of the example, inside the sandbox", async () => {
  const jobDir = join(home, "job"); fillRound(jobDir); writeFileSync(join(jobDir, "item.py"), readFileSync(join(ROOT, "presets/base/item.py"), "utf8"));
  const r = await buildAndInspect({ jobDir, outDir: join(home, "out"), presetDir: xyz, item: true });
  expect(r.ok && r.report.meta).toMatchObject({ body: "weapon", held: true });
  writeFileSync(join(jobDir, "item.py"), "x = 1\nitem = (\n");
  expect(await buildAndInspect({ jobDir, outDir: join(home, "out2"), presetDir: xyz, item: true })).toMatchObject({ ok: false, error: { type: "SyntaxError", line: 2 } });
}, drawing(60_000));
