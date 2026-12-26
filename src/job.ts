import { randomBytes } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { buildAndInspect, scriptName, type BuildError, type Report } from "./blender.ts";
import { ClaudeError, runClaude } from "./claude.ts";
import type { Colors } from "./colors.ts";
import { isItemKind, isWorldKind, usualTriangles, type Motion, type Options, type Pace, type PresetOptions } from "./options.ts";
import { Live, type OnLive } from "./live.ts";
import { KIT, ROOT } from "./paths.ts";
import { nextPhase, type Phase } from "./phases.ts";
import { buildPreset, joinGuide, PRESET_SOURCES, presetSources, type Sources } from "./preset-build.ts";
import { guideOf, thingOf, worldProblems } from "./world.ts";
import { changePrompt, errorPrompt, firstPrompt, insistPrompt, pickUpPrompt, presetChangePrompt, presetPickUpPrompt, presetPrompt, presetReviewPrompt, reviewPrompt, unchangedPrompt } from "./prompts.ts";

export type Round = { n: number; seconds: number; failed: { id: string; detail: string }[]; /** Not what was asked for, but no reason to fail. */ notes?: string[]; error?: BuildError };
export type Status = "queued" | "running" | "done" | "done_with_problems" | "failed" | "interrupted" | "paused" | "canceled" | "needs_body";
export type GearTriangles = { weapon?: number; shield?: number };
export type JobState = {
  id: string; kind: "create" | "change" | "preset" | "preset_change" | "gear" | "colors"; created: string; status: Status;
  /** The job whose folder Claude works in. A conversation can only be resumed from the folder it began in. */
  workJob: string; modelId?: string; requestId?: string;
  description: string; request?: string; fromVersion?: number; images: string[]; body?: string; bodies?: string[];
  /** How many triangles the owner chose, and the other choices. */
  triangles?: number; options?: Options;
  /** Only for a new model. Without it, Claude works carefully. */
  pace?: Pace;
  /** The most it may have when the owner chose no number: what its gear needs is on top of the usual. */
  limit?: number;
  /** How many triangles of the limit are for gear from the library. */
  gear?: GearTriangles;
  /** What the owner painted over the preset's colors. */
  colors?: Colors;
  /** For a preset job, the preset it makes. */
  preset: string; presetVersion: number; presetName?: string; presetOptions?: PresetOptions;
  sessionId?: string; sessionCost: number; costBefore: number;
  rounds: Round[]; bestRound?: number; costUsd: number; seconds: number; message?: string; note?: string;
  /** More than the usual number when the owner asked to try again. */
  maxBuilds?: number;
  /** What a waiting job was before it was continued. */
  resume?: Status;
  /** In the library or given up, so there is nothing left to do. */
  filed?: boolean;
};
export type Image = { type: "png" | "jpg" | "webp" | "gif"; data: Buffer };
type Where = { presetDir: string; home: string };
type CreateOptions = Where & { description: string; preset?: string; images?: Image[]; body?: string; triangles?: number; options?: Options; pace?: Pace; requestId?: string };
type ChangeOptions = Where & {
  request: string; script: string; version: number; preset?: string; /** Only for a weapon, shield or item. */ body?: string; images?: Image[]; triangles?: number; limit?: number; gear?: GearTriangles; colors?: Colors; options?: Options; requestId?: string;
  model: { id: string; workJob: string; sessionId?: string; sessionCost?: number; description: string };
};
export type JobContext = Where & { signal?: AbortSignal; onStep?: (phase: Phase) => void; onSave?: (job: JobState) => void; onLive?: OnLive };
export type JobOptions = CreateOptions & JobContext;
export type Tools = { claude: typeof runClaude; build: typeof buildAndInspect; buildPreset: typeof buildPreset; maxBuilds: number; maxMs: number };
const defaults: Tools = { claude: runClaude, build: buildAndInspect, buildPreset, maxBuilds: 6, maxMs: 30 * 60_000 };

export const jobDir = (home: string, id: string) => join(home, "jobs", id);

