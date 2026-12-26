import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JobState } from "./job.ts";
import { moveToTrash, type Trash } from "./library.ts";
import { DEFAULT_ITEM_TRIANGLES } from "./options.ts";
import { KIT, ROOT } from "./paths.ts";

export type PresetFile = {
  name: string; version: number; triangle_budget: number; metals: string[]; palette: Record<string, string>; motion: Record<string, number>; rules: string[]; bodies?: string[];
  /** Versions from before items do not say. */
  item_triangle_budget?: number;
  /** Only in the copy for one job: the number the owner chose. */
  triangle_target?: number;
};
/** Where a version came from. The built-in one has none of this. */
type About = {
  description: string; request?: string; note?: string; images: number; problems: string[]; created: string; workJob?: string; sessionId?: string; sessionCost: number;
};
export type PresetVersion = Omit<About, "workJob" | "sessionId" | "sessionCost"> & {
  version: number; bodies: string[]; palette: Record<string, string>; metals: string[]; rules: string[]; motion: Record<string, number>; budget: number; itemBudget: number; samples: string[];
};
export type Preset = { slug: string; name: string; approved?: PresetVersion; draft?: PresetVersion };

/**
 * Styles: <home>/presets/<slug>/<version>/ when approved, and at most one <slug>/draft/ that waits for the owner.
 * Each version is complete and keeps its own copy of the build code and clips.
 */
export class Presets {
  private root: string;
  private home: string;
  private trash: Trash;
  constructor(home: string, trash: Trash = moveToTrash) { this.home = home; this.root = join(home, "presets"); this.trash = trash; }

  /** Puts the built-in preset in place the first time. */
  seed() {
    if (existsSync(join(this.root, "xyz/1/preset.json"))) return;
    this.place(join(this.root, "xyz", "1"), (to) => {
      cpSync(join(ROOT, "presets/xyz"), to, { recursive: true, filter: plain });
      copyKit(to);
    });
  }

  list(): Preset[] {
    if (!existsSync(this.root)) return [];
    const found: Preset[] = [];
    for (const slug of readdirSync(this.root).sort()) try {
      const last = this.versions(slug).at(-1), draft = existsSync(join(this.root, slug, "draft/preset.json"));
      const p = { approved: last ? this.view(join(this.root, slug, String(last))) : undefined, draft: draft ? this.view(join(this.root, slug, "draft")) : undefined };
      const name = p.draft?.name ?? p.approved?.name;
      if (name) found.push({ slug, name, approved: p.approved?.view, draft: p.draft?.view });
    } catch { /* not a preset, or damaged */ }
    return found;
  }

  /** The version new models use. */
  latest(slug: string) {
    const version = this.versions(slug).at(-1);
    if (version) return { slug, version };
    throw new Error(this.has(slug) ? "Approve this preset before you make models with it." : `There is no preset called "${slug}".`);
  }

  has(slug: string) { return /^[a-z0-9-]+$/.test(slug) && existsSync(join(this.root, slug)); }

  versions(slug: string): number[] {
    if (!this.has(slug)) return [];
    return readdirSync(join(this.root, slug)).filter((v) => /^\d+$/.test(v)).map(Number).sort((a, b) => a - b);
  }

  dir(slug: string, version: number | "draft") {
    const at = join(this.root, slug, String(version));
    if (version === "draft" ? !this.has(slug) || !existsSync(at) : !this.versions(slug).includes(version)) throw new Error(`There is no preset called "${slug}" with version ${version}.`);
    return at;
  }

  /** What a change starts from: the version asked for, or the draft if there is one, else the approved version. */
  current(slug: string, from?: "draft" | "approved") {
    const dir = from !== "approved" && this.has(slug) && existsSync(join(this.root, slug, "draft")) ? this.dir(slug, "draft") : this.dir(slug, this.latest(slug).version);
    return { dir, name: (JSON.parse(readFileSync(join(dir, "preset.json"), "utf8")) as PresetFile).name, about: about(dir), next: (this.versions(slug).at(-1) ?? 0) + 1 };
  }

