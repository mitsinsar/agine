import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildOptions, BuildResult, Report } from "../src/blender.ts";
import { ClaudeError, type ClaudeOptions } from "../src/claude.ts";
import { runJob, type JobState } from "../src/job.ts";
import { ROOT } from "../src/paths.ts";

const presetDir = join(ROOT, "presets/xyz");
let home: string;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

const check = (id: string, ok: boolean, warn_only = false) =>
  ({ id, ok, warn_only, detail: ok ? "" : `${id} detail`, value: 1, limit: 0, unit: "cm", frames: {} });
const built = (...failed: string[]): BuildResult => ({
  ok: true, dir: "", report: { ok: !failed.length, checks: [check("floor", true), ...failed.map((f) => check(f, false))] } as Report,
});
const crash: BuildResult = { ok: false, error: { type: "NameError", message: "name 'q' is not defined", line: 7 } };

/** Each turn: true writes a new character.py, false leaves it, an error is thrown, a function runs. */
type Turn = boolean | Error | ((o: ClaudeOptions) => void | Promise<void>);
function setup(turns: Turn[], builds: BuildResult[], more = {}) {
  const prompts: ClaudeOptions[] = [], built: BuildOptions[] = [];
  const steps: string[] = [];
  const job = (extra: { description?: string; signal?: AbortSignal } = {}) => runJob(
    { description: "an old blacksmith", presetDir, home, onStep: (s) => steps.push(s), ...extra },
    {
      claude: async (o) => {
        prompts.push(o);
        const turn = turns[prompts.length - 1];
        if (turn === undefined) throw new Error("one Claude turn too many");
        if (turn instanceof Error) throw turn;
        if (typeof turn === "function") await turn(o);
        else if (turn) writeFileSync(join(o.cwd, "character.py"), `# version ${prompts.length}`);
        return { sessionId: "s-1", text: "ok", costUsd: 0.5 * prompts.length };       // the CLI reports the total of the whole conversation
      },
      build: async (o) => {
        built.push(o);
        mkdirSync(o.outDir, { recursive: true });
        return builds[built.length - 1]!;
      },
      ...more,
    });
  return { job, prompts, built, steps };
}
const saved = (id: string): JobState => JSON.parse(readFileSync(join(home, "jobs", id, "job.json"), "utf8"));

test("passes the first time, then Claude looks and is satisfied", async () => {
  const t = setup([true, false], [built()]);
  const s = await t.job();
  expect(s).toMatchObject({ status: "done", bestRound: 1, costUsd: 1, sessionId: "s-1", preset: "xyz", description: "an old blacksmith" });
  expect(s.seconds).toBeGreaterThanOrEqual(0);
  expect(saved(s.id)).toEqual(s);
  expect(t.prompts.map((p) => p.sessionId)).toEqual([undefined, "s-1"]);
  expect(t.prompts[1]!.prompt).toContain("rounds/1/still.png");
  expect(t.prompts[1]!.prompt).toContain("rounds/1/motion.png");
  expect(readdirSync(join(home, "jobs", s.id)).sort()).toEqual(["character.py", "job.json", "reference", "rounds"]);
  for (const f of ["GUIDE.md", "example.py", "parts.py", "agine/mesh.py"]) expect(existsSync(join(home, "jobs", s.id, "reference", f))).toBe(true);
});

test("a crash is told to Claude and counts as a round", async () => {
  const t = setup([true, true, false], [crash, built()]);
  const s = await t.job();
  expect(s).toMatchObject({ status: "done", bestRound: 2 });
  expect(s.rounds).toHaveLength(2);
  expect(t.prompts[1]!.prompt).toMatch(/line 7.*name 'q' is not defined/s);
  expect(t.prompts[1]!.prompt).not.toContain("still.png");
});

test("a failing check is fixed on round 3", async () => {
  const t = setup([true, true, true, false], [built("gear_body"), built("gear_body"), built()]);
  expect(await t.job()).toMatchObject({ status: "done", bestRound: 3 });
  expect(t.prompts[1]!.prompt).toContain("gear_body detail");
  expect(t.prompts[3]!.prompt).not.toContain("detail");
});