export function saveJob(home: string, job: JobState) {
  const file = join(jobDir(home, job.id), "job.json");
  writeFileSync(`${file}.tmp`, JSON.stringify(job, null, 1));
  renameSync(`${file}.tmp`, file);
}

export function createJob(o: CreateOptions): JobState {
  if (!o.description.trim() && !o.images?.length) throw new Error("Describe it first, or add an image.");
  const id = jobId(o.description || "from-images");
  return write(o, { id, kind: "create", workJob: id, description: o.description, ...(o.body ? { body: o.body } : {}), ...chosen(o), ...(o.pace ? { pace: o.pace } : {}), bodies: bodiesOf(o.presetDir), sessionCost: 0, costBefore: 0 });
}

const chosen = (o: Pick<CreateOptions, "triangles" | "options">) => ({ ...(o.triangles ? { triangles: o.triangles } : {}), ...(o.options ? { options: o.options } : {}) });

/** A change to a finished character. It starts from the script of the version the owner is looking at. */
export function createChange(o: ChangeOptions): JobState {
  if (!o.request.trim() && !o.images?.length) throw new Error("Say what to change first.");
  const { id: modelId, workJob, sessionId, sessionCost = 0, description } = o.model;
  const job = write(o, {
    id: jobId(o.request || "from-images"), kind: "change", modelId, workJob, description, request: o.request, fromVersion: o.version, ...(o.body ? { body: o.body } : {}), ...chosen(o), ...(o.limit && !o.triangles ? { limit: o.limit, ...(o.gear ? { gear: o.gear } : {}) } : {}), ...(o.colors ? { colors: o.colors } : {}),
    ...(sessionId ? { sessionId } : {}), sessionCost, costBefore: sessionId ? sessionCost : 0,
  });
  writeFileSync(join(jobDir(o.home, job.id), "base.py"), o.script);
  return job;
}

/** New gear for a finished character. The app does it alone, in a folder of its own, so Claude's conversation is not touched. */
export function createGearJob(o: Where & { preset: string; script: string; request: string; version: number; limit: number; gear: GearTriangles; colors?: Colors; options?: Options; requestId?: string; model: { id: string; description: string; sessionCost?: number } }): JobState {
  const id = jobId("gear");
  const job = write(o, { id, kind: "gear", workJob: id, modelId: o.model.id, description: o.model.description, request: o.request, fromVersion: o.version, limit: o.limit, gear: o.gear, ...(o.colors ? { colors: o.colors } : {}), ...(o.options ? { options: o.options } : {}), sessionCost: o.model.sessionCost ?? 0, costBefore: 0 });
  writeFileSync(join(jobDir(o.home, id), "character.py"), o.script);
  return job;
}

/** Other colors for a finished model. Starts from its .blend, so the shapes stay exactly as they are. */
export function createColorsJob(o: Where & { preset: string; versionDir: string; request: string; version: number; body: string; colors: Colors; triangles?: number; limit?: number; gear?: GearTriangles; options?: Options; requestId?: string; model: { id: string; description: string; sessionCost?: number } }): JobState {
  const id = jobId("colors");
  const job = write(o, { id, kind: "colors", workJob: id, modelId: o.model.id, description: o.model.description, request: o.request, fromVersion: o.version, body: o.body, colors: o.colors, ...chosen(o), ...(o.limit ? { limit: o.limit } : {}), ...(o.gear ? { gear: o.gear } : {}), sessionCost: o.model.sessionCost ?? 0, costBefore: 0 });
  for (const f of ["character.py", "character.blend"]) copyFileSync(join(o.versionDir, f), join(jobDir(o.home, id), f));
  return job;
}

/** What the app does alone, without Claude. */
export const isQuick = (job: Pick<JobState, "kind">) => job.kind === "gear" || job.kind === "colors";

