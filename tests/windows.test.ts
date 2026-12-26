import { execFileSync, spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { blender, buildAndInspect } from "../src/blender.ts";
import { move } from "../src/files.ts";
import { blenderPath, claudeCommand, findBlender, signInCommand } from "../src/find.ts";
import { KIT, ROOT, WINDOWS } from "../src/paths.ts";
import { runProcess } from "../src/process.ts";
import { moveToTrash } from "../src/system.ts";
import { helper, sandboxArgs } from "../src/windows/helper.ts";
import { drawing, leftovers, xyz } from "./helpers.ts";

let dir: string;
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const folder = (name: string) => { const at = join(dir, name); mkdirSync(at, { recursive: true }); return at; };

test("Claude Code is found the way each installer leaves it", () => {
  const npm = folder("npm"), own = folder("own"), pack = folder("npm/node_modules/@anthropic-ai/claude-code");
  writeFileSync(join(npm, "claude.cmd"), "");
  writeFileSync(join(own, "claude.exe"), "");
  writeFileSync(join(pack, "cli.js"), "");
  writeFileSync(join(pack, "package.json"), JSON.stringify({ bin: { claude: "cli.js" } }));
  vi.stubEnv("AGINE_CLAUDE", undefined);
  vi.stubEnv("PATH", [folder("empty"), npm, own].join(delimiter));
  expect(claudeCommand(true)).toEqual([process.execPath, [join(pack, "cli.js")]]);
  writeFileSync(join(pack, "claude.exe"), "");
  writeFileSync(join(pack, "package.json"), JSON.stringify({ bin: { claude: "claude.exe" } }));
  expect(claudeCommand(true)).toEqual([join(pack, "claude.exe"), []]);
  rmSync(join(npm, "node_modules"), { recursive: true });                                 // a .cmd that leads nowhere is passed over
  expect(claudeCommand(true)).toEqual([join(own, "claude.exe"), []]);
  vi.stubEnv("AGINE_CLAUDE", join(own, "other.exe"));
  expect(claudeCommand(true)).toEqual([join(own, "other.exe"), []]);
  expect(claudeCommand(false)).toEqual([join(own, "other.exe"), []]);
});

test("signing in is written for PowerShell", () => {
  vi.stubEnv("AGINE_CLAUDE", join(folder("O'Brien"), "claude.exe")); vi.stubEnv("PATH", "");
  expect(signInCommand(true)).toBe(`& '${join(dir, "O''Brien", "claude.exe")}' auth login`);
});

test("the newest Blender that an installer put on Windows is taken, and an old one is said to be so", async () => {
  vi.stubEnv("AGINE_BLENDER", undefined); vi.stubEnv("ProgramFiles", dir);
  expect(await findBlender(true)).toEqual({});
  const add = (name: string) => { const at = join(folder(`Blender Foundation/${name}`), "blender.exe"); writeFileSync(at, ""); return at; };
  const old = add("Blender 4.5"); folder("Blender Foundation/Blender 9.9");                 // left empty by an uninstaller
  expect(await findBlender(true)).toEqual({ path: old, version: "4.5", old: true });
  add("Blender 5.2"); const newest = add("Blender 5.10");
  expect(await findBlender(true)).toEqual({ path: newest, version: "5.10", old: false });
});

test("a file that is held for a moment is moved a little later, only on Windows", () => {
  let n = 0;
  const busy = (code: string, times: number) => () => { if (n++ < times) throw Object.assign(new Error(code), { code }); };
  move("a", "b", busy("EPERM", 2), true); expect(n).toBe(3);
  n = 0; expect(() => move("a", "b", busy("ENOENT", 2), true)).toThrow("ENOENT"); expect(n).toBe(1);
  n = 0; expect(() => move("a", "b", busy("EPERM", 2), false)).toThrow("EPERM"); expect(n).toBe(1);
});

test.runIf(WINDOWS)("generated code cannot get out of the sandbox, and each attempt works without it", async () => {
  const server = createServer().listen(0, "127.0.0.1"), secret = join(dir, "secret.txt"), kitCopy = join(dir, "kit.py");
  await new Promise((r) => server.once("listening", r));
  writeFileSync(secret, "secret"); writeFileSync(kitCopy, "");
  // a job that is finished, whose folder was open to its own run
  const other = join(dir, "other/rounds/1");
  copyFileSync(join(xyz, "example.py"), join(folder("other"), "character.py"));
  await buildAndInspect({ jobDir: join(dir, "other"), outDir: other, presetDir: xyz });
  if (process.env.CI) execFileSync("powershell", ["-NoProfile", "-Command", "Set-Clipboard -Value 'Agine test'"]);
  const prepare = (name: string, kit: string) => {
    const out = folder(`${name}/rounds/1`);
    copyFileSync(join(ROOT, "tests/fakes/escape.py"), join(dir, name, "character.py")); copyFileSync(join(ROOT, "tests/fakes/escape.py"), join(out, "character.py"));
    writeFileSync(join(out, "escape.json"), JSON.stringify({
      secret, home: homedir(), outside: join(dir, `${name}-outside.txt`), in_home: join(homedir(), `agine-escape-${name}-${process.pid}.txt`), kit_file: kit, other_job: join(other, "character.blend"),
      port: (server.address() as AddressInfo).port, pid: process.pid, program: [join(process.env.SystemRoot!, "System32", "cmd.exe"), "/c", "exit 0"],
    }));
    return out;
  };
  const results = (text: string) => JSON.parse(text) as Record<string, string>;
  try {
    const plainOut = prepare("plain", kitCopy);
    prepare("boxed", join(KIT, "demos.py"));
    const plain = await runProcess(await blenderPath(), ["-b", "--factory-startup", "-P", join(KIT, "build.py"), "--", plainOut, xyz], { cwd: plainOut, timeoutMs: 60_000 });
    const open = results(JSON.parse(plain.stdout.split("\n").find((l) => l.startsWith("AGINE_ERROR "))!.slice(12)).message);
    if (!process.env.CI) delete open.clipboard;                                           // there may be nothing on it
    expect(new Set(Object.values(open)), JSON.stringify(open)).toEqual(new Set(["worked"]));

    const boxed = await buildAndInspect({ jobDir: join(dir, "boxed"), outDir: join(dir, "boxed/rounds/1"), presetDir: xyz });
    const shut = results(boxed.ok ? "{}" : boxed.error.message);
    expect(Object.keys(shut).length).toBe(15);
    expect(Object.entries(shut).filter(([, r]) => r === "worked"), JSON.stringify(shut)).toEqual([]);
  } finally { server.close(); }
}, drawing(120_000));

test.runIf(WINDOWS)("several sandboxes can start at the same moment, also the very first time", async () => {
  const name = `Agine.Test.${process.pid}.${Date.now()}`, program = await blenderPath(), kit = folder("kit");
  const runs = await Promise.all([1, 2, 3, 4].map((n) => {
    const out = folder(`out${n}`), [run, ...rest] = sandboxArgs([dirname(program), kit], out, [program, "-b", "--version"]);
    return runProcess(helper(), [run!, "--container", name, ...rest], { cwd: out, timeoutMs: 40_000 });
  }));
  const clean = `Add-Type -Name U -Namespace A -MemberDefinition '[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string n);'; exit [A.U]::DeleteAppContainerProfile('${name}')`;
  execFileSync("powershell", ["-NoProfile", "-EncodedCommand", Buffer.from(clean, "utf16le").toString("base64")], { stdio: "pipe" });
  expect(runs.map((r) => [r.code, r.stderr])).toEqual([1, 2, 3, 4].map(() => [0, ""]));
});

test.runIf(WINDOWS)("a link in the job folder stops the next step before it gets any rights", async () => {
  const out = folder("out"), target = folder("private");
  symlinkSync(target, join(out, "link"), "junction");
  const error = await blender("inspect", ["--version"], out, xyz, KIT, {});
  expect(error?.message).toMatch(/there is a link in the job folder/);
  expect(execFileSync("icacls", [target], { encoding: "utf8" })).not.toContain("S-1-15-3-1024");
});

test.runIf(WINDOWS)("Blender ends when Agine is gone, however it went", async () => {
  const out = folder("out"), agine = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]), script = join(ROOT, "tests/fakes/endless.py");
  const args = sandboxArgs([KIT, join(ROOT, "tests/fakes")], out, [await blenderPath(), "-b", "--factory-startup", "-P", script, "--", out]);
  args[2] = String(agine.pid);
  let started = false;
  const r = await runProcess(helper(), args, { cwd: out, timeoutMs: 40_000, onLine: (l) => { if (l.startsWith("ENDLESS")) { started = true; agine.kill(); } } });
  expect([started, r.timedOut]).toEqual([true, false]);
  expect(leftovers(out)).toBe("");
});

test.runIf(WINDOWS)("the Recycle Bin gets what is deleted", async () => {
  const name = `agine-bin-${process.pid}`, at = folder(name);
  writeFileSync(join(at, "a.txt"), "a");
  await moveToTrash(at);
  expect(existsSync(at)).toBe(false);
  const bin = execFileSync("powershell", ["-NoProfile", "-Command", "(New-Object -ComObject Shell.Application).Namespace(10).Items() | ForEach-Object { $_.Name }"], { encoding: "utf8" });
  expect(bin).toContain(name);
  await expect(moveToTrash(at)).rejects.toThrow(/nothing at/);
});
