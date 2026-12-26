import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildResult } from "../src/blender.ts";
import { ClaudeError, type ClaudeOptions } from "../src/claude.ts";
import { Library } from "../src/library.ts";
import type { PresetBuild } from "../src/preset-build.ts";
import { Presets } from "../src/presets.ts";
import { presetPrompt } from "../src/prompts.ts";
import { Queue } from "../src/queue.ts";
import { fakeBuild, fillRound, report } from "./helpers.ts";

let home: string, presets: Presets, library: Library, queue: Queue, prompts: ClaudeOptions[], builds: PresetBuild[], act: (o: ClaudeOptions) => void, results: BuildResult[];
const FILES = ["style.json", "parts.py", "STYLE.md", "slim.py", "stocky.py"];
const edit = (o: ClaudeOptions) => { for (const f of FILES) writeFileSync(join(o.cwd, f), `${f} ${prompts.length}`); };
const good: BuildResult = { ok: true, dir: "", report: report() };
const PNG = Buffer.from("89504e470d0a1a0a00", "hex");

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  const trash = async (p: string) => rmSync(p, { recursive: true });
  presets = new Presets(home, trash); presets.seed(); library = new Library(home, trash);
  prompts = []; builds = []; results = []; act = edit;
  queue = new Queue(home, library, presets, {
    claude: async (o) => {
      prompts.push(o);
      o.signal!.throwIfAborted();
      await new Promise((r) => setTimeout(r, 3));
      if (o.prompt.includes("/still.png") && !o.prompt.includes("must be fixed")) return { sessionId: "s-1", text: "Both look right.", costUsd: 1 };
      act(o);
      return { sessionId: "s-1", text: "ok", costUsd: 1 };
    },
    build: fakeBuild,
    buildPreset: async (o) => {
      builds.push(o);
      const r = results[builds.length - 1] ?? good;
      if (!r.ok) return r;
      mkdirSync(join(o.outDir, "preset"), { recursive: true });
      for (const f of ["GUIDE.md", "parts.py", "example.py", "stocky.py", "STYLE.md"]) writeFileSync(join(o.outDir, "preset", f), f);
      writeFileSync(join(o.outDir, "preset/preset.json"), JSON.stringify({ name: o.name, version: o.version, palette: { a: "FFFFFF" }, metals: [], motion: {}, triangle_budget: 3000, rules: ["r"], bodies: ["humanoid"] }));
      for (const s of ["slim", "stocky"]) fillRound(join(o.outDir, s));
      return r;
    },
  });
  queue.start();
});
afterEach(async () => { await queue.stop(); rmSync(home, { recursive: true, force: true }); });
const idle = async () => { for (let i = 0; i < 300 && queue.list().some((j) => j.status === "running" || j.status === "queued"); i++) await new Promise((r) => setTimeout(r, 10)); };
const make = (more = {}) => queue.createPreset({ name: "Dark Sea", description: "gloomy pirates, tall and thin", ...more });

test("from a description to a draft, and to an approved preset", async () => {
  make({ images: [{ type: "png", data: PNG }] });
  await idle();
  expect(prompts[0]!.prompt).toContain("gloomy pirates, tall and thin");
  expect(prompts[0]!.prompt).toContain("images/1.png");
  for (const f of ["style.json", "parts.py", "STYLE.md", "slim.py", "stocky.py", "GUIDE.md", "agine/mesh.py"]) expect(existsSync(join(prompts[0]!.cwd, "reference", f)), f).toBe(true);
  expect(prompts[1]!.prompt).toContain("rounds/1/slim/still.png");
  expect(prompts[1]!.prompt).toContain("rounds/1/stocky/motion.png");
  expect(builds[0]).toMatchObject({ name: "Dark Sea", version: 1 });

  const p = presets.list().find((p) => p.slug === "dark-sea")!;
  expect(p).toMatchObject({ name: "Dark Sea", approved: undefined, draft: { version: 1, description: "gloomy pirates, tall and thin", samples: ["slim", "stocky"], images: 1, note: "Both look right." } });
  expect(() => queue.create({ preset: "dark-sea", description: "x" })).toThrow(/approve/i);
  expect(library.list()).toEqual([]);

  presets.approve("dark-sea");
  expect(presets.list().find((p) => p.slug === "dark-sea")).toMatchObject({ approved: { version: 1, budget: 3000 }, draft: undefined });
  expect(existsSync(join(presets.dir("dark-sea", 1), "samples/slim/character.glb"))).toBe(true);
  expect(queue.create({ preset: "dark-sea", description: "x" }).presetVersion).toBe(1);
});

test("a problem goes back to Claude with the file it is in", async () => {
  results = [{ ok: false, error: { type: "SampleError", message: "stocky.py, line 2: NameError: x" } }];
  make();
  await idle();
  expect(prompts[1]!.prompt).toContain("stocky.py, line 2: NameError: x");
  expect(builds).toHaveLength(2);
  expect(presets.list().some((p) => p.slug === "dark-sea")).toBe(true);
});

test("changing the built-in preset starts from its files and leaves it approved until the new one is", async () => {
  let seen = "";
  act = (o) => { if (!seen) seen = readFileSync(join(o.cwd, "style.json"), "utf8"); edit(o); };
  queue.changePreset({ slug: "xyz", request: "warmer colors" });
  await idle();
  expect(JSON.parse(seen).palette.steel).toBe("A9B4C2");
  expect(prompts[0]!.prompt).toContain("warmer colors");
  expect(builds[0]).toMatchObject({ name: "XYZ", version: 2 });
  expect(presets.list().find((p) => p.slug === "xyz")).toMatchObject({ approved: { version: 1 }, draft: { version: 2, request: "warmer colors" } });
  expect(presets.latest("xyz").version).toBe(1);
  presets.approve("xyz");
  expect(presets.latest("xyz").version).toBe(2);
  expect(existsSync(presets.dir("xyz", 1))).toBe(true);
});

