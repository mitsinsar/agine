import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ROOT } from "../src/paths.ts";
import { applyFixed, buildPreset, joinGuide, presetSources, readStyle } from "../src/preset-build.ts";
import { drawing } from "./helpers.ts";

const xyz = join(ROOT, "presets/xyz");
let dir: string;
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const style = JSON.parse(presetSources(xyz)["style.json"]!);
const bad = (change: object) => () => readStyle(JSON.stringify({ ...style, ...change }));

test("the built-in guide is the base guide with its own style", () => {
  const made = joinGuide("XYZ", style, readFileSync(join(xyz, "STYLE.md"), "utf8"));
  expect(readFileSync(join(xyz, "GUIDE.md"), "utf8")).toBe(made);
  expect(made).not.toContain("{{");
  for (const color of Object.keys(style.palette)) expect(made).toContain(color);
});

test("the animal guide and example are the app's, in this style", () => {
  const text = readFileSync(join(xyz, "STYLE.md"), "utf8"), made = joinGuide("XYZ", style, text, "QUADRUPED.md");
  expect(readFileSync(join(xyz, "QUADRUPED.md"), "utf8")).toBe(made);
  expect(made).not.toContain("{{");
  expect(made).not.toContain("parts.head");
  expect(made).toContain("Chunky, friendly");
  expect(readFileSync(join(xyz, "animal.py"), "utf8")).toBe(readFileSync(join(ROOT, "presets/base/animal.py"), "utf8"));
});

test("a style is checked, and every mistake is explained", () => {
  expect(readStyle(JSON.stringify(style))).toEqual(style);
  expect(() => readStyle("{")).toThrow(/style\.json.*JSON/);
  expect(bad({ palette: { skin: "red" } })).toThrow(/skin.*six/);
  expect(bad({ palette: { "Bad Name": "FFFFFF" } })).toThrow(/Bad Name/);
  expect(bad({ palette: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`c${i}`, "FFFFFF"])) })).toThrow(/32/);
  expect(bad({ metals: ["mithril"] })).toThrow(/mithril/);
  expect(bad({ motion: { stride: 9 } })).toThrow(/stride.*0\.7.*1\.3/);
  expect(bad({ motion: { wiggle: 1 } })).toThrow(/wiggle/);
  expect(bad({ triangle_budget: 90000 })).toThrow(/triangle_budget/);
  expect(bad({ rules: "chunky" })).toThrow(/rules/);
  expect(bad({ palette: undefined })).toThrow(/palette/);
});

test("a style text without its two sections is explained", () => {
  expect(() => joinGuide("A", style, "## Style\n- x")).toThrow(/Shared parts/);
});

function work(change: Record<string, string> = {}) {
  mkdirSync(join(dir, "work"));
  for (const [f, text] of Object.entries({ ...presetSources(xyz), ...change })) writeFileSync(join(dir, "work", f), text);
  return { jobDir: join(dir, "work"), outDir: join(dir, "out"), name: "Test", version: 1 };
}

test("the built-in preset builds: complete, and both samples pass", async () => {
  const r = await buildPreset(work());
  expect(r).toMatchObject({ ok: true });
  if (r.ok) expect(r.report.checks.filter((c) => !c.ok && !c.warn_only)).toEqual([]);
  for (const f of ["preset/preset.json", "preset/GUIDE.md", "preset/STYLE.md", "preset/parts.py", "preset/example.py", "preset/stocky.py", "preset/kit/build.py", "preset/QUADRUPED.md", "preset/animal.py", "slim/character.glb", "stocky/thumb.png"]) expect(existsSync(join(dir, "out", f))).toBe(true);
  expect(JSON.parse(readFileSync(join(dir, "out/preset/preset.json"), "utf8"))).toMatchObject({ name: "Test", version: 1, triangle_budget: 5000, bodies: ["humanoid", "quadruped"] });
}, drawing(60_000));

test("a sample's mistake names its file and line", async () => {
  const r = await buildPreset(work({ "stocky.py": "import parts\nMETA = nothing\n" }));
  expect(r).toMatchObject({ ok: false, error: { message: expect.stringMatching(/stocky\.py, line 2.*nothing/) } });
}, drawing(60_000));

test("a missing file and a bad style come back as something to fix", async () => {
  const o = work({ "style.json": "{" });
  expect(await buildPreset(o)).toMatchObject({ ok: false, error: { message: expect.stringMatching(/style\.json/) } });
  rmSync(join(o.jobDir, "slim.py"));
  expect(await buildPreset(o)).toMatchObject({ ok: false, error: { message: expect.stringMatching(/slim\.py is missing/) } });
  cpSync(join(xyz, "preset.json"), join(o.jobDir, "x"));
});

test("numbers and colors the owner chose replace those in style.json", () => {
  const fixed = applyFixed(readStyle(JSON.stringify({ ...style, item_triangle_budget: 600 })), {
    colors: [{ name: "deep_sea", value: "102030" }, { name: "skin", value: "AABBCC" }], motion: { lean: 1.2 }, triangles: 1500, itemTriangles: 200, head: "large",
  });
  expect(fixed).toMatchObject({ triangle_budget: 1500, item_triangle_budget: 200, motion: { ...style.motion, lean: 1.2 }, metals: style.metals });
  expect(fixed.palette).toEqual({ ...style.palette, deep_sea: "102030", skin: "AABBCC" });
  expect(applyFixed(style, undefined)).toEqual(style);
  expect(() => applyFixed({ ...style, palette: Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`c${i}`, "000000"])) }, { colors: [{ name: "x", value: "000000" }] })).toThrow(/at most 31/);
});

test("the number for items is checked and goes on with the preset", () => {
  expect(readStyle(JSON.stringify({ ...style, item_triangle_budget: 600 }))).toEqual({ ...style, item_triangle_budget: 600 });
  expect(bad({ item_triangle_budget: 20 })).toThrow(/50 to 5000/);
});