async function runQuick(start: JobState, o: JobContext, build: Tools["build"]): Promise<JobState> {
  const { message: _, resume: __, ...rest } = structuredClone(start), job: JobState = { ...rest, status: "running", rounds: [] }, dir = jobDir(o.home, job.id), began = Date.now();
  delete job.bestRound;
  saveJob(o.home, job);
  o.onSave?.(job);
  const painting = job.kind === "colors", item = isItemKind(job.body);
  o.onStep?.(painting ? "painting" : "building");
  try {
    const r = await build({ jobDir: dir, outDir: join(dir, "rounds/1"), presetDir: tunePreset(o.presetDir, join(dir, "preset"), job.triangles, job.options?.motion, item ? itemBudget(o.presetDir, job.body) : job.limit), ...(item ? { item } : {}), ...(painting ? { finished: true, colors: job.colors ?? {} } : job.colors ? { colors: job.colors } : {}), ...(o.signal ? { signal: o.signal } : {}) });
    if (r.ok) {
      const failed = r.report.checks.filter((c) => !c.ok && !c.warn_only).map(({ id, detail }) => ({ id, detail })), round: Round = { n: 1, seconds: Math.round((Date.now() - began) / 1000), failed };
      Object.assign(job, { rounds: [round], bestRound: 1, status: failed.length ? "done_with_problems" : "done" });
    } else {
      const color = /unknown color '([^']+)'/.exec(r.error.message)?.[1];
      Object.assign(job, { status: "failed", message: color ? `It uses the color "${color.replaceAll("_", " ")}", which version ${job.presetVersion} of the preset does not have.` : painting ? `The colors could not be saved: ${r.error.message}` : `The character could not be built with it: ${r.error.message}` });
    }
  } catch (e) { Object.assign(job, o.signal?.aborted ? { status: "interrupted" } : { status: "failed", message: (e as Error).message }); }
  if (o.signal?.aborted) job.status = "interrupted";
  job.seconds = Math.round((Date.now() - began) / 1000);
  saveJob(o.home, job);
  o.onSave?.(job);
  return job;
}

type NewPresetJob = { home: string; slug: string; name: string; version: number; description: string; images?: Image[]; options?: PresetOptions; requestId?: string };
/** The first draft of a new preset. */
export function createPresetJob(o: NewPresetJob): JobState {
  if (!o.description.trim() && !o.images?.length) throw new Error("Describe the style first, or add an image.");
  const id = jobId(`preset ${o.slug}`);
  return write({ ...o, preset: o.slug }, { id, kind: "preset", workJob: id, description: o.description, presetName: o.name, presetVersion: o.version, ...(o.options ? { presetOptions: o.options } : {}), sessionCost: 0, costBefore: 0 });
}

/** A change to a preset, from the files of the version the owner is looking at. */
export function createPresetChange(o: NewPresetJob & { request: string; sources: Sources; workJob?: string; sessionId?: string; sessionCost?: number }): JobState {
  if (!o.request.trim() && !o.images?.length) throw new Error("Say what to change first.");
  const id = jobId(`preset ${o.slug}`), goesOn = o.workJob && existsSync(jobDir(o.home, o.workJob)), session = goesOn ? o.sessionId : undefined;
  const job = write({ ...o, preset: o.slug }, {
    id, kind: "preset_change", workJob: goesOn ? o.workJob! : id, description: o.description, request: o.request, presetName: o.name, presetVersion: o.version,
    ...(session ? { sessionId: session } : {}), sessionCost: session ? o.sessionCost ?? 0 : 0, costBefore: session ? o.sessionCost ?? 0 : 0,
  });
  writeFileSync(join(jobDir(o.home, id), "base.json"), JSON.stringify(o.sources));
  return job;
}

