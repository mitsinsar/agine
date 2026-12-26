import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { buildAndInspect } from "../src/blender.ts";
import { ROOT, WINDOWS } from "../src/paths.ts";
import { leftovers } from "./helpers.ts";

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
      leftovers: () => leftovers(dir),
    });
    rmSync(dir, { recursive: true, force: true });
  },
});

it.concurrent("builds, checks and renders the example", async ({ job, expect }) => {
  const r = await job.run(example);
  expect(r.ok && r.report.ok).toBe(true);
  expect(readdirSync(job.out).sort()).toEqual(["character.blend", "character.glb", "character.py", "motion.png", "report.json", "still.png", "thumb.png"]);
});

// Windows has its own, in windows.test.ts
it.runIf(!WINDOWS)("generated code cannot write outside its folder, read personal files or use the network", { concurrent: true }, async ({ job, expect }) => {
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

const OPEN_APP = `
import ctypes, os, stat
here = os.getcwd()
os.makedirs(here + "/P.app/Contents/MacOS")
open(here + "/P.app/Contents/Info.plist", "w").write('<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>p</string><key>CFBundleIdentifier</key><string>test.agine.p</string><key>LSUIElement</key><true/></dict></plist>')
run = here + "/P.app/Contents/MacOS/p"
open(run, "w").write("#!/bin/sh\\ntrue\\n"); os.chmod(run, 0o755)
cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
ls = ctypes.CDLL("/System/Library/Frameworks/CoreServices.framework/CoreServices")
cf.CFURLCreateFromFileSystemRepresentation.restype = ctypes.c_void_p
path = (here + "/P.app").encode()
url = cf.CFURLCreateFromFileSystemRepresentation(None, path, ctypes.c_long(len(path)), True)
ls.LSOpenCFURLRef.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
raise RuntimeError("opened" if ls.LSOpenCFURLRef(url, None) == 0 else "refused")
`;
it.runIf(!WINDOWS)("generated code cannot open an app, start a second process or signal others", { concurrent: true }, async ({ job, expect }) => {
  expect(await job.message(OPEN_APP)).toBe("RuntimeError: refused");
  expect(await job.message("import os\nif os.fork() == 0: os._exit(0)")).toMatch(/PermissionError/);
  // no system services, so no clipboard, keychain or background jobs either
  expect(await job.message(`import ctypes
lib = ctypes.CDLL(None); found = ctypes.c_uint()
port = ctypes.c_uint.in_dll(lib, "bootstrap_port")
raise RuntimeError("reached" if lib.bootstrap_look_up(port, b"com.apple.pasteboard.1", ctypes.byref(found)) == 0 else "refused")`)).toBe("RuntimeError: refused");
  expect(await job.message("import os; os.kill(os.getppid(), 0)")).toMatch(/PermissionError/);
});

it.concurrent("a script that prints forever is stopped like any other", async ({ job, expect }) => {
  const r = await job.run(`while True: print("x" * 100000)`, { timeoutMs: 15_000 });
  expect(r).toMatchObject({ ok: false, error: { type: "Timeout" } });
  expect(job.leftovers()).toBe("");
});

it.concurrent("a script that prints a broken error line is a crash, not the end of the job", async ({ job, expect }) => {
  expect(await job.run(`print("AGINE_ERROR oops", flush=True); import os; os._exit(1)`)).toMatchObject({ ok: false, error: { type: "Crash" } });
});

it.concurrent("the app's environment does not reach generated code", async ({ job, expect }) => {
  process.env.SOME_API_KEY = "sk-secret";
  expect(await job.message(`import os; raise ValueError(os.environ.get("SOME_API_KEY", "nothing"))`)).toMatch(/ValueError: nothing/);
});