test("measurements that are only for information are not given to Claude", async () => {
  const info: BuildResult = { ok: true, dir: "", report: { ok: true, checks: [check("cloth_legs", false, true)] } as Report };
  const t = setup([true, false], [info]);
  expect((await t.job()).status).toBe("done");
  expect(t.prompts[1]!.prompt).not.toContain("cloth_legs");
});

test("stops after six builds and picks the best round, the latest on a tie", async () => {
  const t = setup([true, true, true, true, true, true], [built("a", "b"), built("a"), crash, built("b"), built("a", "b"), crash]);
  const s = await t.job();
  expect(s).toMatchObject({ status: "done_with_problems", bestRound: 4 });
  expect(s.rounds).toHaveLength(6);
});

test("an earlier passing round beats a later failing one", async () => {
  expect(await setup([true, true, false, false], [built(), built("a")]).job()).toMatchObject({ status: "done", bestRound: 1 });
});

test("no round that builds means failed", async () => {
  const s = await setup([true, false, false], [crash]).job();
  expect(s.status).toBe("failed");
  expect(s.bestRound).toBeUndefined();
  expect(s.message).toBeTruthy();
});

test("an unchanged file with failing checks is asked about exactly once more", async () => {
  const t = setup([true, false, false], [built("a")]);
  expect(await t.job()).toMatchObject({ status: "done_with_problems", bestRound: 1 });
  expect(t.prompts).toHaveLength(3);
});

test("never writing a file is asked about once more, then fails", async () => {
  const t = setup([false, false], []);
  expect((await t.job()).status).toBe("failed");
  expect(t.built).toHaveLength(0);
});

test("the time limit stops Claude and keeps the best round", async () => {
  const wait: Turn = (o) => new Promise((_, no) => o.signal!.addEventListener("abort", () => no(o.signal!.reason)));
  const s = await setup([true, wait], [built("a")], { maxMs: 300 }).job();
  expect(s).toMatchObject({ status: "done_with_problems", bestRound: 1 });
  expect(s.message).toMatch(/time/i);
});

test("the usage limit pauses the job and keeps earlier rounds", async () => {
  const s = await setup([true, new ClaudeError("usage_limit", "Your Claude usage limit is reached.")], [built("a")]).job();
  expect(s).toMatchObject({ status: "paused", bestRound: 1, message: "Your Claude usage limit is reached." });
  expect(saved(s.id).rounds).toHaveLength(1);
});

test.each(["signed_out", "missing"] as const)("%s fails with what to do", async (problem) => {
  expect(await setup([new ClaudeError(problem, "Do this.")], []).job()).toMatchObject({ status: "failed", message: "Do this." });
});

test("aborting marks the job interrupted", async () => {
  const stop = new AbortController();
  const s = await setup([true, () => { stop.abort(); throw stop.signal.reason; }], [built("a")]).job({ signal: stop.signal });
  expect(s).toMatchObject({ status: "interrupted", bestRound: 1 });
  expect(saved(s.id).status).toBe("interrupted");
});

test("an empty description is refused before anything starts", async () => {
  const t = setup([], []);
  await expect(t.job({ description: "  \n" })).rejects.toThrow(/describe/i);
  expect(t.prompts).toHaveLength(0);
  expect(existsSync(join(home, "jobs"))).toBe(false);
});

test("any description reaches Claude unchanged and gives a safe folder name", async () => {
  const description = `../yaşlı "demirci" $HOME \`x\` 🔨 ` + "çok uzun ".repeat(2000);
  const t = setup([true, false], [built()]);
  const s = await t.job({ description });
  expect(t.prompts[0]!.prompt).toContain(description);
  expect(s.id).toMatch(/^[a-z0-9-]{10,70}$/);
});

test("editing the copies in reference has no effect on the build", async () => {
  const t = setup([(o) => { writeFileSync(join(o.cwd, "reference/parts.py"), "bad"); writeFileSync(join(o.cwd, "character.py"), "x"); }, false], [built()]);
  await t.job();
  expect(t.built[0]!.presetDir).toBe(presetDir);
  expect(readFileSync(join(presetDir, "parts.py"), "utf8")).not.toBe("bad");
});
