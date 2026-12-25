import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { buildAndInspect, type BuildError, type Check } from "./blender.ts";
import { ClaudeError, runClaude } from "./claude.ts";
import { KIT } from "./paths.ts";
import { errorPrompt, firstPrompt, reviewPrompt, unchangedPrompt } from "./prompts.ts";

export type Round = { n: number; seconds: number; failed: { id: string; detail: string }[]; error?: BuildError };
export type JobState = {
  id: string; description: string; preset: string; presetVersion: number; sessionId?: string;
  status: "running" | "done" | "done_with_problems" | "failed" | "interrupted" | "paused";
  rounds: Round[]; bestRound?: number; costUsd: number; seconds: number; message?: string;
};
export type JobOptions = {
  description: string; presetDir: string; home: string; signal?: AbortSignal; onStep?: (step: string) => void;
};
const defaults = { claude: runClaude, build: buildAndInspect, maxBuilds: 6, maxMs: 30 * 60_000 };

/** Description in, checked character out: Claude writes, the app builds and checks, until Claude is satisfied. */
export async function runJob(o: JobOptions, overrides: Partial<typeof defaults> = {}): Promise<JobState> {
  const { claude, build, maxBuilds, maxMs } = { ...defaults, ...overrides };
  if (!o.description.trim()) throw new Error("Describe the character first.");
  const preset = JSON.parse(readFileSync(join(o.presetDir, "preset.json"), "utf8"));
  const id = jobId(o.description), dir = join(o.home, "jobs", id), script = join(dir, "character.py");
  prepare(dir, o.presetDir);

  const job: JobState = {
    id, description: o.description, preset: basename(o.presetDir), presetVersion: preset.version, status: "running", rounds: [], costUsd: 0, seconds: 0,
  };
  const began = Date.now();
  const save = () => {
    job.seconds = Math.round((Date.now() - began) / 1000);
    const file = join(dir, "job.json");
    writeFileSync(`${file}.tmp`, JSON.stringify(job, null, 1));
    renameSync(`${file}.tmp`, file);
  };
  const step = (text: string) => { save(); o.onStep?.(text); };
  const read = () => existsSync(script) ? readFileSync(script, "utf8") : undefined;

  const timeUp = AbortSignal.timeout(maxMs);
  const signal = o.signal ? AbortSignal.any([o.signal, timeUp]) : timeUp;
  let source: string | undefined, prompt = firstPrompt(o.description), reminded = false;
  try {
    for (;;) {
      step(job.rounds.length ? "Claude is looking at the result" : "Claude is designing the character");
      const answer = await claude({ cwd: dir, prompt, sessionId: job.sessionId, signal, onText: (t) => o.onStep?.(`Claude: ${t}`) });
      job.sessionId = answer.sessionId;
      job.costUsd = answer.costUsd;

      const next = read(), last = job.rounds.at(-1);
      if (next === source) {
        if (reminded || (last && passed(last))) break;
        reminded = true;
        prompt = unchangedPrompt(next !== undefined);
        continue;
      }
      source = next;
      reminded = false;
      if (source === undefined) continue;

      const n = job.rounds.length + 1, started = Date.now(), outDir = join(dir, "rounds", String(n));
      step(`Building and checking, round ${n}`);
      const result = await build({ jobDir: dir, outDir, presetDir: o.presetDir, signal });
      const problems = result.ok ? result.report.checks.filter((c) => !c.ok && !c.warn_only) : [];
      const round: Round = {
        n, seconds: Math.round((Date.now() - started) / 1000), failed: problems.map(({ id, detail }) => ({ id, detail })),
        ...(result.ok ? {} : { error: result.error }),
      };
      job.rounds.push(round);
      job.bestRound = best(job.rounds);
      step(describe(round, problems));
      if (n >= maxBuilds) break;
      prompt = result.ok ? reviewPrompt(n, problems) : errorPrompt(result.error);
    }
    settle(job);
  } catch (e) {
    if (o.signal?.aborted) job.status = "interrupted";
    else if (timeUp.aborted) settle(job, `The time limit of ${Math.round(maxMs / 60_000)} minutes was reached.`);
    else if (e instanceof ClaudeError && e.problem === "usage_limit") { job.status = "paused"; job.message = e.message; }
    else if (e instanceof ClaudeError && e.problem === "failed") settle(job, e.message);
    else { job.status = "failed"; job.message = (e as Error).message; }
  }
  save();
  return job;
}

const passed = (r: Round) => !r.error && !r.failed.length;

function best(rounds: Round[]) {
  let found: Round | undefined;
  for (const r of rounds) if (!r.error && (!found || r.failed.length <= found.failed.length)) found = r;
  return found?.n;
}

function settle(job: JobState, message?: string) {
  const round = job.rounds.find((r) => r.n === job.bestRound);
  job.status = !round ? "failed" : passed(round) ? "done" : "done_with_problems";
  if (message) job.message = message;
  else if (!round) job.message = "No version of the character could be built.";
}

function describe(r: Round, problems: Check[]) {
  if (r.error) return `Round ${r.n} did not build: ${r.error.type}: ${r.error.message}`;
  return `Round ${r.n}: ${problems.length ? problems.map((c) => c.detail).join("; ") : "every check passed"}`;
}

/** The job folder, with copies of what Claude reads. The build never uses these copies. */
function prepare(dir: string, presetDir: string) {
  const reference = join(dir, "reference");
  mkdirSync(join(reference, "agine"), { recursive: true });
  for (const f of ["GUIDE.md", "example.py", "parts.py"]) cpSync(join(presetDir, f), join(reference, f));
  for (const f of ["mesh.py", "palette.py", "rig.py"]) cpSync(join(KIT, "agine", f), join(reference, "agine", f));
}

function jobId(description: string) {
  const time = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const words = description.slice(0, 200).toLowerCase().replaceAll("ı", "i").normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().split(/[\s-]+/);
  const slug = words.join("-").slice(0, 40).replace(/^-+|-+$/g, "");
  return [time, slug, randomBytes(2).toString("hex")].filter(Boolean).join("-");
}
