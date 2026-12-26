import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Presets } from "../src/presets.ts";

let home: string, presets: Presets;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); presets = new Presets(home); presets.seed(); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("the built-in preset comes with its own copy of the kit", () => {
  expect(presets.list()).toMatchObject([{ slug: "xyz", name: "XYZ", approved: { version: 1, bodies: ["humanoid", "quadruped"] } }]);
  for (const f of ["preset.json", "GUIDE.md", "parts.py", "example.py", "QUADRUPED.md", "animal.py", "kit/build.py", "kit/agine/quadruped.py", "kit/agine/motion.py"]) expect(existsSync(join(presets.dir("xyz", 1), f))).toBe(true);
  expect(existsSync(join(presets.dir("xyz", 1), "kit/tests"))).toBe(false);
});

test("seeding again changes nothing", () => {
  const file = join(presets.dir("xyz", 1), "GUIDE.md");
  writeFileSync(file, "mine");
  presets.seed();
  expect(readFileSync(file, "utf8")).toBe("mine");
});

test.each([["nope", 1], ["..", 1], ["xyz", 9]])("%s version %s is refused", (slug, version) => { expect(() => presets.dir(slug, version)).toThrow(/no preset/i); });