test("changing a draft goes on in its conversation and replaces it", async () => {
  make();
  await idle();
  const first = prompts[0]!.cwd;
  queue.changePreset({ slug: "dark-sea", request: "bigger hats" });
  await idle();
  const p = prompts.find((x) => x.prompt.includes("bigger hats"))!;
  expect(p).toMatchObject({ cwd: first, sessionId: "s-1" });
  expect(presets.list().find((p) => p.slug === "dark-sea")!.draft).toMatchObject({ version: 1, request: "bigger hats", description: "gloomy pirates, tall and thin" });
});

test("a lost conversation is replaced by a new one that knows the wish", async () => {
  act = (o) => { if (o.sessionId === "s-1" && o.prompt.includes("bigger hats")) throw new ClaudeError("no_session", "gone"); edit(o); };
  make();
  await idle();
  queue.changePreset({ slug: "dark-sea", request: "bigger hats" });
  await idle();
  const fresh = prompts.findLast((p) => !p.sessionId)!.prompt;
  for (const part of ["gloomy pirates", "bigger hats", "style.json"]) expect(fresh).toContain(part);
});

test("discarding a draft removes a preset that was never approved, and only the draft of one that was", async () => {
  make();
  await idle();
  await presets.discard("dark-sea");
  expect(presets.list().map((p) => p.slug)).toEqual(["xyz"]);
  queue.changePreset({ slug: "xyz", request: "warmer" });
  await idle();
  await presets.discard("xyz");
  expect(presets.list()).toMatchObject([{ slug: "xyz", approved: { version: 1 }, draft: undefined }]);
  expect(readdirSync(join(home, "presets/xyz"))).toEqual(["1"]);
});

test("names: empty, already used, or in the making", async () => {
  expect(() => make({ name: " " })).toThrow(/name/i);
  expect(() => make({ name: "🔨" })).toThrow(/letter/i);
  expect(() => make({ name: "xyz" })).toThrow(/already/i);
  expect(() => make({ description: "" })).toThrow(/describe/i);
  make();
  expect(() => make()).toThrow(/already/i);
});

test("one change at a time, and no approval while it runs", async () => {
  make();
  await idle();
  act = (o) => { edit(o); };
  queue.changePreset({ slug: "dark-sea", request: "bigger hats" });
  expect(() => queue.changePreset({ slug: "dark-sea", request: "other" })).toThrow(/already/i);
  expect(() => queue.approvePreset("dark-sea")).toThrow(/progress/i);
  await idle();
  queue.approvePreset("dark-sea");
  expect(presets.latest("dark-sea").version).toBe(1);
});

test("the style is written file by file, so progress shows and the first pictures come soon", () => {
  const p = presetPrompt({ description: "gloomy", images: [] } as never);
  expect(p).toMatch(/Write the files one at a time, in this order/);
  expect(p).toMatch(/do not work out the next ones first/);
});

test("a change replaces the draft but moves the old one to the Trash", async () => {
  make(); await idle();
  writeFileSync(join(home, "presets/dark-sea/draft/mine.txt"), "liked");
  const trashed: string[] = [];
  presets["trash"] = async (p) => { trashed.push(readFileSync(join(p, "mine.txt"), "utf8")); rmSync(p, { recursive: true }); };
  queue.changePreset({ slug: "dark-sea", request: "smaller heads" }); await idle();
  expect(trashed).toEqual(["liked"]);
  expect(presets.list().find((p) => p.slug === "dark-sea")!.draft!.request).toBe("smaller heads");
});

test("a change starts from the version the owner is looking at", async () => {
  make(); await idle(); queue.approvePreset("dark-sea");
  queue.changePreset({ slug: "dark-sea", request: "smaller heads" }); await idle();
  writeFileSync(join(presets.dir("dark-sea", 1), "parts.py"), "approved parts");
  writeFileSync(join(presets.dir("dark-sea", "draft"), "parts.py"), "draft parts");
  let seen = ""; act = (o) => { seen = readFileSync(join(o.cwd, "parts.py"), "utf8"); edit(o); };
  queue.changePreset({ slug: "dark-sea", request: "bluer", from: "approved" }); await idle();
  expect(seen).toBe("approved parts");
});

test("what the owner chose reaches Claude and the first draft, but does not stand in the way of later changes", async () => {
  const chosen = { head: "large", proportions: "short", shapes: "round", colors: [{ name: "deep_sea", value: "102030" }], motion: { bounce: 1.3 }, triangles: 1500, itemTriangles: 200 } as const;
  queue.createPreset({ name: "Chosen", description: "sea people", options: { ...chosen, colors: [...chosen.colors] } });
  for (let i = 0; i < 200 && !presets.list().some((p) => p.slug === "chosen" && p.draft); i++) await new Promise((r) => setTimeout(r, 10));
  for (const part of [/heads: large/i, /short and sturdy/i, /round/i, /deep_sea \(102030\)/, /bounce 1.3/, /1,500 triangles/, /200/]) expect(prompts[0]!.prompt).toMatch(part);
  expect(builds.every((b) => b.fixed?.triangles === 1500)).toBe(true);
  const before = builds.length;
  queue.changePreset({ slug: "chosen", request: "calmer" });
  for (let i = 0; i < 200 && (builds.length === before || queue.list().length); i++) await new Promise((r) => setTimeout(r, 10));
  expect(builds.at(-1)!.fixed).toBeUndefined();
});
