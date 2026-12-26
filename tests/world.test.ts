import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildAndInspect, type BuildOptions, type BuildResult, type Report } from "../src/blender.ts";
import type { ClaudeOptions } from "../src/claude.ts";
import { usedColors } from "../src/colors.ts";
import { continueJob, createJob, jobDir, wishProblems } from "../src/job.ts";
import { Library } from "../src/library.ts";
import { fromSlider, isItemKind, kindOf, LIMITS, OPTIONS_FOR, rangeOf, readOptions, readTriangles, toSlider, usualTriangles, WORLD_KINDS } from "../src/options.ts";
import { ROOT } from "../src/paths.ts";
import { Presets } from "../src/presets.ts";
import { Queue } from "../src/queue.ts";
import { drawing, fillRound, report, xyz } from "./helpers.ts";

const { speeds: _, ...still } = report();
const cart: Report = { ...still, triangles: 900, height: 1.6, size: [1.6, 2.5, 1.6], drive: 3.1, meta: { ...still.meta, name: "Cart", weapon_type: "none", body: "vehicle", held: false, wheels: 2, moving: [{ name: "wheel_left", move: "roll" }, { name: "wheel_right", move: "roll" }], clips: { drive: 60 } } };
let home: string, prompts: string[], builds: BuildOptions[], budgets: Record<string, number>[], n: number;
const tools = {
  claude: async (o: ClaudeOptions) => {
    prompts.push(o.prompt);
    if (!/Every check passed/.test(o.prompt)) writeFileSync(join(o.cwd, "item.py"), `# ${++n}`);
    return { sessionId: "s-1", text: "It is good.", costUsd: 1 };
  },
  build: async (o: BuildOptions): Promise<BuildResult> => {
    builds.push(o); budgets.push(JSON.parse(readFileSync(join(o.presetDir, "preset.json"), "utf8")));
    fillRound(o.outDir, cart);
    return { ok: true, dir: o.outDir, report: cart };
  },
};
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); prompts = []; builds = []; budgets = []; n = 0; });
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("every kind has a range, a usual number and options", () => {
  for (const k of WORLD_KINDS) {
    const [low, high] = LIMITS[rangeOf(k)], usual = usualTriangles(k, { budget: 5000 });
    expect(isItemKind(k)).toBe(true); expect(OPTIONS_FOR[k]).toContain("size"); expect(OPTIONS_FOR[k]).not.toContain("held");
    expect(usual).toBeGreaterThan(low); expect(usual).toBeLessThan(high);
    expect(usualTriangles(k, { budget: 500 })).toBeGreaterThanOrEqual(low); expect(usualTriangles(k, { budget: 20_000 })).toBeLessThanOrEqual(high);
    expect(readTriangles(high, k)).toBe(high); expect(() => readTriangles(low - 1, k)).toThrow(/Choose from/);
    expect(fromSlider(toSlider(usual, k), k) / usual).toBeCloseTo(1, 1);
  }
  expect(usualTriangles("item", { budget: 5000, itemBudget: 300 })).toBe(300); expect(usualTriangles("weapon", { budget: 5000 })).toBe(800); expect(usualTriangles("humanoid", { budget: 5000 })).toBe(5000);
});

test("an old item that stands on the floor is listed as a prop, and nothing else changes", () => {
  expect([kindOf("item", false), kindOf("item", true), kindOf("item"), kindOf("weapon", true), kindOf("building", false)]).toEqual(["prop", "item", "item", "weapon", "building"]);
});

test("the choices are read and checked", () => {
  expect(readOptions({ wheels: "two", condition: "worn", size: "small", colors: ["wood"] }, "vehicle", ["wood"])).toEqual({ wheels: "two", condition: "worn", size: "small", colors: ["wood"] });
  expect(() => readOptions({ wheels: "two" }, "building", [])).toThrow(/does not exist/); expect(() => readOptions({ wheels: "nine" }, "vehicle", [])).toThrow(/cannot be chosen/); expect(() => readOptions({ moves: "yes" }, "prop", [])).toThrow(/yes or no/);
  const ids = (...a: Parameters<typeof wishProblems>) => wishProblems(...a).map((p) => p.id);
  expect(ids({ wheels: "two" }, cart, "vehicle")).toEqual([]); expect(ids({ wheels: "four" }, cart, "vehicle")).toEqual(["wheels"]); expect(ids({ wheels: "none" }, cart, "vehicle")).toEqual(["wheels"]);
  expect(ids({ moves: false }, { ...cart, meta: { ...cart.meta, body: "prop" } }, "prop")).toEqual(["moves"]); expect(ids({ moves: true }, { ...cart, meta: { ...cart.meta, body: "prop", moving: [] } }, "prop")).toEqual(["moves"]);
  expect(ids(undefined, cart, "building")).toEqual(["kind"]);
});

