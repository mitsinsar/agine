import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildOptions } from "../src/blender.ts";
import type { ClaudeOptions } from "../src/claude.ts";
import { describeColors, readColors, sameColors, usedColors } from "../src/colors.ts";
import { jobDir } from "../src/job.ts";
import { Library } from "../src/library.ts";
import { ROOT } from "../src/paths.ts";
import { Presets } from "../src/presets.ts";
import { changePrompt } from "../src/prompts.ts";
import { Queue } from "../src/queue.ts";
import { fillRound, finishedJob, report, xyz } from "./helpers.ts";

const palette: Record<string, string> = JSON.parse(readFileSync(join(xyz, "preset.json"), "utf8")).palette, sword = readFileSync(join(ROOT, "presets/base/item.py"), "utf8");
let home: string, library: Library, queue: Queue, builds: (BuildOptions & { files: boolean; budget: number })[], prompts: string[], fail = false;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); builds = []; prompts = []; fail = false;
  const trash = async (p: string) => rmSync(p, { recursive: true }), presets = new Presets(home, trash);
  library = new Library(home, trash); presets.seed();
  queue = new Queue(home, library, presets, {
    claude: async (o: ClaudeOptions) => { prompts.push(o.prompt); if (!o.prompt.includes("was built")) writeFileSync(join(o.cwd, "character.py"), `# ${Math.random()}`); return { sessionId: "s-1", text: "ok", costUsd: 1 }; },
    build: async (o: BuildOptions) => {
      builds.push({ ...o, files: existsSync(join(o.jobDir, "character.blend")), budget: JSON.parse(readFileSync(join(o.presetDir, "preset.json"), "utf8")).triangle_budget });
      if (fail) return { ok: false, error: { type: "Crash", message: "Blender stopped" } };
      const usual = report(), made = { ...usual, meta: { ...usual.meta, ...(o.item ? { body: "weapon", held: true } : {}) } };
      fillRound(o.outDir, made);
      return { ok: true, dir: o.outDir, report: made };
    },
  });
  queue.start();
});
afterEach(async () => { await queue.stop(); rmSync(home, { recursive: true, force: true }); });

function model(more = {}, meta = {}) {
  const usual = report(), job = finishedJob(home, more, { ...usual, meta: { ...usual.meta, ...meta } });
  writeFileSync(join(jobDir(home, job.id), "rounds/1/character.py"), sword);
  return library.addVersion(job)!.id;
}
const done = async (n: number, id: string) => { for (let i = 0; i < 300 && (library.get(id).versions.length < n || queue.list().length); i++) await new Promise((r) => setTimeout(r, 10)); expect(library.get(id).versions).toHaveLength(n); };

test("only real changes are kept, and nonsense is refused", () => {
  expect(readColors({ body: { skin: "7c9a4e", wood: palette.wood!.toLowerCase() }, weapon: { wood: palette.wood } }, palette)).toEqual({ body: { skin: "7C9A4E" } });
  for (const bad of [undefined, null, [], "x", { head: {} }, { body: "x" }, { body: { nope: "112233" } }, { body: { constructor: "112233" } }, { body: { skin: "#11223" } }, { body: { skin: 1 } }]) expect(() => readColors(bad, palette)).toThrow();
  expect(sameColors({ body: { a: "1", b: "2" } }, { body: { b: "2", a: "1" } })).toBe(true); expect(sameColors(undefined, {})).toBe(true); expect(sameColors({ body: { a: "1" } }, { weapon: { a: "1" } })).toBe(false);
  expect(describeColors({ body: { skin: "111111", wood: "222222" } }, { body: { skin: "333333", wood: "222222" }, weapon: { cloth_red: "000000" } })).toBe("New colors: skin, cloth red");
  expect(describeColors({ body: { skin: "111111" } }, {})).toBe("Original colors");
});

test("new colors become a saved version from the finished file, with what was chosen before", async () => {
  const id = model({ triangles: 4000, options: { height: "tall" } });
  queue.recolor({ model: id, version: 1, colors: { body: { skin: "7C9A4E" } } });
  await done(2, id);
  expect(builds[0]).toMatchObject({ finished: true, files: true, colors: { body: { skin: "7C9A4E" } }, budget: 4000 });
  const m = library.get(id);
  expect(m).toMatchObject({ current: 2, workJob: id, sessionId: "s-1" });
  expect(m.versions[1]).toMatchObject({ status: "saved", request: "New colors: skin", colors: { body: { skin: "7C9A4E" } }, target: 4000, options: { height: "tall" }, costUsd: 0 });
  expect(existsSync(jobDir(home, m.versions[1]!.jobId))).toBe(false); expect(prompts).toEqual([]);
  expect(() => queue.recolor({ model: id, version: 2, colors: { body: { skin: "7c9a4e" } } })).toThrow(/Change a color first/);
  queue.recolor({ model: id, version: 2, colors: {} });
  await done(3, id);
  expect(library.get(id).versions[2]).toMatchObject({ request: "Original colors" }); expect(library.get(id).versions[2]).not.toHaveProperty("colors");
});

test("Claude's changes and new gear keep the colors, and gear brings its own", async () => {
  const id = model(), gear = model({ description: "sword" }, { body: "weapon", held: true });
  queue.recolor({ model: id, version: 1, colors: { body: { skin: "7C9A4E" }, weapon: { wood: "000000" } } }); await done(2, id);
  queue.recolor({ model: gear, version: 1, colors: { item: { steel: "FFAA00" } } }); await done(2, gear);
  queue.change({ model: id, version: 2, request: "longer beard" }); await done(3, id);
  expect(builds[2]).toMatchObject({ colors: { body: { skin: "7C9A4E" }, weapon: { wood: "000000" } } }); expect(builds[2]!.finished).toBeUndefined();
  expect(prompts[0]).toContain(`body: "skin" shows as #7C9A4E`);
  expect(library.get(id).versions[2]).toMatchObject({ status: "draft", colors: { body: { skin: "7C9A4E" } } });
  queue.gear({ model: id, version: 2, weapon: gear }); await done(4, id);
  expect(library.get(id).versions[3]!.colors).toEqual({ body: { skin: "7C9A4E" }, weapon: { steel: "FFAA00" } });
  queue.gear({ model: id, version: 2, weapon: "none" }); await done(5, id);
  expect(library.get(id).versions[4]!.colors).toEqual({ body: { skin: "7C9A4E" } });
  expect(changePrompt({ description: "", images: [], request: "x" })).not.toContain("painted");
});

test("a failed painting is explained and nothing is lost", async () => {
  const id = model(); fail = true;
  const job = queue.recolor({ model: id, version: 1, colors: { body: { skin: "7C9A4E" } } });
  for (let i = 0; i < 100 && queue.get(job.id)?.status !== "failed"; i++) await new Promise((r) => setTimeout(r, 10));
  expect(queue.get(job.id)!.message).toMatch(/colors could not be saved: Blender stopped/);
  expect(library.get(id).versions).toHaveLength(1);
  expect(() => queue.recolor({ model: id, version: 1, colors: { body: { skin: "000000" } } })).toThrow(/already in progress/);
});

test("a damaged file is refused", () => { expect(() => usedColors(Buffer.from("character.glb of somewhere"), palette)).toThrow(/damaged/); });
