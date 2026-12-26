/** What the owner can choose before a model or a preset is made. Used by the server and the page, so nothing from Node here. */

export const GEAR_KINDS = ["weapon", "shield", "item"] as const;
/** What stands in the world beside a character. The same four are in blender/agine/world.py. */
export const WORLD_KINDS = ["building", "nature", "vehicle", "prop"] as const;
export const ITEM_KINDS = [...GEAR_KINDS, ...WORLD_KINDS] as const;
/** Made from item.py: everything without a skeleton that walks. */
export const isItemKind = (body?: string) => (ITEM_KINDS as readonly string[]).includes(body ?? "");
export const isWorldKind = (body?: string) => (WORLD_KINDS as readonly string[]).includes(body ?? "");
/** An item that stands on the floor was made before there were props. It keeps its data, and the page lists it with them. */
export const kindOf = (body: string, held?: boolean) => body === "item" && held === false ? "prop" : body;
export const LIMITS = { character: [500, 20_000], item: [50, 5_000], big: [200, 20_000], small: [50, 10_000] } as const;
/** Kinds that share a range also share the number the owner chose. */
export const rangeOf = (body?: string): keyof typeof LIMITS => body === "building" || body === "vehicle" ? "big" : body === "nature" || body === "prop" ? "small" : isItemKind(body) ? "item" : "character";
export const DEFAULT_ITEM_TRIANGLES = 800;
/** For a style with 5,000 a character. */
const WORLD_TRIANGLES: Record<string, number> = { building: 3500, nature: 1000, vehicle: 3500, prop: 1200 };
/** How many triangles a kind gets when the owner does not choose: the style's own number, and for the world one that goes with its characters. */
export function usualTriangles(body: string | undefined, style: { budget: number; itemBudget?: number }) {
  if (isWorldKind(body)) return clampTriangles(Math.round(WORLD_TRIANGLES[body!]! * style.budget / 5000 / 50) * 50, body);
  return isItemKind(body) ? style.itemBudget ?? DEFAULT_ITEM_TRIANGLES : style.budget;
}
export const MOTION = [.7, 1.3] as const;
const limits = (body?: string) => LIMITS[rangeOf(body)];

export const WORDS = {
  height: ["short", "average", "tall"], build: ["slim", "average", "stocky"], age: ["child", "young", "adult", "old"], size: ["small", "average", "large"],
  weapon: ["one_handed", "heavy", "bow", "unarmed"],
  floors: ["one", "two", "three", "tower"], condition: ["new", "worn", "ruined"], season: ["spring", "summer", "autumn", "winter"], wheels: ["none", "two", "three", "four", "six"],
  head: ["small", "normal", "large"], proportions: ["short", "natural", "tall"], shapes: ["angular", "mixed", "round"],
} as const;
type Word<K extends keyof typeof WORDS> = (typeof WORDS)[K][number];
export type Motion = { stride: number; bounce: number; lean: number };
export type Options = {
  height?: Word<"height">; build?: Word<"build">; age?: Word<"age">; size?: Word<"size">; colors?: string[]; weapon?: Word<"weapon">; shield?: boolean; held?: boolean; motion?: Partial<Motion>;
  floors?: Word<"floors">; condition?: Word<"condition">; season?: Word<"season">; wheels?: Word<"wheels">; /** Whether it has moving parts. */ moves?: boolean;
};
export type PresetOptions = {
  head?: Word<"head">; proportions?: Word<"proportions">; shapes?: Word<"shapes">; colors?: { name: string; value: string }[]; motion?: Partial<Motion>; triangles?: number; itemTriangles?: number;
};

/** Which options each kind of model has. */
export const OPTIONS_FOR: Record<string, readonly (keyof Options)[]> = {
  humanoid: ["height", "build", "age", "colors", "weapon", "shield", "motion"], quadruped: ["size", "build", "colors", "motion"],
  weapon: ["size", "weapon", "colors"], shield: ["size", "colors"], item: ["size", "held", "colors"],
  building: ["size", "floors", "condition", "moves", "colors"], nature: ["size", "season", "moves", "colors"], vehicle: ["size", "wheels", "condition", "colors"], prop: ["size", "condition", "moves", "colors"],
};

export function clampTriangles(value: number, body?: string) {
  const [low, high] = limits(body);
  return Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : low;
}

/** Slider positions from 0 to 100. Each step is the same share of the number, so the low end is finer. */
export function fromSlider(at: number, body?: string) {
  const [low, high] = limits(body), n = low * (high / low) ** (Math.min(100, Math.max(0, at)) / 100), digits = 10 ** Math.floor(Math.log10(n)), first = n / digits, step = Math.max(1, digits / (first < 2 ? 50 : first < 5 ? 20 : 10));   // fine enough that every step is another number
  return clampTriangles(Math.round(Math.round(n / step) * step), body);
}
export function toSlider(triangles: number, body?: string) {
  const [low, high] = limits(body);
  return 100 * Math.log(clampTriangles(triangles, body) / low) / Math.log(high / low);
}

