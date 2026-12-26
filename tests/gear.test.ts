import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildAndInspect, type BuildOptions, type BuildResult } from "../src/blender.ts";
import type { ClaudeOptions } from "../src/claude.ts";
import { withGear } from "../src/gear.ts";
import { jobDir } from "../src/job.ts";
import { Library } from "../src/library.ts";
import { ROOT } from "../src/paths.ts";
import { Presets } from "../src/presets.ts";
import { Queue } from "../src/queue.ts";
import { drawing, fillRound, finishedJob, report, xyz } from "./helpers.ts";

const knight = readFileSync(join(xyz, "example.py"), "utf8"), sword = readFileSync(join(ROOT, "presets/base/item.py"), "utf8");
const roundShield = `from agine.mesh import R, T
META = {"name": "Round shield", "tags": [], "kind": "shield"}
def item(m):
    m.loft([(-.02, .2, .2), (.02, .2, .2)], "wood", "item", sides=10, M=T(0, -.16, 0) @ R(90, "X"))
    m.block((.10, .11, .05), "leather_dark", "item", T(0, -.10, 0))
`;
let home: string, library: Library, presets: Presets, queue: Queue, builds: { dir: string; script: string; preset: { triangle_budget: number; triangle_target?: number; motion: { stride: number } } }[], answer: BuildResult | undefined, asked: number;
const hang = (o: ClaudeOptions) => new Promise<never>((_, no) => { asked++; o.signal!.addEventListener("abort", () => no(o.signal!.reason)); });
let claude: (o: ClaudeOptions) => Promise<{ text: string; sessionId: string; costUsd: number }>;
beforeEach(() => {
  claude = hang;
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); builds = []; answer = undefined; asked = 0;
  const trash = async (p: string) => rmSync(p, { recursive: true });
  library = new Library(home, trash); presets = new Presets(home, trash); presets.seed();
  queue = new Queue(home, library, presets, {
    claude: (o) => claude(o),
    build: async (o: BuildOptions) => {
      builds.push({ dir: o.jobDir, script: readFileSync(join(o.jobDir, "character.py"), "utf8"), preset: JSON.parse(readFileSync(join(o.presetDir, "preset.json"), "utf8")) });
      if (answer) return answer;
      fillRound(o.outDir);
      return { ok: true, dir: o.outDir, report: report() };
    },
  });
  queue.start();
});
afterEach(async () => { await queue.stop(); rmSync(home, { recursive: true, force: true }); });

/** A finished model with a real script. */
function model(description: string, script: string, meta: object, more = {}) {
  const { meta: usual, ...rest } = report(), job = finishedJob(home, { description, ...more }, { ...rest, triangles: 400, meta: { ...usual, ...meta } });
  writeFileSync(join(jobDir(home, job.id), "rounds/1/character.py"), script);
  return library.addVersion(job)!.id;
}
const things = () => ({
  who: model("knight", knight, { name: "Knight", weapon_type: "one_handed" }, { triangles: 3000, options: { weapon: "one_handed", height: "tall" } }),
  sword: model("sword", sword, { name: "Guard's sword", body: "weapon", held: true, weapon_type: "heavy" }), shield: model("shield", roundShield, { name: "Round shield", body: "shield", held: true, weapon_type: "" }),
  chest: model("chest", "x", { name: "Chest", body: "item", held: false, weapon_type: "" }), torch: model("torch", sword, { name: "Torch", body: "item", held: true, weapon_type: "" }),
  wolf: model("wolf", "x", { name: "Wolf", body: "quadruped", weapon_type: "" }),
});
const done = async (n: number, id: string) => { for (let i = 0; i < 300 && library.get(id).versions.length < n; i++) await new Promise((r) => setTimeout(r, 10)); expect(library.get(id).versions).toHaveLength(n); };

test("gear is written once per hand, can be changed again, and taken away", () => {
  const one = withGear(knight, { weapon: { name: "Guard's sword\n#", script: sword, type: "one_handed" } }), two = withGear(one, { weapon: { name: "Torch", script: sword, type: "one_handed" } });
  expect(two.match(/gear: weapon/g)).toHaveLength(one.match(/gear: weapon/g)!.length);
  expect(two).not.toContain("Guard's sword (");
  const both = withGear(two, { shield: { name: "Round shield", script: roundShield } });
  expect(both).toContain("Torch"); expect(both).toContain("Round shield"); expect(both.startsWith(knight.trimEnd())).toBe(true);
  expect(withGear(both, { shield: null })).toMatch(/\nshield = None\n/);
  expect(withGear(both, { weapon: null })).toMatch(/"weapon_type": "unarmed"/);
});

test("a new version is made without Claude, also while Claude works on something else", async () => {
  const t = things();
  queue.create({ preset: "xyz", description: "someone slow" });
  for (let i = 0; i < 100 && !asked; i++) await new Promise((r) => setTimeout(r, 5));
  queue.gear({ model: t.who, version: 1, weapon: t.sword, shield: t.shield });
  await done(2, t.who);
  expect(asked).toBe(1);
  const v = library.get(t.who).versions[1]!;
  expect(v).toMatchObject({ status: "draft", request: "Guard's sword in the hand, Round shield on the arm", costUsd: 0, options: { height: "tall" } });
  expect(v.options).not.toHaveProperty("weapon");
  expect(builds[0]!.preset.triangle_budget).toBe(3000 + 400 + 400); expect(builds[0]!.preset.triangle_target).toBeUndefined();
  expect(builds[0]!.script).toMatch(/"weapon_type": "heavy"/);
  expect(library.get(t.who)).toMatchObject({ workJob: t.who, sessionId: "s-1", sessionCost: 1 });           // Claude's conversation goes on from where it was
  expect(existsSync(jobDir(home, v.jobId))).toBe(false);
  await library.remove(t.sword);
  expect(library.get(t.who).versions).toHaveLength(2);
});

