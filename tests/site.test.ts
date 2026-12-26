import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { usedColors } from "../src/colors.ts";
import { contrast, tones } from "../web/rooms.ts";
import { lines } from "../site/build.ts";
import { ADDRESS, REPO } from "../site/config.ts";
import { counts } from "../site/counts.ts";
import { assign, inside, ranks, shapes, walkingSpeed, type Point } from "../site/flight.ts";
import { KNIGHT, MODELS } from "../site/models.ts";
import { measure, pack, readGlb, rows, weigh } from "../site/pack.ts";
import { page } from "../site/page.ts";

const preset = JSON.parse(readFileSync("presets/xyz/preset.json", "utf8")) as { name: string; palette: Record<string, string>; rules: string[] };
const glb = (id: string) => readFileSync(`site/models/${id}.glb`), script = readFileSync(KNIGHT.script, "utf8");

describe("triangles between words and a figure", () => {
  it("finds the points inside letters in reading order", () => {
    const w = 20, h = 20, ink = new Uint8ClampedArray(w * h * 4), dot = (x: number, y: number) => { ink[(y * w + x) * 4 + 3] = 255; };
    dot(15, 3); dot(2, 5); dot(1, 14);
    expect(inside(ink, w, h, 1, 10).map((p) => p.map(Math.floor))).toEqual([[2, 5], [15, 3], [1, 14]]);
  });
  it("gives every triangle a point, first ones first", () => {
    const points = Array.from({ length: 50 }, (_, i): Point => [i, 0]), starts = assign(200, points, () => .5);
    expect(starts).toHaveLength(200);
    expect(starts[0]![0]).toBeLessThan(3);
    expect(starts[199]![0]).toBeGreaterThan(46);
    expect(assign(3, [])).toEqual([[0, 0], [0, 0], [0, 0]]);
  });
  it("ranks heights from 0 to 1", () => { expect(ranks([5, 1, 3])).toEqual([1, 0, .5]); expect(ranks([4])).toEqual([0]); });
  it("tells separate shapes apart by their corners", () => {
    const at = (x: number) => [x, 0, 0, x + 1, 0, 0, x, 1, 0], joined = [1, 0, 0, 1, 1, 0, 0, 1, 0];
    expect(shapes([...at(0), ...at(10), ...joined])).toEqual([0, 1, 0]);
  });
  it("measures the walk on the standing foot", () => {
    // stands for half the time and moves back by 1 m each second, then swings forward in the air
    const samples = Array.from({ length: 100 }, (_, i) => i < 50 ? { y: 0, z: .25 - i * .01 } : { y: .1, z: -.25 + (i - 50) * .01 });
    expect(walkingSpeed(samples, 1)).toBeCloseTo(1, 5);
  });
});

describe("smaller model files", () => {
  it("keeps weights that add up", () => { for (const w of [[1, 0, 0, 0], [.333, .333, .334, 0], [.5, .25, .125, .125]]) expect(weigh(w).reduce((a, b) => a + b)).toBe(255); });
  it.each(MODELS.map((m) => m.id))("shows the same %s", (id) => {
    const before = glb(id), after = pack(before), a = readGlb(before), b = readGlb(after);
    expect(after.length).toBeLessThan(before.length * .55);
    expect(after.readUInt32LE(8)).toBe(after.length);
    expect(measure(after)).toEqual(measure(before));
    const corners = ({ json, bin }: typeof a) => json.meshes.flatMap((m) => m.primitives.flatMap((p) => { const at = rows(json, bin, p.attributes.POSITION!), uv = rows(json, bin, p.attributes.TEXCOORD_0!); return rows(json, bin, p.indices).map(([i]) => [...at[i!]!, ...uv[i!]!]); }));
    expect(corners(b)).toEqual(corners(a));
    // every clip still lasts as long
    const long = ({ json }: typeof a) => json.animations!.map((c) => Math.max(...c.samplers.map((s) => json.accessors[s.input]!.max![0]!)).toFixed(4));
    expect(long(b)).toEqual(long(a));
  });
});

describe("the page", () => {
  const html = page({ palette: preset.palette, rules: preset.rules, preset: preset.name, code: lines(script, "weapon"), knight: measure(readFileSync(KNIGHT.from)) });
  it("says the real number of triangles", () => { for (const m of MODELS) expect(measure(glb(m.id)).triangles).toBe(m.triangles); });
  it("offers colors for every model", () => { for (const m of MODELS) expect(usedColors(glb(m.id), preset.palette)[0]!.part).toBe("body"); });
  it("can be read in every room", () => {
    for (const m of MODELS) for (const t of tones(m.room)) expect(contrast(t, "#17191e")).toBeGreaterThanOrEqual(4.5);
    for (const hex of ["#47705d", "#a94937"]) { expect(html).toContain(tones(hex)[0]); for (const t of tones(hex)) expect(contrast(t, "#ffffff")).toBeGreaterThanOrEqual(4.5); }
  });
  it("loads nothing from elsewhere", () => {
    expect([...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]).filter((at) => at !== ADDRESS && at !== REPO).sort()).toEqual(["https://code.claude.com", "https://nodejs.org", "https://www.blender.org"]);
    expect(html).not.toMatch(/(?:src|href)="\//);
    expect(readFileSync("site/style.css", "utf8")).not.toMatch(/url\("(?:https?:|\/)/);
  });
  it("does not claim that untested engines work", () => { expect(html).toContain("Not tried in Unity yet"); expect(html).toContain("Not tried in Unreal yet"); });
  it("leads to the code", () => { expect(html).toContain(`git clone ${REPO}\ncd agine`); expect(html.split(`href="${REPO}"`)).toHaveLength(4); });
  it("shows the program line by line", () => { const code = lines(script, "weapon"); expect(code).toHaveLength(5); expect(code[0]).toBe("def weapon(m):"); expect(() => lines(script, "hat")).toThrow(); });
  it("has eight counts for each kind", () => { for (const k of ["humanoid", "quadruped", "weapon", "shield", "item"]) expect(counts(k)).toHaveLength(8); });
});