function write(o: Omit<Where, "presetDir"> & { presetDir?: string } & { preset?: string; images?: Image[]; requestId?: string }, some: Pick<JobState, "id" | "kind" | "workJob" | "description" | "sessionCost" | "costBefore"> & Partial<JobState>) {
  const presetVersion: number = some.presetVersion ?? JSON.parse(readFileSync(join(o.presetDir!, "preset.json"), "utf8")).version;
  const dir = jobDir(o.home, some.id), work = jobDir(o.home, some.workJob);
  mkdirSync(dir, { recursive: true });
  // a later change adds its images beside the ones that are already there
  const folder = join(work, "images");
  if (o.images?.length) mkdirSync(folder, { recursive: true });
  let n = existsSync(folder) ? readdirSync(folder).length : 0;
  const images = (o.images ?? []).map((im) => { const name = `images/${++n}.${im.type}`; writeFileSync(join(work, name), im.data); return name; });
  const job: JobState = {
    ...some, status: "queued", created: new Date().toISOString(), images, preset: o.preset ?? basename(o.presetDir!), presetVersion,
    ...(o.requestId ? { requestId: o.requestId } : {}), rounds: [], costUsd: 0, seconds: 0,
  };
  saveJob(o.home, job);
  return job;
}

/** Description in, checked character out: Claude writes, the app builds and checks, until Claude is satisfied. */
export async function runJob(o: JobOptions, overrides: Partial<Tools> = {}): Promise<JobState> {
  return continueJob(createJob(o), o, overrides);
}