test("Claude gets the guide and the example of the kind, joined with the style", async () => {
  for (const [body, inside, example] of [["building", /## Buildings/, "Cottage|cottage"], ["nature", /## Nature/, "apple"], ["vehicle", /"wheels": 4/, "wheel_"], ["prop", /## Props/, "chest"]] as const) {
    prompts = []; budgets = [];
    const job = await continueJob(createJob({ home, presetDir: xyz, description: "something old", body }), { home, presetDir: xyz }, { ...tools, maxBuilds: 1 }), dir = join(jobDir(home, job.id), "reference");
    const guide = readFileSync(join(dir, "ITEM.md"), "utf8");
    expect(guide).toMatch(inside); expect(guide).toMatch(/Chunky, friendly/); expect(guide).toMatch(/cloth_navy/); expect(guide).toMatch(/shine like metal: steel, steel_dark, gold\./); expect(guide).toMatch(new RegExp(`At most ${usualTriangles(body, { budget: 5000 }).toLocaleString("en-US")} triangles`)); expect(guide).not.toMatch(/\{\{|undefined|parts\.head/);
    expect(readFileSync(join(dir, "item.py"), "utf8")).toMatch(new RegExp(example));
    expect(prompts[0]).toMatch(new RegExp(`"kind": "${body}"`)); expect(prompts.join()).not.toMatch(/undefined|character\.py|two legs|in the hand of/);
    expect(budgets[0]!.triangle_budget).toBe(usualTriangles(body, { budget: 5000 }));
  }
});

test("a cart reaches the library with its size and parts, a change forgets the wheels, and nobody can hold it", async () => {
  const library = new Library(home), presets = new Presets(home); presets.seed();
  const queue = new Queue(home, library, presets, tools); queue.start();
  const idle = async () => { for (let i = 0; i < 300 && queue.list().length; i++) await new Promise((r) => setTimeout(r, 10)); expect(queue.list()).toEqual([]); };
  const job = queue.create({ preset: "xyz", description: "a cart", body: "vehicle", options: { wheels: "two", size: "small" } });
  await idle();
  expect(library.get(job.id)).toMatchObject({ body: "vehicle", versions: [{ problems: [], size: [1.6, 2.5, 1.6], drive: 3.1, moving: [{ name: "wheel_left", move: "roll" }, { name: "wheel_right", move: "roll" }] }] });
  queue.change({ model: job.id, version: 1, request: "four wheels" });
  await idle();
  expect(library.get(job.id).versions.map((v) => v.options)).toEqual([{ wheels: "two", size: "small" }, { size: "small" }]);
  expect(() => (queue as unknown as { take(w: unknown, s: string, id: string): unknown }).take({ preset: "xyz" }, "weapon", job.id)).toThrow(/cannot be held/);
});

test("a car is built in the sandbox, and its doors and wheels are painted with it", { timeout: drawing(120_000) }, async () => {
  copyFileSync(join(ROOT, "presets/base/world/vehicle.py"), join(home, "item.py"));
  const r = await buildAndInspect({ jobDir: home, outDir: join(home, "out"), presetDir: xyz, item: true, colors: { item: { cloth_red: "3A7A5A" } } });
  expect(r, r.ok ? "" : r.error.message).toMatchObject({ ok: true, report: { meta: { body: "vehicle", wheels: 4, held: false }, drive: expect.closeTo(2.24, 1), size: [expect.any(Number), expect.any(Number), expect.any(Number)] } });
  const palette = JSON.parse(readFileSync(join(xyz, "preset.json"), "utf8")).palette;
  const [used, ...rest] = usedColors(readFileSync(join(home, "out/character.glb")), palette);
  expect(rest).toEqual([]); expect(used!.part).toBe("item");
  expect(used!.colors).toEqual(expect.arrayContaining(["cloth_red", "ink", "steel_dark"]));             // the tires are only on the wheels
  expect(new Set(used!.colors).size).toBe(used!.colors.length);
});
