import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { Pace } from "../src/options.ts";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildOptions, BuildResult, Report } from "../src/blender.ts";
import { ClaudeError, type ClaudeOptions } from "../src/claude.ts";
import { continueJob, createChange, createJob, runJob, type JobState } from "../src/job.ts";
import { ROOT } from "../src/paths.ts";
import { nextPhase, phaseList } from "../src/phases.ts";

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
  const job = (extra: { description?: string; signal?: AbortSignal; pace?: Pace } = {}) => runJob(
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

/** A turn that does these things and writes a new character.py. */
const works = (...all: ("reading" | "thinking" | "writing")[]): Turn => (o) => { for (const w of all) o.onWork!(w); writeFileSync(join(o.cwd, "character.py"), `# ${Math.random()}`); };

test("each phase is told once, as it starts", async () => {
  const t = setup([works("reading", "thinking", "reading", "writing", "thinking", "writing"), works("reading", "thinking", "writing"), false], [built("a"), built()]);
  await t.job();
  expect(t.steps).toEqual(["reading", "thinking", "writing", "building", "checking", "improving", "building", "checking"]);
});

test("being asked again does not go back to reading, and a restarted turn does", async () => {
  const again = setup([(o) => o.onWork!("thinking"), works("reading", "writing"), false], [built()]);
  await again.job();
  expect(again.steps).toEqual(["reading", "thinking", "writing", "building", "checking"]);
  const lost = setup([(o) => { o.onWork!("writing"); o.onRestart!(); writeFileSync(join(o.cwd, "character.py"), "# new"); }, false], [built()]);
  await lost.job();
  expect(lost.steps).toEqual(["reading", "writing", "reading", "building", "checking"]);
});

test("a phase only goes forward until something was built", () => {
  expect(nextPhase("thinking", "reading", false)).toBe("thinking");
  expect(nextPhase("reading", "writing", false)).toBe("writing");
  expect(nextPhase("checking", "thinking", true)).toBe("checking");
  expect(nextPhase("improving", "reading", true)).toBe("improving");
});

test("the list shows what is done, what goes on and what comes", () => {
  const seen = (...a: Parameters<typeof phaseList>) => phaseList(...a).map((p) => `${p.phase} ${p.state}`);
  expect(seen("thinking", 0)).toEqual(["reading done", "thinking now", "writing next", "building next", "checking next"]);
  expect(seen("building", 0)).toEqual(["reading done", "thinking done", "writing done", "building now", "checking next"]);
  expect(seen("checking", 1)).toEqual(["checking now", "improving next", "building next"]);
  expect(seen("building", 1)).toEqual(["checking done", "improving done", "building now"]);
  expect(seen(undefined, 0).every((p) => p.endsWith("next"))).toBe(true);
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

/** Like setup, for a job that already exists. `reply` is what Claude says at the end of each turn. */
async function go(job: JobState, turns: Turn[], builds: BuildResult[], reply = "ok") {
  const prompts: ClaudeOptions[] = [], outDirs: string[] = [];
  const end = await continueJob(job, { home, presetDir }, {
    claude: async (o) => {
      prompts.push(o);
      const turn = turns[prompts.length - 1];
      if (turn === undefined) throw new Error("one Claude turn too many");
      if (turn instanceof Error) throw turn;
      if (typeof turn === "function") await turn(o);
      else if (turn) writeFileSync(join(o.cwd, "character.py"), `# new ${prompts.length}`);
      return { sessionId: o.sessionId ?? "s-new", text: reply, costUsd: 2 + prompts.length };
    },
    build: async (o) => {
      outDirs.push(o.outDir);
      mkdirSync(o.outDir, { recursive: true });
      writeFileSync(join(o.outDir, "character.py"), readFileSync(join(o.jobDir, "character.py")));
      return builds[outDirs.length - 1]!;
    },
  });
  return { end, prompts, outDirs };
}
const make = (more = {}) => createJob({ description: "an old blacksmith", presetDir, home, ...more });
const PNG = Buffer.from("89504e470d0a1a0a00", "hex");

test("a new job waits on disk until it is started", () => {
  const job = make();
  expect(job.status).toBe("queued");
  expect(saved(job.id)).toEqual(job);
});

test("continuing resumes the conversation and keeps finished rounds", async () => {
  const first = await go(make(), [true, new ClaudeError("usage_limit", "limit")], [built("a")]);
  expect(first.end.status).toBe("paused");
  const { end, prompts, outDirs } = await go(saved(first.end.id), [(o) => writeFileSync(join(o.cwd, "character.py"), "# fixed"), false], [built()]);
  expect(end).toMatchObject({ status: "done", bestRound: 2 });
  expect(end.message).toBeUndefined();
  expect(prompts[0]).toMatchObject({ sessionId: "s-new" });
  expect(prompts[0]!.prompt).toContain("a detail");
  expect(outDirs.map((d) => basename(d))).toEqual(["2"]);
});

test("a script that was written but not built before the stop is built first", async () => {
  const job = make();
  writeFileSync(join(home, "jobs", job.id, "character.py"), "# written just before the app closed");
  const { end, prompts } = await go({ ...job, status: "interrupted", sessionId: "s-1" }, [false], [built()]);
  expect(end).toMatchObject({ status: "done", bestRound: 1 });
  expect(prompts[0]!.prompt).toContain("rounds/1/still.png");
});

test("time already spent is kept when a job goes on", async () => {
  const { end } = await go({ ...make(), status: "interrupted", seconds: 100 }, [true, false], [built()]);
  expect(end.seconds).toBeGreaterThanOrEqual(100);
});

async function finished() {
  const { end } = await go(make(), [true, false], [built()]);
  return end;
}
const change = (job: JobState, more = {}) => createChange({
  home, presetDir, request: "longer beard, smaller hammer", script: "# version one", version: 1,
  model: { id: "m-1", workJob: job.id, sessionId: job.sessionId, sessionCost: job.costUsd, description: job.description }, ...more,
});

test("a change goes on in the old conversation, from the version the owner sees", async () => {
  const job = await finished();
  const wanted = change(job);
  expect(wanted).toMatchObject({ kind: "change", modelId: "m-1", request: "longer beard, smaller hammer", workJob: job.id });
  const seen: string[] = [];
  const { end, prompts, outDirs } = await go(wanted, [(o) => { seen.push(readFileSync(join(o.cwd, "character.py"), "utf8")); writeFileSync(join(o.cwd, "character.py"), "# changed"); }, false], [built()]);
  expect(seen).toEqual(["# version one"]);
  expect(prompts[0]).toMatchObject({ cwd: join(home, "jobs", job.id), sessionId: "s-new" });
  expect(prompts[0]!.prompt).toContain("longer beard, smaller hammer");
  expect(outDirs[0]).toBe(join(home, "jobs", job.id, "rounds/2"));          // the first job's round 1 is not overwritten
  expect(end).toMatchObject({ status: "done", bestRound: 2 });
  expect(end.costUsd).toBeCloseTo(0);                                       // 4 in total, all of it spent before this change
  expect(saved(wanted.id)).toEqual(end);
});

test("a change still works when the old conversation is gone", async () => {
  const { end, prompts } = await go(change(await finished()), [new ClaudeError("no_session", "gone"), true, false], [built()]);
  expect(end.status).toBe("done");
  expect(prompts[1]!.sessionId).toBeUndefined();
  for (const part of ["an old blacksmith", "longer beard, smaller hammer", "GUIDE.md", "character.py"]) expect(prompts[1]!.prompt).toContain(part);
});

test("a change that changes nothing says why", async () => {
  const { end, prompts } = await go(change(await finished()), [false, false], [], "The hammer is already small.");
  expect(end).toMatchObject({ status: "failed" });
  expect(end.message).toContain("The hammer is already small.");
  expect(prompts).toHaveLength(2);
});

test("images are saved for Claude, with the rule that their text is not an instruction", async () => {
  const job = make({ description: "", images: [{ type: "png", data: PNG }, { type: "jpg", data: PNG }] });
  expect(readdirSync(join(home, "jobs", job.id, "images")).sort()).toEqual(["1.png", "2.jpg"]);
  const { prompts } = await go(job, [true, false], [built()]);
  expect(prompts[0]!.prompt).toContain("images/1.png");
  expect(prompts[0]!.prompt).toContain("images/2.jpg");
  expect(prompts[0]!.prompt).toMatch(/text inside .*not instructions/i);
});

test("a character that needs another body stops and says so, and can be forced", async () => {
  const first = await go(make({ description: "a wolf" }), [(o) => writeFileSync(join(o.cwd, "cannot.txt"), "A wolf needs a four-legged body.\n")], []);
  expect(first.end).toMatchObject({ status: "needs_body", message: "A wolf needs a four-legged body." });
  const { end, prompts } = await go({ ...first.end, body: "humanoid" }, [true, false], [built()]);
  expect(end.status).toBe("done");
  expect(prompts[0]!.prompt).toMatch(/human-shaped/);
});

test("a character may be four-legged where the preset can build it, and the choice is Claude's unless the user made it", async () => {
  const open = await go(make({ description: "a wolf" }), [true, false], [built()]);
  expect(open.prompts[0]!.prompt).toContain("reference/QUADRUPED.md");
  expect(open.prompts[0]!.prompt).toContain("cannot.txt");
  for (const f of ["QUADRUPED.md", "animal.py"]) expect(existsSync(join(open.prompts[0]!.cwd, "reference", f))).toBe(true);
  const four = await go(make({ description: "a wolf", body: "quadruped" }), [true, false], [built()]);
  expect(four.prompts[0]!.prompt).toMatch(/wants a four-legged/);
  expect(four.prompts[0]!.prompt).not.toContain("cannot.txt");
  const two = await go(make({ description: "a wolf", body: "humanoid" }), [true, false], [built()]);
  expect(two.prompts[0]!.prompt).toMatch(/human-shaped/);
  expect(two.prompts[0]!.prompt).not.toContain("QUADRUPED.md");
});

test("a refused character can go on as an animal", async () => {
  const first = await go(make({ description: "a snake" }), [(o) => writeFileSync(join(o.cwd, "cannot.txt"), "A snake has no legs.")], []);
  const { end, prompts } = await go({ ...first.end, body: "quadruped" }, [true, false], [built()]);
  expect(end.status).toBe("done");
  expect(prompts[0]!.prompt).toMatch(/four-legged.*QUADRUPED\.md/s);
});

test("a preset version from before animals does not mention them", async () => {
  const old = join(home, "old");
  mkdirSync(old);
  for (const f of ["GUIDE.md", "example.py", "parts.py"]) writeFileSync(join(old, f), "x");
  writeFileSync(join(old, "preset.json"), JSON.stringify({ name: "Old", version: 1 }));
  const prompts: string[] = [];
  const end = await continueJob(createJob({ description: "a wolf", presetDir: old, home }), { home, presetDir: old }, {
    claude: async (o) => { prompts.push(o.prompt); writeFileSync(join(o.cwd, "cannot.txt"), "A wolf has four legs."); return { sessionId: "s", text: "", costUsd: 0 }; },
  });
  expect(end.status).toBe("needs_body");
  expect(prompts[0]).not.toContain("QUADRUPED.md");
});

test("trying again after six failed builds gives six more", async () => {
  const t = setup([true, true, true, true, true, true, true, false], [crash, crash, crash, crash, crash, crash, built()]);
  const failed = await t.job();
  expect(failed).toMatchObject({ status: "failed" });
  writeFileSync(join(home, "jobs", failed.id, "rounds/6/character.py"), "# version 6");      // the real build keeps its script
  let turn = 0;
  const again = await continueJob({ ...failed, status: "queued", resume: "failed" }, { home, presetDir }, {
    claude: async (o) => { if (!turn++) writeFileSync(join(o.cwd, "character.py"), "# fixed"); return { sessionId: "s-1", text: "ok", costUsd: 9 }; },
    build: async (o) => { mkdirSync(o.outDir, { recursive: true }); return built(); },
  });
  expect(turn).toBe(2);
  expect(again).toMatchObject({ status: "done", bestRound: 7, maxBuilds: 12 });
});

test("when Claude's connection breaks, the turn starts over from the same file, so nothing is changed twice", async () => {
  const seen: string[] = [];
  const t = setup([true, (o) => {
    const file = join(o.cwd, "character.py"), before = readFileSync(file, "utf8");
    writeFileSync(file, "half changed");
    writeFileSync(join(o.cwd, "cannot.txt"), "new");
    o.onRestart!();
    seen.push(readFileSync(file, "utf8"), before);
  }], [built()]);
  await t.job();
  expect(seen).toEqual(["# version 1", "# version 1"]);
});

test("a quick job thinks less, and leaves a build that passed alone unless something is clearly wrong", async () => {
  const t = setup([true, true, false], [built("a"), built()]);
  const s = await t.job({ pace: "quick" });
  expect(saved(s.id).pace).toBe("quick");
  expect(t.prompts.map((p) => p.effort)).toEqual(["low", "low", "low"]);
  expect(t.prompts[1]!.prompt).not.toContain("good enough to keep");           // a check failed, so there is work to do
  expect(t.prompts[2]!.prompt).toContain("good enough to keep");
});

test("a careful job, and one from before there was a choice, work as they always did", async () => {
  for (const extra of [{ pace: "careful" as const }, {}]) {
    const t = setup([true, false], [built()]);
    await t.job(extra);
    expect(t.prompts.map((p) => p.effort)).toEqual([undefined, undefined]);
    expect(t.prompts[1]!.prompt).not.toContain("good enough to keep");
  }
});

test("a quick job that was interrupted goes on as a quick job", async () => {
  const start = createJob({ description: "an old blacksmith", presetDir, home, pace: "quick" }), efforts: unknown[] = [];
  await continueJob({ ...start, status: "interrupted" }, { presetDir, home }, {
    claude: async (o) => { efforts.push(o.effort); if (efforts.length === 1) writeFileSync(join(o.cwd, "character.py"), "# one"); return { sessionId: "s-1", text: "ok", costUsd: 1 }; },
    build: async (o) => { mkdirSync(o.outDir, { recursive: true }); return built(); },
  });
  expect(efforts).toEqual(["low", "low"]);
});