test("a later change by Claude keeps the room the gear needs", async () => {
  const t = things();
  queue.gear({ model: t.who, version: 1, weapon: t.sword });
  await done(2, t.who);
  const job = queue.change({ model: t.who, version: 2, request: "red cape" });
  expect(job).toMatchObject({ limit: 3400 }); expect(job.triangles).toBeUndefined();
});

test("what does not fit is refused with a sentence", async () => {
  const t = things(), gear = (o: object, model = t.who) => () => queue.gear({ model, version: 1, ...o });
  expect(gear({})).toThrow(/Choose/);
  expect(gear({ weapon: t.chest })).toThrow(/cannot be held/);
  expect(gear({ weapon: t.shield })).toThrow(/shield/); expect(gear({ shield: t.sword })).toThrow(/not a shield/); expect(gear({ weapon: t.who })).toThrow(/cannot be held/);
  expect(gear({ weapon: t.sword }, t.wolf)).toThrow(/human-shaped/); expect(gear({ weapon: t.sword }, t.sword)).toThrow(/human-shaped/);
  const file = join(home, "models", t.sword, "model.json"); writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), preset: "other" }));
  expect(gear({ weapon: t.sword })).toThrow(/another preset/);
  queue.change({ model: t.who, version: 1, request: "hat" });
  expect(gear({ weapon: t.torch })).toThrow(/already in progress/);
});

test("a color the preset does not have is explained, and nothing is lost", async () => {
  const t = things();
  answer = { ok: false, error: { type: "KeyError", message: "unknown color 'moss'. The palette has: a, b", line: 3 } };
  const job = queue.gear({ model: t.who, version: 1, weapon: t.torch });
  for (let i = 0; i < 100 && queue.get(job.id)?.status !== "failed"; i++) await new Promise((r) => setTimeout(r, 10));
  expect(queue.get(job.id)!.message).toMatch(/color "moss".*version 1 of the preset/);
  expect(library.get(t.who).versions).toHaveLength(1);
});

test("the real build: a real sword and shield in the hands of a real character", async () => {
  const dir = join(home, "real"); mkdirSync(dir);
  writeFileSync(join(dir, "character.py"), withGear(knight, { weapon: { name: "Guard's sword", script: sword, type: "one_handed" }, shield: { name: "Round shield", script: roundShield } }));
  const r = await buildAndInspect({ jobDir: dir, outDir: join(home, "out"), presetDir: xyz });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  expect(r.report.meta.gear).toEqual(["weapon", "shield"]);
  expect(r.report.checks.filter((c) => !c.ok && !c.warn_only)).toEqual([]);
  writeFileSync(join(dir, "character.py"), withGear(knight, { weapon: null, shield: null }));
  expect(await buildAndInspect({ jobDir: dir, outDir: join(home, "out2"), presetDir: xyz })).toMatchObject({ ok: true, report: { meta: { gear: [], weapon_type: "unarmed" } } });
}, drawing(90_000));

test("the character keeps the movement that was chosen for it", async () => {
  const who = model("slow knight", knight, { name: "Knight" }, { options: { weapon: "one_handed", motion: { stride: .7 } } }), t = things();
  queue.gear({ model: who, version: 1, weapon: t.sword });
  await done(2, who);
  expect(builds[0]!.preset.motion.stride).toBe(.7);
});

test("changing gear again does not raise the limit each time", async () => {
  const t = things();
  for (let n = 1; n <= 3; n++) { queue.gear({ model: t.who, version: n, weapon: t.sword }); await done(n + 1, t.who); }
  expect(library.get(t.who).versions.map((v) => v.limit)).toEqual([undefined, 3400, 3400, 3400]);
  queue.gear({ model: t.who, version: 4, weapon: "none" });
  await done(5, t.who);
  expect(library.get(t.who).versions[4]!.limit).toBe(3000);
});

test("canceled gear leaves nothing behind", async () => {
  const t = things();
  answer = { ok: false, error: { type: "ValueError", message: "no" } } as BuildResult;
  const job = queue.gear({ model: t.who, version: 1, weapon: t.sword });
  for (let i = 0; i < 300 && queue.list()[0]?.status !== "failed"; i++) await new Promise((r) => setTimeout(r, 10));
  await queue.cancel(job.id);
  expect(existsSync(jobDir(home, job.id))).toBe(false);
});

test("a change may go against what was chosen at the start, and Claude cannot raise its own limits", async () => {
  const who = model("archer to be", knight, { name: "Knight", weapon_type: "bow" }, { triangles: 3000, options: { weapon: "heavy", shield: true, motion: { stride: .8 } } });
  claude = async (o) => {
    asked++;
    writeFileSync(join(o.cwd, "character.py"), `${knight}\n# a bow now`);
    const own = join(o.cwd, "preset/preset.json");
    if (existsSync(own)) writeFileSync(own, JSON.stringify({ ...JSON.parse(readFileSync(own, "utf8")), triangle_budget: 99_999 }));
    return { text: "done", sessionId: "s-1", costUsd: 1 };
  };
  queue.change({ model: who, version: 1, request: "give him a bow and take away the shield" });
  await done(2, who);
  expect(library.get(who).versions[1]).toMatchObject({ status: "draft", problems: [], options: { motion: { stride: .8 } } });
  expect(library.get(who).versions[1]!.options).not.toHaveProperty("weapon");
  expect(builds[0]!.preset).toMatchObject({ triangle_budget: 3000, motion: { stride: .8 } });
});
