import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { bodiesOf, continueJob, createChange, createJob, createPresetChange, createColorsJob, createGearJob, createPresetJob, isPreset, isQuick, jobDir, passed, saveJob, type GearTriangles, type Image, type JobState, type Tools } from "./job.ts";
import { describeColors, readColors, sameColors, type Colors } from "./colors.ts";
import { withGear, type Gear } from "./gear.ts";
import type { Library, Model } from "./library.ts";
import type { LiveView } from "./live.ts";
import { presetSources } from "./preset-build.ts";
import { isItemKind, isWorldKind, type Options, type PresetOptions, type Pace } from "./options.ts";
import type { Phase } from "./phases.ts";
import { slugOf, type Presets } from "./presets.ts";

type Lane = "claude" | "quick";
const laneOf = (j: JobState): Lane => isQuick(j) ? "quick" : "claude";
const ENDED = new Set(["done", "done_with_problems"]);

function checkBody(body: string | undefined, allowed: string[]) { if (body !== undefined && !isItemKind(body) && !allowed.includes(body)) throw new Error("This preset cannot make that body."); }

/** Runs jobs one at a time, except that new gear and colors, which need no Claude, do not wait for the others. The files on disk are the record, so the app can stop at any moment. */
export class Queue {
  private home: string;
  private library: Library;
  private presets: Presets;
  private tools: Partial<Tools>;
  private jobs = new Map<string, JobState>();
  private steps = new Map<string, { step?: Phase; /** When this phase began. */ stepSince?: number; /** When the job began, moved so that the time it waited in between does not count. */ began: number }>();
  private lives = new Map<string, LiveView>();
  private listeners = new Set<() => void>();
  private running: Partial<Record<Lane, { id: string; stop: AbortController; done: Promise<void> }>> = {};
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
      if (job.status === "running") saveJob(this.home, job = { ...job, status: isQuick(job) ? "queued" : "interrupted" });
      this.jobs.set(id, job);
      if (ENDED.has(job.status)) this.file(job);
    }
    this.open = true;
    this.next();
  }

  /** Stops the running job in a way that can be continued. */
  async stop() {
    this.open = false;
    const all = Object.values(this.running);
    for (const r of all) r.stop.abort();
    await Promise.all(all.map((r) => r.done));
  }

  on(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed() { for (const l of this.listeners) l(); }

  /** Everything that is not finished, oldest first, with what is happening right now. */
  list() { return [...this.jobs.values()].sort((a, b) => a.created.localeCompare(b.created)).map((j) => ({ ...j, ...this.steps.get(j.id), live: this.lives.get(j.id)?.n })); }
  get(id: string) { return this.jobs.get(id); }
  /** The newest look at what a running job is still writing, as a GLB. */
  live(id: string) { return this.lives.get(id)?.glb; }
  /** Why nothing is running although jobs are waiting. */
  get held() { return [...this.jobs.values()].find((j) => j.status === "paused")?.message; }

  create(o: { preset: string; description: string; images?: Image[]; body?: string; triangles?: number; options?: Options; pace?: Pace; requestId?: string }) {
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
    // the new request may take the weapon away or paint it for winter, so what was chosen at the start no longer counts
    const { weapon: _, shield: _s, held: _h, floors: _f, condition: _c, season: _y, wheels: _w, moves: _m, ...options } = v.options ?? {};
    return this.add(createChange({ ...o, request, triangles: o.triangles ?? v.target, limit: v.limit, gear: v.gear, colors: v.colors, ...(Object.keys(options).length ? { options } : {}), ...(isItemKind(v.body) ? { body: v.body } : {}), home: this.home, presetDir: this.presets.dir(m.preset, m.presetVersion), preset: m.preset, script, model: m }));
  }

  /** Puts weapons, shields and items from the library into a character's hands, as a new version. */
  gear(o: { model: string; version: number; weapon?: string; shield?: string; requestId?: string }) {
    const again = this.repeated(o.requestId);
    if (again) return again;
    const m = this.library.get(o.model), v = m.versions.find((v) => v.n === o.version);
    if (!v) throw new Error(`There is no version ${o.version}.`);
    if (v.body !== "humanoid") throw new Error("Only human-shaped characters can hold things.");
    if (!o.weapon && !o.shield) throw new Error("Choose something for the character to hold first.");
    if ([...this.jobs.values()].some((j) => j.modelId === m.id)) throw new Error("A change to this model is already in progress. Finish or cancel it first.");
    const weapon = this.take(m, "weapon", o.weapon), shield = this.take(m, "shield", o.shield), presetDir = this.presets.dir(m.preset, m.presetVersion);
    const usual: number = v.limit ?? v.target ?? JSON.parse(readFileSync(join(presetDir, "preset.json"), "utf8")).triangle_budget;
    const gear: GearTriangles = { ...v.gear };
    let limit = Math.max(usual, v.triangles);
    for (const [slot, g] of [["weapon", weapon], ["shield", shield]] as const) if (g !== undefined) { limit += (g?.triangles ?? 0) - (gear[slot] ?? 0); gear[slot] = g?.triangles ?? 0; }
    const what = [weapon ? `${weapon.name} in the hand` : weapon === null && "nothing in the hand", shield ? `${shield.name} on the arm` : shield === null && "no shield"].filter(Boolean).join(", ");
    const colors: Colors = { ...v.colors };                                            // what is in the hand brings its own
    for (const [slot, g] of [["weapon", weapon], ["shield", shield]] as const) if (g !== undefined) { delete colors[slot]; if (g?.colors) colors[slot] = g.colors; }
    const { weapon: _, shield: __, ...options } = v.options ?? {};                   // no longer what was chosen when it was made
    return this.add(createGearJob({
      home: this.home, presetDir, preset: m.preset, model: m, version: v.n, request: what[0]!.toUpperCase() + what.slice(1), limit, gear, ...(Object.keys(colors).length ? { colors } : {}),
      script: withGear(this.library.script(m.id, v.n), { weapon, shield }), ...(Object.keys(options).length ? { options } : {}), ...(o.requestId ? { requestId: o.requestId } : {}),
    }));
  }

  /** The preset's colors, and those each part of a version shows. */
  colorsOf(model: string, version: number) {
    const palette = this.paletteOf(this.library.get(model));
    return { palette, parts: this.library.colorsUsed(model, version, palette) };
  }
  private paletteOf(m: Model): Record<string, string> { return JSON.parse(readFileSync(join(this.presets.dir(m.preset, m.presetVersion), "preset.json"), "utf8")).palette; }

  /** Paints a finished model in other colors, as a new version. What is left out gets the preset's color. */
  recolor(o: { model: string; version: number; colors: unknown; requestId?: string }) {
    const again = this.repeated(o.requestId);
    if (again) return again;
    const m = this.library.get(o.model), v = m.versions.find((v) => v.n === o.version);
    if (!v) throw new Error(`There is no version ${o.version}.`);
    const colors = readColors(o.colors, this.paletteOf(m));
    if (sameColors(colors, v.colors)) throw new Error("Change a color first.");
    if ([...this.jobs.values()].some((j) => j.modelId === m.id)) throw new Error("A change to this model is already in progress. Finish or cancel it first.");
    return this.add(createColorsJob({
      home: this.home, presetDir: this.presets.dir(m.preset, m.presetVersion), preset: m.preset, model: m, version: v.n, versionDir: this.library.versionDir(m.id, v.n), body: v.body, colors, request: describeColors(v.colors, colors),
      ...(v.target ? { triangles: v.target } : {}), ...(v.limit ? { limit: v.limit } : {}), ...(v.gear ? { gear: v.gear } : {}), ...(v.options ? { options: v.options } : {}), ...(o.requestId ? { requestId: o.requestId } : {}),
    }));
  }

  private take(who: Model, slot: "weapon" | "shield", id?: string): (Gear & { triangles: number; colors?: Record<string, string> }) | null | undefined {
    if (!id) return;
    if (id === "none") return null;
    const m = this.library.get(id), v = m.versions.find((v) => v.n === m.current)!;
    if (!isItemKind(v.body) || isWorldKind(v.body) || (v.body === "item" && !v.held)) throw new Error(`${m.name} cannot be held.`);
    if (slot === "shield" && v.body !== "shield") throw new Error(`${m.name} is not a shield.`);
    if (slot === "weapon" && v.body === "shield") throw new Error(`${m.name} is a shield, so it goes on the other arm.`);
    if (m.preset !== who.preset) throw new Error(`${m.name} belongs to another preset.`);
    return { name: m.name, script: this.library.script(id, v.n), triangles: v.triangles, ...(v.weapon ? { type: v.weapon } : {}), ...(v.colors?.item ? { colors: v.colors.item } : {}) };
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
    const running = Object.values(this.running).find((r) => r.id === id);
    if (running) { running.stop.abort(); await running.done; }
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
  private close(job: JobState) { if (isQuick(job)) rmSync(jobDir(this.home, job.id), { recursive: true, force: true }); else saveJob(this.home, { ...job, filed: true }); this.jobs.delete(job.id); this.steps.delete(job.id); this.changed(); }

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
    for (const lane of ["claude", "quick"] as const) this.nextIn(lane);
  }

  private nextIn(lane: Lane) {
    if (!this.open || this.running[lane] || (lane === "claude" && this.held)) return;
    const waiting = this.list().filter((j) => j.status === "queued" && laneOf(j) === lane), job = waiting.find((j) => j.resume) ?? waiting[0];
    if (!job) return;
    const state = this.jobs.get(job.id)!, stop = new AbortController();
    this.jobs.set(job.id, { ...state, status: "running" });
    this.running[lane] = { id: job.id, stop, done: this.run(state, stop.signal) };
    this.changed();
  }

  private async run(state: JobState, signal: AbortSignal) {
    let end: JobState;
    const began = Date.now() - state.seconds * 1000;
    this.steps.set(state.id, { began });
    try {
      end = await continueJob(state, {
        home: this.home, presetDir: isPreset(state) ? this.presets.dir("xyz", 1) : this.presets.dir(state.preset, state.presetVersion), signal,
        onStep: (s) => { this.steps.set(state.id, { step: s, stepSince: Date.now(), began }); this.changed(); },
        onSave: (j) => { this.jobs.set(j.id, structuredClone(j)); },
        onLive: (v) => { if (v) this.lives.set(state.id, v); else this.lives.delete(state.id); this.changed(); },
      }, this.tools);
    } catch (e) {
      end = { ...this.jobs.get(state.id)!, status: "failed", message: (e as Error).message };
      try { saveJob(this.home, end); } catch { /* the disk may be full; the message still reaches the page */ }
    }
    this.steps.delete(state.id);
    this.jobs.set(state.id, end);
    delete this.running[laneOf(state)];
    if (ENDED.has(end.status)) this.file(end); else this.changed();
    this.next();
  }
}
