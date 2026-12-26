import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Report } from "./blender.ts";
import { isItemKind, isWorldKind, type Options } from "./options.ts";
import { ROOT } from "./paths.ts";

/** What Claude is told and asked to check for buildings, nature, vehicles and props. They take the same way as items, so this holds only the words. */

const WHAT: Record<string, string> = {
  building: "building, such as a house, a tower, a shop, a ruin, a wall or a bridge,", nature: "piece of nature, such as a tree, a rock, a bush, a plant or a crystal,",
  vehicle: "vehicle, such as a car, a cart, a boat, a plane or a spaceship,", prop: "prop, such as a chest, a table, a street lamp, a fence or a market stall,",
};
const WHEELS = { none: 0, two: 2, three: 3, four: 4, six: 6 } as const;
const FLOORS = { one: "One floor", two: "Two floors", three: "Three floors", tower: "A tower: much taller than wide" } as const;
const CONDITION = { new: "new and well kept", worn: "worn: used for years and repaired, but complete", ruined: "ruined: broken and abandoned, with parts missing. What is left still hangs together" } as const;

/** What to call one of them in a sentence. */
export const thingOf = (body?: string) => body === "nature" ? "piece of nature" : isItemKind(body) ? body! : "character";
export const whatOf = (body: string) => WHAT[body];

/** The choices for this group, one line each. */
export const worldLines = (o: Options) => [
  o.floors && FLOORS[o.floors], o.condition && `Condition: ${CONDITION[o.condition]}`, o.season && `Season: ${o.season}. It shows in the leaves, the colors and what lies on it`,
  o.wheels && (o.wheels === "none" ? 'No wheels: "wheels": 0' : `Exactly ${o.wheels} wheels that turn: "wheels": ${WHEELS[o.wheels]}`),
  o.moves !== undefined && (o.moves ? "It has at least one moving part" : "It has no moving parts: do not use m.part"),
];

/** Choices the build itself cannot check. */
export const worldProblems = (o: Options | undefined, r: Report) => [
  ...(o?.wheels && r.meta.wheels !== WHEELS[o.wheels] ? [{ id: "wheels", detail: `the user chose ${o.wheels === "none" ? "no" : o.wheels} wheels, but there are ${r.meta.wheels ?? 0} that turn` }] : []),
  ...(o?.moves !== undefined && !!r.meta.moving?.length !== o.moves ? [{ id: "moves", detail: o.moves ? "the user chose moving parts, but there are none" : "the user chose no moving parts, but there are some" }] : []),
];

/** What blender/agine/world.py allows: MOVES and SIZE there. */
const RULES: Record<string, { MOVES: string; SIZE: string; CHECKED: string }> = {
  building: { MOVES: '"open", "spin", "sway"', SIZE: "1.5 to 60 m", CHECKED: "" }, nature: { MOVES: '"sway"', SIZE: ".05 to 30 m", CHECKED: "" },
  vehicle: { MOVES: '"roll", "spin", "open", "sway", "aim"', SIZE: ".6 to 40 m", CHECKED: "\n- Every wheel touches the floor, turns about its middle and is round." }, prop: { MOVES: '"open", "spin", "sway", "aim"', SIZE: ".1 to 10 m", CHECKED: "" },
};
/** The guide and the finished example for a kind, as paths in presets/base, and what goes into the guide besides the style. */
export function guideOf(body?: string): { base: string; example: string; more: Record<string, string> } {
  if (!isWorldKind(body)) return { base: "ITEM.md", example: "item.py", more: {} };
  const about = readFileSync(join(ROOT, `presets/base/world/${body}.md`), "utf8").trim().split(/^---$/m);        // what to know, and the name of the example
  return { base: "world/GUIDE.md", example: `world/${body}.py`, more: { KIND: body!, THING: thingOf(body), EXAMPLE: about[0]!.trim(), ABOUT: about[1]!.trim(), META: body === "vehicle" ? ', "wheels": 4' : "", ...RULES[body!] } };
}

/** What the second picture shows. */
export const MOTION_PICTURE = "beside a grey person of average size, 1.8 m tall. The first pictures are at rest, the others show its moving parts at work, if it has any";