  /** Puts the result of a job in place as the draft. An earlier draft goes to the Trash. */
  addDraft(job: JobState) {
    if (!job.bestRound) return;
    const work = join(this.home, "jobs", job.workJob), from = join(work, "rounds", String(job.bestRound)), last = job.rounds.find((r) => r.n === job.bestRound)!;
    const draft = join(this.root, job.preset, "draft"), old = join(this.root, job.preset, `replaced-draft-${Date.now()}`);
    this.place(draft, (to) => {
      cpSync(join(from, "preset"), to, { recursive: true });
      for (const sample of ["slim", "stocky"]) {
        mkdirSync(join(to, "samples", sample), { recursive: true });
        for (const f of ["character.glb", "thumb.png", "still.png", "motion.png"]) cpSync(join(from, sample, f), join(to, "samples", sample, f));
      }
      if (existsSync(join(work, "images"))) cpSync(join(work, "images"), join(to, "images"), { recursive: true });
      const a: About = {
        description: job.description, ...(job.request ? { request: job.request } : {}), ...(job.note ? { note: job.note } : {}), images: 0, problems: last.failed.map((f) => `${f.id}: ${f.detail}`),
        created: new Date().toISOString(), workJob: job.workJob, ...(job.sessionId ? { sessionId: job.sessionId } : {}), sessionCost: job.sessionCost,
      };
      writeFileSync(join(to, "about.json"), JSON.stringify(a, null, 1));
      if (existsSync(draft)) renameSync(draft, old);
    });
    if (existsSync(old)) void this.trash(old).catch(() => { /* it stays beside the presets, nothing is lost */ });
  }

  approve(slug: string) {
    const draft = this.dir(slug, "draft"), version = (this.versions(slug).at(-1) ?? 0) + 1, file = join(draft, "preset.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), version }, null, 2));
    renameSync(draft, join(this.root, slug, String(version)));
  }

  async discard(slug: string) {
    const draft = this.dir(slug, "draft");
    await this.trash(this.versions(slug).length ? draft : join(this.root, slug));
  }

  /** Fills a folder beside its final place and moves it there when it is complete. */
  private place(to: string, fill: (part: string) => void) {
    rmSync(`${to}.part`, { recursive: true, force: true });
    mkdirSync(`${to}.part`, { recursive: true });
    fill(`${to}.part`);
    rmSync(to, { recursive: true, force: true });
    renameSync(`${to}.part`, to);
  }

  private view(dir: string): { name: string; view: PresetVersion } {
    const p: PresetFile = JSON.parse(readFileSync(join(dir, "preset.json"), "utf8")), { workJob: _w, sessionId: _s, sessionCost: _c, ...a } = about(dir);
    const files = (name: string) => existsSync(join(dir, name)) ? readdirSync(join(dir, name)).sort() : [];
    return { name: p.name, view: { ...a, images: files("images").length, version: p.version, bodies: p.bodies ?? ["humanoid"], palette: p.palette, metals: p.metals, rules: p.rules, motion: p.motion, budget: p.triangle_budget, itemBudget: p.item_triangle_budget ?? DEFAULT_ITEM_TRIANGLES, samples: files("samples") } };
  }
}

function about(dir: string): About {
  const file = join(dir, "about.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { description: "", images: 0, problems: [], created: "", sessionCost: 0 };
}

export function slugOf(name: string) {
  const slug = name.replaceAll("ı", "i").normalize("NFKD").replace(/[^A-Za-z0-9\s_-]/g, "").trim().toLowerCase().replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (!slug) throw new Error(name.trim() ? "The name needs at least one letter or digit." : "Give the preset a name.");
  return slug;
}

const plain = (path: string) => !/__pycache__|\.DS_Store/.test(path);

export function copyKit(to: string) {
  mkdirSync(join(to, "kit"), { recursive: true });
  cpSync(join(KIT, "build.py"), join(to, "kit/build.py"));
  cpSync(join(KIT, "agine"), join(to, "kit/agine"), { recursive: true, filter: plain });
}
