import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { demoFile, matchColors, nearestDemo, ROLES } from "../src/demos.ts";
import { ROOT } from "../src/paths.ts";

test("the nearest level by ratio", () => {
  expect(nearestDemo("humanoid", 500).level).toBe(500);
  expect(nearestDemo("humanoid", 690).level).toBe(500);
  expect(nearestDemo("humanoid", 730).level).toBe(1000);
  expect(nearestDemo("item", 5000).level).toBe(5000);
  expect(nearestDemo(undefined, 3000)).toMatchObject({ level: 3500, url: "/files/demos/humanoid-3500.glb" });
  for (const kind of ["humanoid", "quadruped", "weapon", "shield", "item", "building", "nature", "vehicle", "prop"]) for (const n of [50, 500, 5000, 20_000]) {
    const d = nearestDemo(kind, n);
    expect(d.triangles).toBeLessThanOrEqual(d.level);
    expect(readFileSync(join(ROOT, demoFile(d.url.split("/").at(-1)!)!)).subarray(0, 4).toString()).toBe("glTF");
  }
});

test("only the demo files themselves have an address", () => {
  for (const f of ["../list.json", "list.json", "humanoid-501.glb", "humanoid-500.glb/..", "", "roles-500.glb", "constructor-500.glb"]) expect(demoFile(f)).toBeUndefined();
});

test("each role takes the closest color of the preset", () => {
  const xyz = JSON.parse(readFileSync(join(ROOT, "presets/xyz/preset.json"), "utf8")).palette;
  const to = matchColors(xyz);
  expect(Object.keys(to)).toEqual(Object.keys(ROLES));
  expect(to).toMatchObject({ skin: "E0A177", steel: "A9B4C2", cloth: "2F5D9B", accent: "B63A32", ink: "231F26" });
  expect(matchColors({ rust: "A04020" }).cloth).toBe("A04020");
  expect(matchColors({})).toEqual(ROLES);
});