/** Starts a waiting job, or goes on with one that was interrupted or paused, from what is on disk. */
export async function continueJob(start: JobState, o: JobContext, overrides: Partial<Tools> = {}): Promise<JobState> {
  const { claude, build, buildPreset, maxBuilds, maxMs } = { ...defaults, ...overrides };
  if (isQuick(start)) return runQuick(start, o, build);
  const { message: _, resume, ...rest } = structuredClone(start), from = resume ?? start.status, job: JobState = { ...rest, status: "running" };
  if (from === "failed") job.maxBuilds = job.rounds.length + maxBuilds;
  const own = jobDir(o.home, job.id), dir = jobDir(o.home, job.workJob), item = isItemKind(job.body), script = join(dir, scriptName(item)), cannot = join(dir, "cannot.txt");
  if (!isPreset(job)) job.bodies = bodiesOf(o.presetDir);
  const forPreset = isPreset(job), changing = job.kind === "change" || job.kind === "preset_change";
  if (forPreset) preparePreset(dir, o.presetDir); else if (item) prepareItem(dir, o.presetDir, job.triangles, job.body); else prepare(dir, o.presetDir, job.triangles ?? job.limit);
  /** Made anew for every build: Claude can write in this folder, and must not change what its work is checked by. */
  const tuned = () => tunePreset(o.presetDir, join(dir, "preset"), job.triangles, job.options?.motion, item ? itemBudget(o.presetDir, job.body) : job.limit);
  rmSync(cannot, { force: true });
  if (changing && from === "queued") {
    if (forPreset) for (const [f, text] of Object.entries(JSON.parse(readFileSync(join(own, "base.json"), "utf8")) as Sources)) writeFileSync(join(dir, f), text);
    else copyFileSync(join(own, "base.py"), script);
  }

  const began = Date.now(), before = job.seconds;
  const save = () => { job.seconds = before + Math.round((Date.now() - began) / 1000); saveJob(o.home, job); o.onSave?.(job); };
  let phase: Phase | undefined;
  const step = (now: Phase) => { save(); if (now !== phase) o.onStep?.(phase = now); };
  const text = (file: string) => existsSync(file) ? readFileSync(file, "utf8") : undefined;
  /** Everything Claude has written so far, as one text to compare. */
  const read = () => {
    if (!forPreset) return text(script);
    const have = PRESET_SOURCES.filter((f) => existsSync(join(dir, f)));
    return have.length ? JSON.stringify(Object.fromEntries(have.map((f) => [f, text(join(dir, f))]))) : undefined;
  };
  const roundDir = (n: number) => join(dir, "rounds", String(n));
  const last = () => job.rounds.at(-1);

  const timeUp = AbortSignal.timeout(maxMs);
  const signal = o.signal ? AbortSignal.any([o.signal, timeUp]) : timeUp;
  // what was built last; anything newer in the folder still has to be built
  let source = last() ? text(join(roundDir(last()!.n), forPreset ? "source.json" : "character.py")) : changing ? text(join(own, forPreset ? "base.json" : "base.py")) : undefined;
  let prompt = from === "needs_body" && job.sessionId ? insistPrompt(job) : nextPrompt(job), reminded = false;
  let written = read() !== source;
  const live = !forPreset && o.onLive ? new Live({ dir: own, script, presetDir: o.presetDir, item, colors: job.colors, onLive: o.onLive }) : undefined;
  try {
    while (job.rounds.length < (job.maxBuilds ?? maxBuilds)) {
      if (!written) {
        step(job.rounds.length ? "checking" : phase ?? "reading");
        let answer;
        const files = (forPreset ? PRESET_SOURCES.map((f) => join(dir, f)) : [script]).filter((f) => existsSync(f)).map((f) => [f, readFileSync(f)] as const);
        const onRestart = () => { for (const [f, was] of files) writeFileSync(f, was); step(job.rounds.length ? "checking" : "reading"); };
        try {
          answer = await claude({ cwd: dir, prompt, sessionId: job.sessionId, signal, ...(job.pace === "quick" ? { effort: "low" as const } : {}), onRestart, onWork: (w) => step(nextPhase(phase!, w, job.rounds.length > 0)), ...(live ? { onDraft: live.draft } : {}) });
        } catch (e) {
          if (!(e instanceof ClaudeError && e.problem === "no_session" && job.sessionId)) throw e;
          delete job.sessionId;
          job.costBefore = -job.costUsd;
          prompt = freshPrompt(job);
          continue;
        }
        job.sessionId = answer.sessionId;
        job.sessionCost = answer.costUsd;
        job.costUsd = Math.max(0, answer.costUsd - job.costBefore);
        if (answer.text.trim()) job.note = answer.text.trim().slice(0, 1000);
      }
      written = false;

      const next = read(), latest = last();
      if (next === source) {
        const reason = text(cannot)?.trim();
        if (reason && !latest) { job.status = "needs_body"; job.message = reason.slice(0, 300); save(); return job; }
        if (reminded || (latest && passed(latest))) break;
        reminded = true;
        prompt = unchangedPrompt(next !== undefined, !latest && job.request !== undefined, forPreset, job.body);
        continue;
      }
      source = next;
      reminded = false;
      if (source === undefined) continue;

      live?.pause();
      const n = nextRound(dir), started = Date.now();
      step("building");
      if (forPreset) { mkdirSync(roundDir(n), { recursive: true }); writeFileSync(join(roundDir(n), "source.json"), source); }
      const result = forPreset
        ? await buildPreset({ jobDir: dir, outDir: roundDir(n), name: job.presetName!, version: job.presetVersion, ...(job.presetOptions ? { fixed: job.presetOptions } : {}), signal })
        : await build({ jobDir: dir, outDir: roundDir(n), presetDir: tuned(), ...(item ? { item } : {}), ...(job.colors ? { colors: job.colors } : {}), signal });
      if (result.ok) live?.clear();
      const problems = result.ok ? [...result.report.checks.filter((c) => !c.ok && !c.warn_only), ...wishProblems(job.options, result.report, job.body)] : [];
      const notes = result.ok ? result.report.checks.filter((c) => !c.ok && c.warn_only && NOTED.has(c.id)).map((c) => c.detail) : [];
      const round: Round = {
        n, seconds: Math.round((Date.now() - started) / 1000), failed: problems.map(({ id, detail }) => ({ id, detail })),
        ...(notes.length ? { notes } : {}), ...(result.ok ? {} : { error: result.error }),
      };
      job.rounds.push(round);
      job.bestRound = best(job.rounds);
      save();
      prompt = nextPrompt(job);
    }
    settle(job);
  } catch (e) {
    if (o.signal?.aborted) job.status = "interrupted";
    else if (timeUp.aborted) settle(job, `The time limit of ${Math.round(maxMs / 60_000)} minutes was reached.`);
    else if (e instanceof ClaudeError && e.problem === "usage_limit") { job.status = "paused"; job.message = e.message; }
    else if (e instanceof ClaudeError && e.problem === "failed") settle(job, e.message);
    else { job.status = "failed"; job.message = (e as Error).message; }
  } finally { await live?.end(); }
  save();
  return job;
}

