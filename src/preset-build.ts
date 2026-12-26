import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAndInspect, type BuildError, type BuildResult, type Report } from "./blender.ts";
import type { PresetOptions } from "./options.ts";
import { ROOT } from "./paths.ts";
import { copyKit, type PresetFile } from "./presets.ts";

export type Style = Pick<PresetFile, "palette" | "metals" | "motion" | "triangle_budget" | "item_triangle_budget" | "rules">;
/** What Claude writes for a preset. The app makes everything else. */
export const PRESET_SOURCES = ["style.json", "parts.py", "STYLE.md", "slim.py", "stocky.py"] as const;
export const SAMPLES = ["slim", "stocky"] as const;
export type Sources = Record<string, string>;

/** The five files behind a finished preset, to go on from. */
export function presetSources(presetDir: string): Sources {
  const read = (f: string) => readFileSync(join(presetDir, f), "utf8");
  const { palette, metals, motion, triangle_budget, item_triangle_budget, rules }: PresetFile = JSON.parse(read("preset.json"));
  return { "style.json": JSON.stringify({ palette, metals, motion, triangle_budget, item_triangle_budget, rules }, null, 2), "parts.py": read("parts.py"), "STYLE.md": read("STYLE.md"), "slim.py": read("example.py"), "stocky.py": read("stocky.py") };
}

/** Reads style.json. Every mistake is a sentence that says what to write instead. */
export function readStyle(text: string): Style {
  const no = (why: string): never => { throw new Error(`style.json: ${why}`); };
  let s: Style;
  try { s = JSON.parse(text); } catch (e) { return no(`this is not valid JSON. ${(e as Error).message}`); }
  if (typeof s !== "object" || !s) no("it must be an object");
  const colors = typeof s.palette === "object" && s.palette ? Object.entries(s.palette) : no("palette must map color names to six-digit hex colors");
  if (!colors.length || colors.length > 32) no(`palette must have 1 to 32 colors, not ${colors.length}`);
  for (const [name, value] of colors) {
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(name)) no(`the color name "${name}" may only have lowercase letters, digits and _`);
    if (typeof value !== "string" || !/^[0-9A-Fa-f]{6}$/.test(value)) no(`the color ${name} must be six hex digits without #, such as "A9B4C2"`);
  }
  if (!Array.isArray(s.metals)) no("metals must be a list of palette color names, or an empty list");
  for (const m of s.metals) if (!Object.hasOwn(s.palette, m)) no(`metals has "${m}", which is not in the palette`);
  if (typeof s.motion !== "object" || !s.motion) no("motion must have stride, bounce and lean");
  for (const [k, v] of Object.entries(s.motion)) {
    if (!["stride", "bounce", "lean"].includes(k)) no(`motion has "${k}", but only stride, bounce and lean exist`);
    if (typeof v !== "number" || !(v >= .7 && v <= 1.3)) no(`motion ${k} must be a number from 0.7 to 1.3`);
  }
  if (!Number.isInteger(s.triangle_budget) || s.triangle_budget < 500 || s.triangle_budget > 20_000) no("triangle_budget must be a whole number from 500 to 20000");
  if (s.item_triangle_budget !== undefined && (!Number.isInteger(s.item_triangle_budget) || s.item_triangle_budget < 50 || s.item_triangle_budget > 5000)) no("item_triangle_budget must be a whole number from 50 to 5000");
  if (!Array.isArray(s.rules) || !s.rules.length || s.rules.length > 12 || !s.rules.every((r) => typeof r === "string")) no("rules must be a list of 1 to 12 short sentences");
  const { palette, metals, motion, triangle_budget, item_triangle_budget, rules } = s;
  return { palette, metals, motion, triangle_budget, ...(item_triangle_budget ? { item_triangle_budget } : {}), rules };
}

/** Puts what the owner chose in place of what Claude wrote. */
export function applyFixed(style: Style, fixed: PresetOptions | undefined): Style {
  if (!fixed) return style;
  const palette = { ...style.palette, ...Object.fromEntries((fixed.colors ?? []).map((c) => [c.name, c.value])) }, over = Object.keys(palette).length - 32;
  if (over > 0) throw new Error(`style.json: with the colors the user chose there are too many. Write at most ${Object.keys(style.palette).length - over} colors, and use the chosen ones by their names`);
  return {
    ...style, palette, motion: { ...style.motion, ...fixed.motion },
    ...(fixed.triangles ? { triangle_budget: fixed.triangles } : {}), ...(fixed.itemTriangles ? { item_triangle_budget: fixed.itemTriangles } : {}),
  };
}

