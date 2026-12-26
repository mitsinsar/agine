import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Report } from "./blender.ts";
import { usedColors, type Colors, type Used } from "./colors.ts";
import { jobDir, type GearTriangles, type JobState } from "./job.ts";
import type { Options } from "./options.ts";

export type Version = {
  n: number; status: "draft" | "saved"; created: string; jobId: string; request?: string; note?: string; weapon: string; body: string; weaponNote?: string; /** For an item: whether a character can hold it. */ held?: boolean;
  problems: string[]; triangles: number; /** What the owner chose. */ target?: number; options?: Options; /** The most it could have, when its gear needs more than usual. */ limit?: number; gear?: GearTriangles; /** What the owner painted over the preset's colors. */ colors?: Colors; height: number; speeds?: { walk: number; run: number }; /** Of what stands in the world. */ size?: [number, number, number]; moving?: { name: string; move: string }[]; drive?: number; rounds: number; seconds: number; costUsd: number;
};
export type Model = {
  id: string; name: string; description: string; tags: string[]; preset: string; presetVersion: number;
  /** Those of the current version. */
  body: string; weapon: string;
  created: string; changed: string; current: number; nextVersion: number; versions: Version[];
  workJob: string; sessionId?: string; sessionCost: number;
};
export type Trash = (path: string) => Promise<void>;

const FILES = ["character.py", "character.blend", "character.glb", "thumb.png", "still.png", "motion.png", "report.json"];
export const moveToTrash: Trash = async (path) => { await promisify(execFile)("/usr/bin/trash", [path]); };

/** The finished characters. Plain folders are the only record, so a copy of them is a complete backup. */
export class Library {
  private home: string;
  private trash: Trash;
  constructor(home: string, trash: Trash = moveToTrash) { this.home = home; this.trash = trash; }

  list(): Model[] {
    const root = join(this.home, "models");
    if (!existsSync(root)) return [];
    const models: Model[] = [];
    for (const id of readdirSync(root)) try { models.push(this.get(id)); } catch { /* one damaged folder must not hide the rest */ }
    return models.sort((a, b) => b.changed.localeCompare(a.changed));
  }

  get(id: string): Model {
    const file = join(this.dir(id), "model.json");
    if (!existsSync(file)) throw new Error("There is no model with this id.");
    const m: Model = JSON.parse(readFileSync(file, "utf8"));
    return { ...m, versions: m.versions.map((v) => ({ ...v, weapon: v.weapon ?? m.weapon, body: v.body ?? m.body })) };
  }

  versionDir(id: string, n: number) { return join(this.dir(id), "versions", String(Math.trunc(n))); }

  /** Puts a finished job into the library as a draft. Calling it again for the same job changes nothing. */
  addVersion(job: JobState): Model | undefined {
    if (!job.bestRound) return;
    const id = job.modelId ?? job.id, now = new Date().toISOString();
    let old: Model | undefined;
    try { old = this.get(id); } catch { if (job.kind !== "create") return; }
    if (old?.versions.some((v) => v.jobId === job.id)) return old;

    const from = join(jobDir(this.home, job.workJob), "rounds", String(job.bestRound));
    const report: Report = JSON.parse(readFileSync(join(from, "report.json"), "utf8")), n = old?.nextVersion ?? 1, to = this.versionDir(id, n);
    rmSync(`${to}.part`, { recursive: true, force: true });
    rmSync(to, { recursive: true, force: true });
    mkdirSync(`${to}.part`, { recursive: true });
    for (const f of FILES) copyFileSync(join(from, f), join(`${to}.part`, f));
    renameSync(`${to}.part`, to);

    const painted = job.kind === "colors";                 // the owner has seen it already
    const version: Version = {
      n, status: painted ? "saved" : "draft", created: now, jobId: job.id, weapon: report.meta.weapon_type, body: report.meta.body ?? "humanoid", ...(job.request ? { request: job.request } : {}), ...(job.note ? { note: job.note } : {}),
      ...(report.meta.weapon_note ? { weaponNote: report.meta.weapon_note } : {}),
      problems: [...new Set([...report.checks.filter((c) => !c.ok && !c.warn_only), ...job.rounds.find((r) => r.n === job.bestRound)?.failed ?? []].map((c) => c.detail))], ...(job.triangles ? { target: job.triangles } : {}), ...(job.options ? { options: job.options } : {}), ...(job.limit ? { limit: job.limit } : {}), ...(job.gear ? { gear: job.gear } : {}), ...(job.colors && Object.keys(job.colors).length ? { colors: job.colors } : {}), triangles: report.triangles, height: report.height, ...(report.speeds ? { speeds: report.speeds } : {}), ...(report.meta.held !== undefined ? { held: report.meta.held } : {}),
      ...(report.size ? { size: report.size } : {}), ...(report.meta.moving ? { moving: report.meta.moving.map(({ name, move }) => ({ name, move })) } : {}), ...(report.drive ? { drive: report.drive } : {}),
      rounds: job.rounds.length, seconds: job.seconds, costUsd: job.costUsd,
    };
    const model: Model = old ?? {
      id, name: report.meta.name, description: job.description, tags: tidy(report.meta.tags), preset: job.preset, presetVersion: job.presetVersion,
      body: version.body, weapon: version.weapon, created: now, changed: now, current: n, nextVersion: 1, versions: [], workJob: job.workJob, sessionCost: 0,
    };
    // an unsaved draft gives way to the next one; a saved version stays until the owner saves another
    const shown = model.versions.find((v) => v.n === model.current);
    return this.write({
      ...model, versions: [...model.versions, version], nextVersion: n + 1, current: shown?.status === "saved" && !painted ? model.current : n,
      ...(job.sessionId ? { sessionId: job.sessionId } : {}), sessionCost: job.sessionCost,
    });
  }