function nextPrompt(job: JobState) {
  const last = job.rounds.at(-1);
  if (!job.sessionId) return freshPrompt(job);
  if (last) return afterBuild(job, last);
  return job.kind === "change" ? changePrompt(job) : job.kind === "preset_change" ? presetChangePrompt(job) : freshPrompt(job);
}

/** The first message of a conversation. With a script already there, Claude goes on from it. */
function freshPrompt(job: JobState) {
  const last = job.rounds.at(-1);
  const state = last && afterBuild(job, last);
  if (isPreset(job)) return job.kind === "preset" && !last ? presetPrompt(job) : presetPickUpPrompt(job, state);
  return job.kind === "create" && !last ? firstPrompt(job) : pickUpPrompt(job, state);
}

function afterBuild(job: JobState, r: Round) {
  if (r.error) return errorPrompt(r.error, isPreset(job), job.body);
  return isPreset(job) ? presetReviewPrompt(r.n, r.failed) : reviewPrompt(r.n, r.failed, r.notes, job.body, job.pace === "quick");
}

export const isPreset = (job: Pick<JobState, "kind">) => job.kind === "preset" || job.kind === "preset_change";

function nextRound(dir: string) {
  const folder = join(dir, "rounds");
  return 1 + (existsSync(folder) ? Math.max(0, ...readdirSync(folder).map(Number).filter(Number.isInteger)) : 0);
}

export const passed = (r: Round) => !r.error && !r.failed.length;

function best(rounds: Round[]) {
  let found: Round | undefined;
  for (const r of rounds) if (!r.error && (!found || r.failed.length <= found.failed.length)) found = r;
  return found?.n;
}

function settle(job: JobState, message?: string) {
  const round = job.rounds.find((r) => r.n === job.bestRound);
  job.status = !round ? "failed" : passed(round) ? "done" : "done_with_problems";
  if (message) job.message = message;
  else if (!round) job.message = job.rounds.length || job.request === undefined ? `No version of the ${isPreset(job) ? "style" : thingOf(job.body)} could be built.` : `Nothing was changed. ${job.note ?? ""}`.trim();
}

export function describe(r: Round) {
  if (r.error) return `Round ${r.n} did not build: ${r.error.type}: ${r.error.message}`;
  return `Round ${r.n}: ${r.failed.length ? r.failed.map((c) => c.detail).join("; ") : "every check passed"}`;
}

/** The bodies a preset version can build. Versions from before animals do not say. */
export const bodiesOf = (presetDir: string): string[] => JSON.parse(readFileSync(join(presetDir, "preset.json"), "utf8")).bodies ?? ["humanoid"];

/** Warnings that Claude hears about. */
const NOTED = new Set(["triangles_used", "in_hand"]);

/** Choices the build itself cannot check. An animal holds nothing, whatever was chosen. */
export function wishProblems(o: Options | undefined, r: Report, body?: string): { id: string; detail: string }[] {
  if (isItemKind(body)) return [
    ...(r.meta.body !== body ? [{ id: "kind", detail: `the user wants "kind": "${body}", but it is "${r.meta.body}"` }] : []),
    ...(o?.weapon && r.meta.weapon_type !== o.weapon ? [{ id: "weapon", detail: `the user chose weapon_type "${o.weapon}", but it is "${r.meta.weapon_type}"` }] : []),
    ...(o?.held !== undefined && r.meta.held !== o.held ? [{ id: "held", detail: `the user chose "held": ${o.held ? "True" : "False"}` }] : []),
    ...(isWorldKind(body) ? worldProblems(o, r) : []),
  ];
  if (!o || r.meta?.body === "quadruped") return [];
  const has = r.meta?.gear?.includes("shield") ?? false;
  return [
    ...(o.weapon && r.meta.weapon_type !== o.weapon ? [{ id: "weapon", detail: `the user chose weapon_type "${o.weapon}", but it is "${r.meta.weapon_type}"` }] : []),
    ...(o.shield !== undefined && has !== o.shield ? [{ id: "shield", detail: o.shield ? "the user chose a shield, but there is none" : "the user chose no shield, but there is one" }] : []),
  ];
}