/** The app's rules for writing characters, with this preset's parts, style and colors in their places. */
export function joinGuide(name: string, style: Style, text: string, base = "GUIDE.md", more: Record<string, string> = {}) {
  const at = text.search(/^## Style\s*$/m), parts = text.search(/^## Shared parts\s*$/m);
  if (parts < 0 || at < 0 || at < parts) throw new Error('STYLE.md needs two sections, in this order: "## Shared parts" and "## Style"');
  const put: Record<string, string> = {
    NAME: name, PARTS: text.slice(parts, at).trim(), STYLE: text.slice(at).trim(), COLORS: Object.keys(style.palette).join(", "), METALS: style.metals?.join(", ") || "none", BUDGET: style.triangle_budget.toLocaleString("en-US"), ...more,
  };
  return readFileSync(join(ROOT, "presets/base", base), "utf8").replace(/\{\{([A-Z]+)\}\}/g, (_, key: string) => put[key]!);
}

export type PresetBuild = { jobDir: string; outDir: string; name: string; version: number; /** What the owner chose for the first draft. */ fixed?: PresetOptions; signal?: AbortSignal };

/** Makes a complete preset in <outDir>/preset from Claude's files, and builds both samples with it. */
export async function buildPreset(o: PresetBuild): Promise<BuildResult> {
  const to = join(o.outDir, "preset"), no = (message: string): BuildResult => ({ ok: false, error: { type: "PresetError", message } });
  const missing = PRESET_SOURCES.filter((f) => !existsSync(join(o.jobDir, f)));
  if (missing.length) return no(`${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} missing`);
  const read = (f: string) => readFileSync(join(o.jobDir, f), "utf8");
  try {
    const style = applyFixed(readStyle(read("style.json")), o.fixed), guides = ["GUIDE.md", "QUADRUPED.md"].map((f) => [f, joinGuide(o.name, style, read("STYLE.md"), f)] as const);
    mkdirSync(to, { recursive: true });
    const file: PresetFile = { name: o.name, version: o.version, ...style, bodies: ["humanoid", "quadruped"] };
    writeFileSync(join(to, "preset.json"), JSON.stringify(file, null, 2));
    for (const [f, guide] of guides) writeFileSync(join(to, f), guide);
    cpSync(join(ROOT, "presets/base/animal.py"), join(to, "animal.py"));
    for (const [from, name] of [["parts.py", "parts.py"], ["STYLE.md", "STYLE.md"], ["slim.py", "example.py"], ["stocky.py", "stocky.py"]] as const) cpSync(join(o.jobDir, from), join(to, name));
    copyKit(to);
  } catch (e) { return no((e as Error).message); }

  const results = await Promise.all(SAMPLES.map(async (sample) => {
    const source = join(o.outDir, `${sample}-source`);
    mkdirSync(source, { recursive: true });
    cpSync(join(o.jobDir, `${sample}.py`), join(source, "character.py"));
    return { sample, r: await buildAndInspect({ jobDir: source, outDir: join(o.outDir, sample), presetDir: to, signal: o.signal }) };
  }));
  const errors = results.flatMap(({ sample, r }) => r.ok ? [] : [say(sample, r.error)]);
  if (errors.length) return { ok: false, error: { type: "SampleError", message: errors.join("\n") } };
  const reports = results.map(({ sample, r }) => ({ sample, report: (r as { report: Report }).report }));
  const checks = reports.flatMap(({ sample, report }) => report.checks.map((c) => ({ ...c, id: `${sample}.py ${c.id}`, detail: c.detail })));
  return { ok: true, dir: to, report: { ...reports[0]!.report, checks, ok: checks.every((c) => c.ok || c.warn_only) } };
}

const say = (sample: string, e: BuildError) => `${sample}.py${e.line ? `, line ${e.line}` : ""}: ${e.type}: ${e.message}`;
