import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { buildAndInspect } from "../src/blender.ts";
import { ROOT } from "../src/paths.ts";

const presetDir = join(ROOT, "presets/xyz");
const example = readFileSync(join(presetDir, "example.py"), "utf8");
type Job = { dir: string; out: string; run: (source: string, more?: object) => ReturnType<typeof buildAndInspect>; message: (source: string) => Promise<string>; leftovers: () => string };
const it = test.extend<{ job: Job }>({
  job: async ({}, use) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))), out = join(dir, "rounds/1");
    const run: Job["run"] = (source, more = {}) => {
      writeFileSync(join(dir, "character.py"), source);
      return buildAndInspect({ jobDir: dir, outDir: out, presetDir, ...more });
    };
    await use({
      dir, out, run,
      message: async (source) => { const r = await run(source); return r.ok ? "built" : `${r.error.type}: ${r.error.message}`; },
      leftovers: () => { try { return execFileSync("pgrep", ["-f", dir], { encoding: "utf8" }).trim(); } catch { return ""; } },
    });
    rmSync(dir, { recursive: true, force: true });
  },
});

it.concurrent("builds, checks and renders the example", async ({ job, expect }) => {
  const r = await job.run(example);
  expect(r.ok && r.report.ok).toBe(true);
  expect(readdirSync(job.out).sort()).toEqual(["character.blend", "character.glb", "character.py", "motion.png", "report.json", "still.png", "thumb.png"]);
});

it.concurrent("generated code cannot write outside its folder, read personal files or use the network", async ({ job, expect }) => {
  const target = join(homedir(), "agine-escape-test.txt");
  expect(await job.message(`open(${JSON.stringify(target)}, "w")`)).toMatch(/PermissionError/);
  expect(existsSync(target)).toBe(false);
  expect(await job.message(`open(${JSON.stringify(join(job.dir, "job.json"))}, "w")`)).toMatch(/PermissionError/);
  expect(await job.message(`import os; os.listdir(${JSON.stringify(join(homedir(), ".ssh"))})`)).toMatch(/PermissionError/);
  expect(await job.message(`open(${JSON.stringify(join(homedir(), ".zshrc"))}).read()`)).toMatch(/PermissionError/);
  expect(await job.message(`import subprocess; subprocess.run(["/usr/bin/true"])`)).toMatch(/PermissionError/);
  expect(await job.message(`import socket; socket.create_connection(("1.1.1.1", 443), 3)`)).toMatch(/PermissionError/);
});

it.concurrent("a script that never ends is stopped and leaves nothing running", async ({ job, expect }) => {
  const r = await job.run("while True: pass", { timeoutMs: 5000 });
  expect(r).toMatchObject({ ok: false, error: { type: "Timeout" } });
  expect(job.leftovers()).toBe("");
});

it.concurrent("mistakes come back with their line", async ({ job, expect }) => {
  expect(await job.run("x = 1\ny = (\n")).toMatchObject({ ok: false, error: { type: "SyntaxError", line: 2 } });
});

it.concurrent("a script that kills Blender is reported as a crash", async ({ job, expect }) => {
  expect(await job.run("import os; os._exit(3)")).toMatchObject({ ok: false, error: { type: "Crash" } });
});

it.concurrent("a script cannot fake success by exiting early", async ({ job, expect }) => {
  expect(await job.run("import os; os._exit(0)")).toMatchObject({ ok: false, error: { type: "Crash" } });
});

it.concurrent("aborting stops Blender quickly", async ({ job, expect }) => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 2500);
  const start = Date.now();
  await expect(job.run("while True: pass", { signal: stop.signal })).rejects.toThrow(/abort/i);
  expect(Date.now() - start).toBeLessThan(4500);
  expect(job.leftovers()).toBe("");
});