  script(id: string, n: number) { this.version(this.get(id), n); return readFileSync(join(this.versionDir(id, n), "character.py"), "utf8"); }

  colorsUsed(id: string, n: number, palette: Record<string, string>): Used[] { this.version(this.get(id), n); return usedColors(readFileSync(join(this.versionDir(id, n), "character.glb")), palette); }

  save(id: string, n: number) {
    const m = this.get(id);
    this.version(m, n).status = "saved";
    return this.write({ ...m, current: n });
  }

  /** Makes an earlier version the current one again. */
  restore(id: string, n: number) {
    const m = this.get(id);
    this.version(m, n);
    return this.write({ ...m, current: n });
  }

  async discard(id: string, n: number): Promise<Model | undefined> {
    const m = this.get(id);
    if (this.version(m, n).status === "saved") throw new Error("This version is saved. Delete the model instead.");
    const versions = m.versions.filter((v) => v.n !== n);
    if (!versions.length) { await this.remove(id); return; }
    const kept = this.write({ ...m, versions, current: m.current === n ? versions.at(-1)!.n : m.current });
    await this.trash(this.versionDir(id, n));
    return kept;
  }

  update(id: string, to: { name?: string; description?: string; tags?: string[] }) {
    const m = this.get(id), name = to.name?.trim();
    if (to.name !== undefined && !name) throw new Error("The name cannot be empty.");
    return this.write({
      ...m, ...(name ? { name: name.slice(0, 100) } : {}), ...(to.description !== undefined ? { description: to.description.trim() } : {}), ...(to.tags ? { tags: tidy(to.tags) } : {}),
    });
  }

  async remove(id: string) {
    const m = this.get(id), work = jobDir(this.home, m.workJob);
    await this.trash(this.dir(id));
    if (existsSync(work)) await this.trash(work);
  }

  private dir(id: string) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error("There is no model with this id.");
    return join(this.home, "models", id);
  }

  private version(m: Model, n: number) {
    const v = m.versions.find((v) => v.n === n);
    if (!v) throw new Error(`There is no version ${n}.`);
    return v;
  }

  private write(m: Model) {
    const { weapon, body } = m.versions.find((v) => v.n === m.current)!;
    const to = { ...m, weapon, body, changed: new Date().toISOString() }, file = join(this.dir(m.id), "model.json");
    writeFileSync(`${file}.tmp`, JSON.stringify(to, null, 1));
    renameSync(`${file}.tmp`, file);
    return to;
  }
}

/** Trimmed, without empty ones and repeats. The first spelling wins. */
function tidy(tags: string[]) {
  const seen = new Map<string, string>();
  for (const t of tags.map((t) => t.trim().slice(0, 40)).filter(Boolean)) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return [...seen.values()].slice(0, 20);
}
