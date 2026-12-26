import { mkdtempSync, readFileSync, realpathSync, rmSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ClaudeError, runClaude } from "../src/claude.ts";
import { ROOT } from "../src/paths.ts";

let cwd: string;
beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  vi.stubEnv("AGINE_CLAUDE", join(ROOT, "tests/fakes/claude.mjs"));
  vi.stubEnv("FAKE_LOG", join(cwd, "log"));
  vi.stubEnv("AGINE_MODEL", undefined);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(cwd, { recursive: true, force: true }); });
const calls = () => readFileSync(join(cwd, "log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const LOCKED = ["-p", "--restricted", "--strict-mcp-config", "--tools", "Read,Write,Edit", "--permission-mode", "acceptEdits",
  "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", "opus"];

test("runs locked down in the job folder and returns the answer", async () => {
  const r = await runClaude({ cwd, prompt: "hi" });
  expect(r).toEqual({ sessionId: "s-1", text: "Done.", costUsd: 0.25 });
  expect(calls()[0]).toMatchObject({ args: LOCKED, input: "hi", cwd });
});

test("says what kind of work goes on, never in Claude's words, and leaves out a short thought", async () => {
  vi.stubEnv("FAKE_CLAUDE", "work");
  const seen: string[] = [];
  await runClaude({ cwd, prompt: "hi", thoughtMs: 300, onWork: (w) => seen.push(w) });
  expect(seen).toEqual(["reading", "thinking", "writing"]);
});

test("continues an earlier conversation, with the chosen model", async () => {
  vi.stubEnv("AGINE_MODEL", "sonnet");
  await runClaude({ cwd, prompt: "more", sessionId: "s-9" });
  expect(calls()[0].args).toEqual([...LOCKED.slice(0, -1), "sonnet", "--resume", "s-9"]);
});

test("the prompt arrives unchanged", async () => {
  const prompt = `a "quoted" 'smith' $HOME \`whoami\` --bare\nyaşlı demirci, çok büyük çekiçli 🔨`;
  await runClaude({ cwd, prompt });
  expect(calls()[0].input).toBe(prompt);
});

test.each([
  ["signed_out", "signed_out"], ["expired", "signed_out"], ["limit", "usage_limit"], ["weekly", "usage_limit"], ["error", "failed"], ["gone", "no_session"], ["silent", "failed"],
])("%s is recognized as %s", async (scenario, problem) => {
  vi.stubEnv("FAKE_CLAUDE", scenario);
  const e = await runClaude({ cwd, prompt: "hi" }).catch((e) => e);
  expect(e).toBeInstanceOf(ClaudeError);
  expect(e.problem).toBe(problem);
  expect(e.message.length).toBeGreaterThan(10);
});

test("a missing program is recognized", async () => {
  vi.stubEnv("AGINE_CLAUDE", "/nowhere/claude");
  await expect(runClaude({ cwd, prompt: "hi" })).rejects.toMatchObject({ problem: "missing" });
});

test("aborting stops it", async () => {
  vi.stubEnv("FAKE_CLAUDE", "hang");
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 500);
  const start = Date.now();
  await expect(runClaude({ cwd, prompt: "hi", signal: stop.signal })).rejects.toThrow(/abort/i);
  expect(Date.now() - start).toBeLessThan(2500);
});

test("a connection that goes silent is started again once", async () => {
  vi.stubEnv("FAKE_CLAUDE", "stall_once");
  let restarts = 0;
  expect((await runClaude({ cwd, prompt: "hi", sessionId: "s-9", quietMs: 600, onRestart: () => { restarts++; } })).text).toBe("Done.");
  expect(restarts).toBe(1);
  expect(calls()).toHaveLength(2);
  expect(calls()[1]).toMatchObject({ args: calls()[0].args, input: expect.stringMatching(/connection was lost[^]*as they were[^]*hi$/) });
});

test("silence twice in a row is reported", async () => {
  vi.stubEnv("FAKE_CLAUDE", "hang");
  await expect(runClaude({ cwd, prompt: "hi", quietMs: 500 })).rejects.toMatchObject({ problem: "failed", message: expect.stringMatching(/stopped answering/) });
  expect(calls()).toHaveLength(2);
});

test("a long think that keeps reporting is left alone", async () => {
  vi.stubEnv("FAKE_CLAUDE", "slow");
  await runClaude({ cwd, prompt: "hi", quietMs: 700 });
  expect(calls()).toHaveLength(1);
});

test("a file can be followed while it is written", async () => {
  vi.stubEnv("FAKE_CLAUDE", "writes");
  const seen: { file: string; text: string; done: boolean }[] = [];
  await runClaude({ cwd, prompt: "hi", onDraft: (file, text, done) => seen.push({ file, text, done }) });
  expect(seen.length).toBeGreaterThan(5);
  for (const [i, s] of seen.entries()) if (i) expect(s.text.startsWith(seen[i - 1]!.text)).toBe(true);
  expect(seen.at(-1)).toEqual({ file: "/job/character.py", text: 'a = "\\n"\nb = "🔨"\n', done: true });
});

test.runIf(process.env.AGINE_REAL)("the real CLI looks at a picture, writes a file and remembers", async () => {
  vi.stubEnv("AGINE_CLAUDE", undefined);
  vi.stubEnv("AGINE_MODEL", "sonnet");
  copyFileSync(process.env.AGINE_REAL!, join(cwd, "thumb.png"));
  writeFileSync(join(cwd, "keep.txt"), "");
  const a = await runClaude({ cwd, prompt: "Look at thumb.png and write the plume's color, one lowercase word, to color.txt." });
  expect(readFileSync(join(cwd, "color.txt"), "utf8").trim()).toBe("red");
  const b = await runClaude({ cwd, sessionId: a.sessionId, prompt: "Without opening files: which color did you write? One word." });
  expect(b.text.toLowerCase()).toContain("red");
}, 120_000);

test("the Claude that Agine starts gets no MCP servers, so it cannot call Agine again", async () => {
  await runClaude({ cwd, prompt: "hi" }); await runClaude({ cwd, prompt: "more", sessionId: "s-9" });
  for (const { args } of calls()) { expect(args).toContain("--strict-mcp-config"); expect(args).not.toContain("--mcp-config"); expect(args[args.indexOf("--tools") + 1]).toBe("Read,Write,Edit"); }
});

test("thinks as much as it is told to, also when a conversation goes on", async () => {
  await runClaude({ cwd, prompt: "hi", effort: "low" });
  await runClaude({ cwd, prompt: "more", effort: "low", sessionId: "s-9" });
  expect(calls().map((c) => c.args)).toEqual([[...LOCKED, "--effort", "low"], [...LOCKED, "--effort", "low", "--resume", "s-9"]]);
});
