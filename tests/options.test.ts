import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { clampTriangles, fromSlider, isItemKind, readOptions, readPresetOptions, readTriangles, toSlider } from "../src/options.ts";
import { Presets } from "../src/presets.ts";

const palette = ["skin", "steel", "cloth_red", "wood"];

test("triangles must be a whole number in the range of the kind", () => {
  expect(readTriangles(undefined)).toBeUndefined();
  expect(readTriangles(500)).toBe(500);
  expect(readTriangles(20_000, "quadruped")).toBe(20_000);
  expect(readTriangles(50, "item")).toBe(50);
  for (const [v, body] of [[499, undefined], [20_001, undefined], [49, "weapon"], [5001, "shield"]] as const) expect(() => readTriangles(v, body)).toThrow(/from .* to /);
  for (const v of ["500", 700.5, NaN, null, {}]) expect(() => readTriangles(v)).toThrow(/whole number/);
});

test("a number from the page is always brought into range", () => {
  expect(clampTriangles(NaN)).toBe(500);
  expect(clampTriangles(NaN, "item")).toBe(50);
  expect(clampTriangles(9000, "item")).toBe(5000);
  expect(clampTriangles(1234.4)).toBe(1234);
});

test("the slider covers the whole range, finer at the low end", () => {
  for (const [body, low, high] of [[undefined, 500, 20_000], ["shield", 50, 5000]] as const) {
    expect(fromSlider(0, body)).toBe(low);
    expect(fromSlider(100, body)).toBe(high);
    expect(toSlider(low, body)).toBe(0);
    expect(toSlider(high, body)).toBe(100);
    for (let at = 0; at <= 100; at++) {
      const n = fromSlider(at, body);
      expect(Number.isInteger(n) && n >= low && n <= high).toBe(true);
      expect(Math.abs(fromSlider(toSlider(n, body), body) - n) / n).toBeLessThan(.03);
    }
    expect(fromSlider(50, body)).toBeLessThan((low + high) / 3);
  }
});

test("character options are read, and an empty choice is no choice", () => {
  const all = { height: "tall", build: "stocky", age: "old", colors: ["steel", "cloth_red"], weapon: "heavy", shield: false, motion: { stride: .8 } };
  expect(readOptions(all, undefined, palette)).toEqual(all);
  expect(readOptions({}, undefined, palette)).toBeUndefined();
  expect(readOptions(undefined, undefined, palette)).toBeUndefined();
  expect(readOptions({ height: "", colors: [], motion: {} }, undefined, palette)).toBeUndefined();
});

test.each([
  [{ height: "huge" }, undefined], [{ hat: "yes" }, undefined], [{ colors: ["steel", "skin", "wood", "cloth_red"] }, undefined], [{ colors: ["pink"] }, undefined],
  [{ motion: { stride: 2 } }, undefined], [{ motion: { jump: 1 } }, undefined], [{ shield: "yes" }, undefined], [["tall"], undefined], [{ constructor: "tall" }, undefined],
  [{ weapon: "bow" }, "quadruped"], [{ age: "old" }, "item"], [{ shield: true }, "weapon"], [{ weapon: "unarmed" }, "weapon"], [{ held: true }, "shield"], [{ motion: { stride: 1 } }, "item"],
])("refuses %j for %s", (options, body) => { expect(() => readOptions(options, body, palette)).toThrow(); });

test("items have their own options", () => {
  expect(readOptions({ size: "large", weapon: "bow", colors: ["wood"] }, "weapon", palette)).toEqual({ size: "large", weapon: "bow", colors: ["wood"] });
  expect(readOptions({ held: false }, "item", palette)).toEqual({ held: false });
  expect(["weapon", "shield", "item", "humanoid", undefined].map(isItemKind)).toEqual([true, true, true, false, false]);
});

test("preset options", () => {
  expect(readPresetOptions({ head: "large", proportions: "short", shapes: "round", colors: [{ name: "Deep Sea", value: "#1a2B3c" }], motion: { lean: 1.2 }, triangles: 2000, itemTriangles: 300 }))
    .toEqual({ head: "large", proportions: "short", shapes: "round", colors: [{ name: "deep_sea", value: "1A2B3C" }], motion: { lean: 1.2 }, triangles: 2000, itemTriangles: 300 });
  expect(readPresetOptions({})).toBeUndefined();
  const color = (name: string, value = "112233") => ({ name, value });
  for (const bad of [{ colors: [color("a"), color("A ")] }, { colors: [color("a", "red")] }, { colors: [color("!!")] }, { colors: Array.from({ length: 9 }, (_, i) => color(`c${i}`)) }, { triangles: 100 }, { itemTriangles: 9000 }, { head: "tiny" }, { mood: "x" }])
    expect(() => readPresetOptions(bad)).toThrow();
});

test("a preset from before items has a number for them", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  try { const p = new Presets(home); p.seed(); expect(p.list()[0]!.approved).toMatchObject({ budget: 5000, itemBudget: 800 }); } finally { rmSync(home, { recursive: true }); }
});

test("each step of the slider changes the number, so the arrow keys never get stuck", () => {
  for (const body of [undefined, "item"]) {
    let n = fromSlider(0, body), steps = 0;
    while (n < fromSlider(100, body)) { const more = fromSlider(Math.round(toSlider(n, body)) + 1, body); expect(more).toBeGreaterThan(n); n = more; expect(++steps).toBeLessThan(110); }
    while (n > fromSlider(0, body)) { const less = fromSlider(Math.round(toSlider(n, body)) - 1, body); expect(less).toBeLessThan(n); n = less; }
  }
});