/** The preset with the owner's numbers in it, so that also a preset with older build code follows them. */
export function tunePreset(presetDir: string, to: string, triangles?: number, motion?: Partial<Motion>, limit?: number) {
  rmSync(to, { recursive: true, force: true });
  if (!triangles && !motion && !limit) return presetDir;
  cpSync(presetDir, to, { recursive: true, filter: (f) => !["samples", "images", "__pycache__"].includes(basename(f)) });
  const file = join(to, "preset.json"), p = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...p, ...(limit ? { triangle_budget: limit } : {}), ...(triangles ? { triangle_budget: triangles, triangle_target: triangles } : {}), motion: { ...p.motion, ...motion } }, null, 2));
  return to;
}

/** The job folder, with copies of what Claude reads. The build never uses these copies. */
function prepare(dir: string, presetDir: string, triangles?: number) {
  const reference = join(dir, "reference");
  mkdirSync(join(reference, "agine"), { recursive: true });
  const animals = bodiesOf(presetDir).includes("quadruped") ? ["QUADRUPED.md", "animal.py"] : [];
  for (const f of ["GUIDE.md", "example.py", "parts.py", ...animals]) cpSync(join(presetDir, f), join(reference, f));
  if (triangles) for (const f of ["GUIDE.md", "QUADRUPED.md"].map((f) => join(reference, f)).filter(existsSync))
    writeFileSync(f, readFileSync(f, "utf8").replace(/At most [\d,]+ triangles/, `At most ${triangles.toLocaleString("en-US")} triangles`));
  for (const f of ["mesh.py", "palette.py", "rig.py"]) cpSync(join(KIT, "agine", f), join(reference, "agine", f));
}

function itemBudget(presetDir: string, body?: string) {
  const p = JSON.parse(readFileSync(join(presetDir, "preset.json"), "utf8"));
  return usualTriangles(body ?? "item", { budget: p.triangle_budget, itemBudget: p.item_triangle_budget });
}

/** The same for everything made from item.py. Its guide is always the app's newest, with the preset's style and colors in it. */
function prepareItem(dir: string, presetDir: string, triangles?: number, body?: string) {
  const reference = join(dir, "reference"), p = JSON.parse(readFileSync(join(presetDir, "preset.json"), "utf8"));
  mkdirSync(join(reference, "agine"), { recursive: true });
  const { base, example, more } = guideOf(body);
  const guide = joinGuide(p.name, { ...p, triangle_budget: triangles ?? itemBudget(presetDir, body) }, readFileSync(join(presetDir, "STYLE.md"), "utf8"), base, more);
  writeFileSync(join(reference, "ITEM.md"), guide);
  cpSync(join(ROOT, "presets/base", example), join(reference, "item.py"));
  for (const f of ["mesh.py", "palette.py"]) cpSync(join(KIT, "agine", f), join(reference, "agine", f));
}

/** For a preset, Claude reads the built-in one: a complete example of the files to write. */
function preparePreset(dir: string, presetDir: string) {
  const reference = join(dir, "reference");
  mkdirSync(join(reference, "agine"), { recursive: true });
  cpSync(join(presetDir, "GUIDE.md"), join(reference, "GUIDE.md"));
  for (const [f, text] of Object.entries(presetSources(presetDir))) writeFileSync(join(reference, f), text);
  for (const f of ["mesh.py", "palette.py", "rig.py"]) cpSync(join(KIT, "agine", f), join(reference, "agine", f));
}

function jobId(description: string) {
  const time = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const words = description.slice(0, 200).toLowerCase().replaceAll("ı", "i").normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().split(/[\s-]+/);
  const slug = words.join("-").slice(0, 40).replace(/^-+|-+$/g, "");
  return [time, slug, randomBytes(2).toString("hex")].filter(Boolean).join("-");
}
