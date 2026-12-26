import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildAndInspect, type BuildOptions } from "../src/blender.ts";
import { usedColors } from "../src/colors.ts";
import { drawing, xyz } from "./helpers.ts";

const palette: Record<string, string> = JSON.parse(readFileSync(join(xyz, "preset.json"), "utf8")).palette;

test("the real thing: build, paint, read the colors back, paint again", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))), dir = join(home, "real"), one = join(home, "one"), two = join(home, "two"); mkdirSync(dir);
  copyFileSync(join(xyz, "example.py"), join(dir, "character.py"));
  const ok = async (o: BuildOptions) => { const r = await buildAndInspect(o); if (!r.ok) throw new Error(JSON.stringify(r.error)); expect(r.report.ok).toBe(true); return usedColors(readFileSync(join(o.outDir, "character.glb")), palette); };
  const plain = await ok({ jobDir: dir, outDir: one, presetDir: xyz });
  expect(plain.map((p) => p.part)).toEqual(["body", "weapon", "shield"]);
  for (const p of plain) { expect(p.colors.length).toBeGreaterThan(1); for (const c of p.colors) expect(palette).toHaveProperty(c); }
  expect(await ok({ jobDir: one, outDir: two, presetDir: xyz, finished: true, colors: { body: { skin: "00FF00" }, weapon: { steel: "FF0000" } } })).toEqual(plain);
  expect(readFileSync(join(two, "thumb.png")).equals(readFileSync(join(one, "thumb.png")))).toBe(false);
  rmSync(home, { recursive: true, force: true });
}, drawing(90_000));
