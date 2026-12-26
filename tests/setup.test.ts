import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { ROOT } from "../src/paths.ts";
import { setupProblems } from "../src/setup.ts";

afterEach(() => vi.unstubAllEnvs());
const fake = (kind: string) => { vi.stubEnv("AGINE_CLAUDE", join(ROOT, "tests/fakes/claude.mjs")); vi.stubEnv("FAKE_CLAUDE", kind); };

test("nothing to say when everything is there", async () => { fake("ok"); expect(await setupProblems()).toEqual([]); });
test("a missing Blender", async () => { fake("ok"); vi.stubEnv("AGINE_BLENDER", "/nowhere"); expect((await setupProblems()).map((p) => p.message).join()).toMatch(/Blender.*blender\.org/); });
test("a missing Claude Code", async () => { vi.stubEnv("AGINE_CLAUDE", "/nowhere/claude"); expect((await setupProblems()).map((p) => p.message).join()).toMatch(/Claude Code was not found/); });
test("not signed in", async () => { fake("signed_out"); expect((await setupProblems()).map((p) => p.message).join()).toMatch(/not signed in.*auth login/); });
test("only Blender is looked for when Claude has no part", async () => { vi.stubEnv("AGINE_CLAUDE", "/nowhere/claude"); vi.stubEnv("AGINE_BLENDER", "/nowhere"); expect((await setupProblems("blender")).map((p) => p.what)).toEqual(["blender"]); });
