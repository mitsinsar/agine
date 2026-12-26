import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildAndInspect } from "../src/blender.ts";
import { exportVersion, fileName } from "../src/export.ts";
import { Presets } from "../src/presets.ts";
import { drawing } from "./helpers.ts";

let home: string, version: string;
beforeAll(async () => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  const presets = new Presets(home);
  presets.seed();
  const presetDir = presets.dir("xyz", 1);
  cpSync(join(presetDir, "example.py"), join(home, "character.py"));
  version = join(home, "v1");
  const built = await buildAndInspect({ jobDir: home, outDir: version, presetDir });      // with the preset's own kit
  expect(built.ok && built.report.ok).toBe(true);
}, drawing(60_000));
afterAll(() => rmSync(home, { recursive: true, force: true }));

test("an export is a folder and a zip, and leaves the model as it was", async () => {
  const before = readFileSync(join(version, "character.blend"));
  const [a, b] = await Promise.all([exportVersion(version, "godot", "Şövalye / Knight"), exportVersion(version, "godot", "Şövalye / Knight")]);
  expect(a).toEqual(b);
  expect(basename(a.folder)).toBe("Sovalye-Knight-godot");
  expect(readdirSync(a.folder).sort()).toEqual(["README.txt", "character.glb", "info.json", "palette.png", "shield.glb", "weapon.glb"]);
  expect(readFileSync(a.zip).subarray(0, 2).toString()).toBe("PK");
  expect(readdirSync(join(version, "exports"))).toEqual(["godot"]);
  expect(readFileSync(join(version, "character.blend")).equals(before)).toBe(true);
});

test("a failed export says so and leaves nothing behind", async () => {
  const empty = realpathSync(mkdtempSync(join(home, "empty-")));
  await expect(exportVersion(empty, "unity", "x")).rejects.toThrow(/export did not work/);
  expect(existsSync(join(empty, "exports/unity"))).toBe(false);
});

test("a name without usable letters still gives a file name", () => { expect(fileName("🔨", "unity")).toBe("model-unity"); });
