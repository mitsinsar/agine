import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { KIT, ROOT } from "./paths.ts";

export type PresetFile = {
  name: string; version: number; triangle_budget: number; metals: string[]; palette: Record<string, string>; motion: Record<string, number>; rules: string[]; bodies?: string[];
};
export type Preset = { slug: string; name: string; version: number; bodies: string[]; palette: Record<string, string>; rules: string[]; budget: number };

/** Approved styles: <home>/presets/<slug>/<version>/. Each version keeps its own copy of the build code and clips. */
export class Presets {
  private root: string;
  constructor(home: string) { this.root = join(home, "presets"); }

  /** Puts the built-in preset in place the first time. */
  seed() {
    const to = join(this.root, "xyz", "1");
    if (existsSync(join(this.root, "xyz"))) return;
    rmSync(`${to}.part`, { recursive: true, force: true });
    mkdirSync(`${to}.part`, { recursive: true });
    cpSync(join(ROOT, "presets/xyz"), `${to}.part`, { recursive: true, filter: plain });
    copyKit(`${to}.part`);
    renameSync(`${to}.part`, to);
  }

  list(): Preset[] {
    if (!existsSync(this.root)) return [];
    const found: Preset[] = [];
    for (const slug of readdirSync(this.root).sort()) try { found.push(this.latest(slug)); } catch { /* not a preset, or damaged */ }
    return found;
  }

  latest(slug: string): Preset {
    const versions = this.versions(slug);
    if (!versions.length) throw new Error(`There is no preset called "${slug}".`);
    return this.get(slug, versions.at(-1)!);
  }

  versions(slug: string): number[] {
    const dir = join(this.root, slug);
    if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(dir)) return [];
    return readdirSync(dir).filter((v) => /^\d+$/.test(v)).map(Number).sort((a, b) => a - b);
  }

  get(slug: string, version: number): Preset {
    const p: PresetFile = JSON.parse(readFileSync(join(this.dir(slug, version), "preset.json"), "utf8"));
    return { slug, name: p.name, version, bodies: p.bodies ?? ["humanoid"], palette: p.palette, rules: p.rules, budget: p.triangle_budget };
  }

  dir(slug: string, version: number) {
    if (!this.versions(slug).includes(version)) throw new Error(`There is no preset called "${slug}" with version ${version}.`);
    return join(this.root, slug, String(version));
  }
}

const plain = (path: string) => !/__pycache__|\.DS_Store/.test(path);

export function copyKit(to: string) {
  mkdirSync(join(to, "kit"), { recursive: true });
  cpSync(join(KIT, "build.py"), join(to, "kit/build.py"));
  cpSync(join(KIT, "agine"), join(to, "kit/agine"), { recursive: true, filter: plain });
}
