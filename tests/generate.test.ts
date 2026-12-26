import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ROOT, WINDOWS } from "../src/paths.ts";

let home: string;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

function generate(env: object) {
  const child = spawn(process.execPath, ["--import", "tsx", join(ROOT, "src/generate.ts"), "a test"], {
    cwd: ROOT, env: { ...process.env, AGINE_HOME: home, AGINE_CLAUDE: join(ROOT, "tests/fakes/claude.mjs"), FAKE_LOG: join(home, "log"), ...env },
  });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  return { child, done: new Promise<number | null>((r) => child.on("close", r)), text: () => out };
}
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)); };

// Windows has no signals to send
test.skipIf(WINDOWS).each(["SIGHUP", "SIGINT"] as const)("%s stops Claude and marks the job interrupted", async (signal) => {
  const g = generate({ FAKE_CLAUDE: "hang" });
  await until(() => existsSync(join(home, "log")));
  if (signal === "SIGHUP") { g.child.stdout.destroy(); g.child.stderr.destroy(); }      // the terminal is gone
  g.child.kill(signal);
  await g.done;
  const id = readdirSync(join(home, "jobs"))[0]!;
  expect(JSON.parse(readFileSync(join(home, "jobs", id, "job.json"), "utf8")).status).toBe("interrupted");
  const { cwd, pid } = JSON.parse(readFileSync(join(home, "log"), "utf8").trim());
  expect(cwd).toContain(id);
  expect(() => process.kill(pid, 0)).toThrow();
});

test("a missing Blender is reported before Claude starts", async () => {
  const g = generate({ AGINE_BLENDER: "/nowhere/Blender" });
  expect(await g.done).not.toBe(0);
  expect(g.text()).toMatch(/Blender was not found.*blender\.org/s);
  expect(existsSync(join(home, "log"))).toBe(false);
});
