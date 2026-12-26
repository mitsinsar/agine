import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { bodiesOf, continueJob, createChange, createJob, createPresetChange, createPresetJob, isPreset, jobDir, passed, saveJob, type Image, type JobState, type Tools } from "./job.ts";
import type { Library } from "./library.ts";
import { presetSources } from "./preset-build.ts";
import { isItemKind, type Options, type PresetOptions } from "./options.ts";
import { slugOf, type Presets } from "./presets.ts";

const ENDED = new Set(["done", "done_with_problems"]);

function checkBody(body: string | undefined, allowed: string[]) { if (body !== undefined && !isItemKind(body) && !allowed.includes(body)) throw new Error("This preset cannot make that body."); }

/** Runs jobs one at a time. The files on disk are the record, so the app can stop at any moment. */
export class Queue {
  private home: string;
  private library: Library;
  private presets: Presets;
  private tools: Partial<Tools>;
  private jobs = new Map<string, JobState>();
  private steps = new Map<string, { text: string; since: number }>();
  private listeners = new Set<() => void>();
  private current?: { id: string; stop: AbortController; done: Promise<void> };
  private open = false;

  constructor(home: string, library: Library, presets: Presets, tools: Partial<Tools> = {}) {
    this.home = home; this.library = library; this.presets = presets; this.tools = tools;
  }

  start() {
    const root = join(this.home, "jobs");
    for (const id of existsSync(root) ? readdirSync(root).sort() : []) {
      let job: JobState;
      try { job = JSON.parse(readFileSync(join(root, id, "job.json"), "utf8")); } catch { continue; }
      if (!job.kind || job.id !== id || job.filed) continue;                 // made by the command line, or already dealt with
      if (job.status === "running") saveJob(this.home, job = { ...job, status: "interrupted" });
      this.jobs.set(id, job);
      if (ENDED.has(job.status)) this.file(job);
    }
    this.open = true;
    this.next();
  }

  /** Stops the running job in a way that can be continued. */
  async stop() {
    this.open = false;
    this.current?.stop.abort();
    await this.current?.done;
  }

