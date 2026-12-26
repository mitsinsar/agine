import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { appOf, claudePath, findBlender, older, signInCommand } from "../src/find.ts";
import { WINDOWS } from "../src/paths.ts";
import { setupProblems } from "../src/setup.ts";

const onMac = test.runIf(!WINDOWS);          // windows.test.ts has the same for Windows

let home: string;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); vi.stubEnv("HOME", home); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });
function app(at: string, version: string) {
  const inside = join(home, at, "Contents/MacOS");
  mkdirSync(inside, { recursive: true });
  writeFileSync(join(inside, "Blender"), "");
  writeFileSync(join(home, at, "Contents/Info.plist"), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
  return join(home, at);
}
function program(folder: string) { mkdirSync(join(home, folder), { recursive: true }); const at = join(home, folder, "claude"); writeFileSync(at, "#!/bin/sh\n"); chmodSync(at, 0o755); return at; }

test("versions are compared as numbers", () => {
  expect(["4.5.1", "5.1", "5.2", "5.2.3", "5.10", "6.0"].map((v) => older(v, "5.2"))).toEqual([true, true, false, false, false, false]);
});
onMac("an app may be named instead of the program inside it", async () => {
  const at = app("Tools/Blender 5.app", "5.2.3");
  vi.stubEnv("AGINE_BLENDER", at);
  const found = await findBlender();
  expect(found).toEqual({ path: join(at, "Contents/MacOS/Blender"), version: "5.2.3", old: false });
  expect(appOf(found.path!)).toBe(at);
});
onMac("a Blender that is too old is said to be so", async () => {
  vi.stubEnv("AGINE_BLENDER", app("Blender.app", "4.5.1")); vi.stubEnv("AGINE_CLAUDE", "/nowhere");
  expect((await setupProblems("blender"))[0]).toMatchObject({ state: "old", message: expect.stringContaining("4.5.1") });
});
onMac("Claude Code is found where its installer puts it, also when this terminal does not know", () => {
  vi.stubEnv("PATH", "/usr/bin:/bin");
  const at = program(".local/bin");
  expect(claudePath()).toBe(at);
  expect(signInCommand()).toBe(`${at} auth login`);
  vi.stubEnv("PATH", `/usr/bin:${join(home, "bin")}`);
  expect(claudePath()).toBe(at);
  const first = program("bin");
  expect(claudePath()).toBe(first);                                          // the PATH comes first
  expect(signInCommand()).toBe("claude auth login");
});