/** How much Claude thinks about a new model, and how long it polishes. */
export const PACES = ["quick", "careful"] as const;
export type Pace = (typeof PACES)[number];
export const USUAL_PACE: Pace = "quick";

const no = (why: string): never => { throw new Error(why); };
const say = (n: number) => n.toLocaleString("en-US");

export function readTriangles(value: unknown, body?: string): number | undefined {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isInteger(value)) return no("The number of triangles must be a whole number.");
  const [low, high] = limits(body);
  return value < low || value > high ? no(`Choose from ${say(low)} to ${say(high)} triangles.`) : value;
}

export function readPace(value: unknown): Pace {
  if (value === undefined) return USUAL_PACE;
  return PACES.find((p) => p === value) ?? no("Choose quick or careful.");
}

function object(value: unknown, allowed: readonly string[]): [string, unknown][] {
  if (typeof value !== "object" || !value || Array.isArray(value)) return no("The options are not valid.");
  const all = Object.entries(value);
  for (const [k] of all) if (!allowed.includes(k)) no(`The option "${k}" does not exist here.`);
  return all.filter(([, v]) => v !== undefined && v !== "" && v !== null);
}
function motion(value: unknown): Partial<Motion> | undefined {
  const found = object(value, ["stride", "bounce", "lean"]);
  for (const [k, v] of found) if (typeof v !== "number" || !(v >= MOTION[0] && v <= MOTION[1])) no(`The movement "${k}" must be from ${MOTION[0]} to ${MOTION[1]}.`);
  return found.length ? Object.fromEntries(found) : undefined;
}
const word = (k: string, v: unknown, words: readonly string[]) => typeof v === "string" && words.includes(v) ? v : no(`"${String(v)}" cannot be chosen for ${k}.`);
const filled = <T extends object>(found: T) => Object.values(found).some((v) => v !== undefined) ? JSON.parse(JSON.stringify(found)) as T : undefined;

/** Throws a sentence for the owner when something cannot be chosen. */
export function readOptions(value: unknown, body: string | undefined, palette: string[]): Options | undefined {
  if (value === undefined) return;
  const found: Record<string, unknown> = {};
  for (const [k, v] of object(value, OPTIONS_FOR[body ?? "humanoid"] ?? [])) {
    if (k === "colors") {
      if (!Array.isArray(v) || v.length > 3) no("Choose at most 3 main colors.");
      const colors = v as unknown[];
      for (const c of colors) if (typeof c !== "string" || !palette.includes(c)) no(`The color "${String(c)}" is not in this preset.`);
      if (colors.length) found.colors = [...new Set(colors)];
    } else if (k === "motion") found.motion = motion(v);
    else if (k === "shield" || k === "held" || k === "moves") found[k] = typeof v === "boolean" ? v : no(`The option "${k}" must be yes or no.`);
    else if (k === "weapon" && body === "weapon" && v === "unarmed") no("A weapon cannot be unarmed.");
    else found[k] = word(k, v, WORDS[k as keyof typeof WORDS]);
  }
  return filled(found as Options);
}

export function readPresetOptions(value: unknown): PresetOptions | undefined {
  if (value === undefined) return;
  const found: Record<string, unknown> = {};
  for (const [k, v] of object(value, ["head", "proportions", "shapes", "colors", "motion", "triangles", "itemTriangles"])) {
    if (k === "colors") {
      if (!Array.isArray(v) || v.length > 8) no("Choose at most 8 colors.");
      const colors = (v as { name?: unknown; value?: unknown }[]).map((c) => {
        const name = String(c?.name ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"), hex = String(c?.value ?? "").replace(/^#/, "").toUpperCase();
        if (!/^[a-z][a-z0-9_]{0,29}$/.test(name)) no("Give each color a short name with plain letters, such as deep sea.");
        if (!/^[0-9A-F]{6}$/.test(hex)) no(`The color ${name} is not a valid color.`);
        return { name, value: hex };
      });
      if (new Set(colors.map((c) => c.name)).size !== colors.length) no("Two colors have the same name.");
      if (colors.length) found.colors = colors;
    } else if (k === "motion") found.motion = motion(v);
    else if (k === "triangles") found.triangles = readTriangles(v);
    else if (k === "itemTriangles") found.itemTriangles = readTriangles(v, "item");
    else found[k] = word(k, v, WORDS[k as keyof typeof WORDS]);
  }
  return filled(found as PresetOptions);
}