  on(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed() { for (const l of this.listeners) l(); }

  /** Everything that is not finished, oldest first, with what is happening right now. */
  list() { return [...this.jobs.values()].sort((a, b) => a.created.localeCompare(b.created)).map((j) => ({ ...j, step: this.steps.get(j.id)?.text, stepSince: this.steps.get(j.id)?.since })); }
  get(id: string) { return this.jobs.get(id); }
  /** Why nothing is running although jobs are waiting. */
  get held() { return [...this.jobs.values()].find((j) => j.status === "paused")?.message; }

  create(o: { preset: string; description: string; images?: Image[]; body?: string; triangles?: number; options?: Options; requestId?: string }) {
    const p = this.presets.latest(o.preset), presetDir = this.presets.dir(p.slug, p.version);
    checkBody(o.body, bodiesOf(presetDir));
    return this.repeated(o.requestId) ?? this.add(createJob({ ...o, home: this.home, presetDir }));
  }

  change(o: { model: string; version: number; request: string; images?: Image[]; triangles?: number; requestId?: string }) {
    const again = this.repeated(o.requestId);
    if (again) return again;
    const m = this.library.get(o.model), v = m.versions.find((v) => v.n === o.version);
    if (!v) throw new Error(`There is no version ${o.version}.`);
    if ([...this.jobs.values()].some((j) => j.modelId === m.id)) throw new Error("A change to this model is already in progress. Finish or cancel it first.");
    const script = readFileSync(join(this.library.versionDir(m.id, o.version), "character.py"), "utf8");
    const request = o.request.trim() || !o.triangles ? o.request : `Use about ${o.triangles.toLocaleString("en-US")} triangles.`;
    return this.add(createChange({ ...o, request, triangles: o.triangles ?? v.target, options: v.options, ...(isItemKind(v.body) ? { body: v.body } : {}), home: this.home, presetDir: this.presets.dir(m.preset, m.presetVersion), preset: m.preset, script, model: m }));
  }

  createPreset(o: { name: string; description: string; images?: Image[]; options?: PresetOptions; requestId?: string }) {
    const again = this.repeated(o.requestId);
    if (again) return again;
    const slug = slugOf(o.name);
    if (this.presets.has(slug) || this.presetJob(slug)) throw new Error(`There is already a preset called "${o.name.trim()}".`);
    return this.add(createPresetJob({ ...o, home: this.home, slug, name: o.name.trim().slice(0, 60), version: 1 }));
  }

  changePreset(o: { slug: string; request: string; from?: "draft" | "approved"; images?: Image[]; requestId?: string }) {
    const again = this.repeated(o.requestId);
    if (again) return again;
    if (this.presetJob(o.slug)) throw new Error("A change to this preset is already in progress. Finish or cancel it first.");
    const { dir, name, about, next } = this.presets.current(o.slug, o.from);
    return this.add(createPresetChange({ ...o, home: this.home, name, version: next, description: about.description, sources: presetSources(dir), workJob: about.workJob, sessionId: about.sessionId, sessionCost: about.sessionCost }));
  }

  approvePreset(slug: string) { this.noPresetJob(slug); this.presets.approve(slug); this.changed(); }
  async discardPreset(slug: string) { this.noPresetJob(slug); await this.presets.discard(slug); this.changed(); }
  private presetJob(slug: string) { return [...this.jobs.values()].find((j) => isPreset(j) && j.preset === slug); }
  private noPresetJob(slug: string) { if (this.presetJob(slug)) throw new Error("A change to this preset is in progress. Finish or cancel it first."); }

  continue(id: string, more: { body?: string } = {}) {
    const job = this.jobs.get(id);
    if (!job || !["paused", "interrupted", "failed", "needs_body"].includes(job.status)) throw new Error("This job cannot be continued.");
    checkBody(more.body, job.bodies ?? ["humanoid"]);
    this.put({ ...job, ...more, status: "queued", resume: job.status });
    this.next();
  }

  /** Ends a job for good, whatever state it is in. */
  async cancel(id: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    if (this.current?.id === id) { this.current.stop.abort(); await this.current.done; }
    if (this.jobs.has(id)) this.close({ ...this.jobs.get(id)!, status: "canceled" });
    this.next();
  }

  /** Ends a job that cannot go on, with the best build it has. */
  keep(id: string) {
    const job = this.jobs.get(id), round = job?.rounds.find((r) => r.n === job.bestRound);
    if (!job || !["paused", "interrupted", "failed"].includes(job.status)) throw new Error("This job is still going on.");
    if (!round) throw new Error("There is no build to keep yet.");
    const { message: _, ...rest } = job;
    this.file({ ...rest, status: passed(round) ? "done" : "done_with_problems" });
    this.next();
  }

  /** Moves a draft to the Trash. The last version takes the model with it, so nothing may still be working on it. */
  async discardVersion(id: string, n: number) {
    if (this.library.get(id).versions.length === 1 && [...this.jobs.values()].some((j) => j.modelId === id)) throw new Error("A change to this model is in progress. Finish or cancel it first.");
    return this.library.discard(id, n);
  }

  async removeModel(id: string) {
    for (const j of [...this.jobs.values()]) if (j.modelId === id) { await this.cancel(j.id); rmSync(jobDir(this.home, j.id), { recursive: true, force: true }); }
    await this.library.remove(id);
    this.changed();
  }

  private repeated(requestId?: string) { return requestId ? [...this.jobs.values()].find((j) => j.requestId === requestId) : undefined; }
  private add(job: JobState) { this.jobs.set(job.id, job); this.changed(); this.next(); return job; }
  private put(job: JobState) { saveJob(this.home, job); this.jobs.set(job.id, job); this.changed(); }
  private close(job: JobState) { saveJob(this.home, { ...job, filed: true }); this.jobs.delete(job.id); this.steps.delete(job.id); this.changed(); }

  private file(job: JobState) {
    try { if (isPreset(job)) this.presets.addDraft(job); else this.library.addVersion(job); this.close(job); }
    catch (e) {
      const kept: JobState = { ...job, status: "failed", message: `The result could not be kept: ${(e as Error).message}` };
      this.jobs.set(job.id, kept);
      try { saveJob(this.home, kept); } catch { /* the disk may be full; the message still reaches the page */ }
      this.changed();
    }
  }

  private next() {
    if (!this.open || this.current || this.held) return;
    const waiting = this.list().filter((j) => j.status === "queued"), job = waiting.find((j) => j.resume) ?? waiting[0];
    if (!job) return;
    const { step: _, ...state } = job, stop = new AbortController();
    this.jobs.set(job.id, { ...state, status: "running" });
    this.current = { id: job.id, stop, done: this.run(state, stop.signal) };
    this.changed();
  }

  private async run(state: JobState, signal: AbortSignal) {
    let end: JobState;
    try {
      end = await continueJob(state, {
        home: this.home, presetDir: isPreset(state) ? this.presets.dir("xyz", 1) : this.presets.dir(state.preset, state.presetVersion), signal,
        onStep: (s) => { this.steps.set(state.id, { text: s, since: Date.now() }); this.changed(); },
        onSave: (j) => { this.jobs.set(j.id, structuredClone(j)); },
      }, this.tools);
    } catch (e) {
      end = { ...this.jobs.get(state.id)!, status: "failed", message: (e as Error).message };
      try { saveJob(this.home, end); } catch { /* the disk may be full; the message still reaches the page */ }
    }
    this.steps.delete(state.id);
    this.jobs.set(state.id, end);
    this.current = undefined;
    if (ENDED.has(end.status)) this.file(end); else this.changed();
    this.next();
  }
}
