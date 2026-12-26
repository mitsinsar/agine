/** Puts weapons, shields and items from the library into a character's script, so the character stays complete on its own. */

export type Gear = { name: string; script: string; /** Which attack fits, for what goes into the hand. */ type?: string };
/** A missing slot stays as it is, null empties it. */
export type Slots = { weapon?: Gear | null; shield?: Gear | null };

const begin = (slot: string) => `# ---- gear: ${slot}`, end = (slot: string) => `# ---- end of gear: ${slot} ----`;
const indent = (text: string) => text.replaceAll("\r\n", "\n").split("\n").map((l) => l.trim() ? `    ${l}` : "").join("\n").trimEnd();

/** The script with the gear at its end. What is there already for the same slot is replaced. Python takes the last definition of weapon and shield. */
export function withGear(script: string, slots: Slots): string {
  let text = script.trimEnd();
  for (const slot of ["weapon", "shield"] as const) {
    const gear = slots[slot];
    if (gear === undefined) continue;
    const from = text.indexOf(`\n${begin(slot)}`), to = text.indexOf(end(slot), from);
    if (from >= 0 && to >= 0) text = `${text.slice(0, from).trimEnd()}\n${text.slice(to + end(slot).length)}`.trimEnd();
    text += `\n\n${gear ? section(slot, gear) : `${begin(slot)}, taken away in the app ----\n${slot} = None\n`}`;
    // a note about the attack belongs to the weapon that is gone
    if (slot === "weapon") text += `META = {k: v for k, v in META.items() if k != "weapon_note"} | {"weapon_type": ${JSON.stringify(gear ? gear.type ?? "one_handed" : "unarmed")}}\n`;
    text += end(slot);
  }
  return `${text}\n`;
}

function section(slot: "weapon" | "shield", { name, script }: Gear) {
  const plain = name.replace(/[^\p{L}\p{N} '-]/gu, "").trim();
  return `${begin(slot)}, "${plain}" from the library (added in the app) ----
def _library_${slot}():
${indent(script)}
    return item

def ${slot}(m):
    from agine.mesh import R
    first, turn = len(m.points), R(90, "${slot === "weapon" ? "X" : "Z"}")      # drawn upright, so lay it into the ${slot === "weapon" ? "hand" : "crook of the arm"}
    _library_${slot}()(m)
    m.points[first:] = [turn @ p for p in m.points[first:]]
`;
}
