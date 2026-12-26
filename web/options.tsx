import { Fragment, useId, type ReactNode } from "react";
import { MOTION, OPTIONS_FOR, WORDS, type Motion, type Options } from "../src/options.ts";
import { OPTION_NAMES, OPTION_WORDS, say, WEAPON_CHIPS, WEAPONS } from "./words.ts";

type Choices = readonly (readonly [string, string])[];
/** One of a few choices. The first one, "Any", leaves it to Claude. */
export function Choice({ label, value = "", choices, any = "Any", onChange }: { label: string; value?: string; choices: Choices; any?: string; onChange: (value: string | undefined) => void }) {
  const name = useId();
  return (
    <div className="choice" role="radiogroup" aria-labelledby={`${name}l`}><span id={`${name}l`}>{label}</span>
      <div className="chips small">{([["", any], ...choices] as Choices).map(([v, text]) => (
        <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v || undefined)} /><span>{text}</span></label>))}</div>
    </div>
  );
}

const WAYS: [keyof Motion, string, string, string][] = [["stride", "Steps", "Short", "Long"], ["bounce", "Bounce", "Heavy", "Springy"], ["lean", "Lean", "Upright", "Forward"]];
/** The middle is the preset's own movement (or the normal one), and is not sent. */
export function Movement({ value = {}, start = {}, onChange }: { value?: Partial<Motion>; start?: Partial<Motion>; onChange: (motion: Partial<Motion> | undefined) => void }) {
  const set = (k: keyof Motion, v: number) => { const { [k]: _, ...rest } = value, next = v === (start[k] ?? 1) ? rest : { ...rest, [k]: v }; onChange(Object.keys(next).length ? next : undefined); };
  return (
    <fieldset className="ways"><legend className="hidden">Movement</legend>
      {WAYS.map(([k, label, less, more]) => (
        <label key={k}><span>{label}</span><small>{less}</small><input type="range" min={MOTION[0]} max={MOTION[1]} step={.05} value={value[k] ?? start[k] ?? 1} onChange={(e) => set(k, Number(e.target.value))} /><small>{more}</small></label>))}
    </fieldset>
  );
}

export function Swatches({ palette, chosen, most, onChange }: { palette: Record<string, string>; chosen: string[]; most: number; onChange: (colors: string[]) => void }) {
  return (
    <div className="choice" role="group" aria-label={`Main colors, up to ${most}`}><span>Colors,<br />up to {most}</span>
      <div><div className="swatches">{Object.entries(palette).map(([name, hex]) => {
        const on = chosen.includes(name), text = name.replaceAll("_", " ");
        return <label key={name} title={text} ><input type="checkbox" checked={on} disabled={!on && chosen.length >= most} onChange={() => onChange(on ? chosen.filter((c) => c !== name) : [...chosen, name])} /><i style={{ background: `#${hex}` }} /><span className="hidden">{text}</span></label>;
      })}</div>
      {chosen.length > 0 && <p className="hint">{chosen.map((c) => c.replaceAll("_", " ")).join(", ")}</p>}</div>
    </div>
  );
}

/** Every color of a style as a row of triangles. */
export function PaletteStrip({ palette }: { palette: Record<string, string> }) {
  const all = Object.entries(palette), w = 40, step = 22, name = (n: string) => n.replaceAll("_", " ");
  return (
    <svg className="palette" viewBox={`-1 -1 ${step * (all.length - 1) + w + 2} 46`} role="img" aria-label={`Colors: ${all.map(([n]) => name(n)).join(", ")}`}>
      {all.map(([n, hex], i) => <path key={n} fill={`#${hex}`} d={i % 2 ? `M${i * step} 0h${w}l${-w / 2} 44z` : `M${i * step} 44h${w}l${-w / 2} -44z`}><title>{name(n)}</title></path>)}
    </svg>
  );
}

const words = (k: keyof typeof WORDS): Choices => WORDS[k].map((w) => [w, say(OPTION_WORDS, w)] as const);
const yesNo = (value: boolean | undefined) => value === undefined ? undefined : value ? "yes" : "no";

/** Everything that can be set for one kind of model. Whether an item is held is not asked any more: what stands on the floor is a prop. An empty choice is Claude's. */
export function ModelOptions({ body, options, palette, motion, onChange }: { body?: string; options: Options; palette: Record<string, string>; motion?: Partial<Motion>; onChange: (options: Options) => void }) {
  const can = (OPTIONS_FOR[body ?? "humanoid"] ?? []).filter((k): boolean => k !== "held"), set = <K extends keyof Options>(k: K, v: Options[K] | undefined) => { const { [k]: _, ...rest } = options; onChange(v === undefined ? rest : { ...rest, [k]: v }); };
  const parts: Partial<Record<keyof Options, ReactNode>> = {
    weapon: <Choice label="Weapon" value={options.weapon} choices={WORDS.weapon.filter((w) => body !== "weapon" || w !== "unarmed").map((w) => [w, WEAPON_CHIPS[w]!] as const)} onChange={(v) => set("weapon", v as Options["weapon"])} />,
    shield: <Choice label="Shield" value={yesNo(options.shield)} choices={[["yes", "Yes"], ["no", "No"]]} onChange={(v) => set("shield", v === undefined ? undefined : v === "yes")} />,
    moves: <Choice label={say(OPTION_NAMES, "moves")} value={yesNo(options.moves)} choices={[["yes", "Yes"], ["no", "No"]]} onChange={(v) => set("moves", v === undefined ? undefined : v === "yes")} />,
    colors: <Swatches palette={palette} chosen={options.colors ?? []} most={3} onChange={(c) => set("colors", c.length ? c : undefined)} />,
    motion: <Movement value={options.motion} start={motion} onChange={(m) => set("motion", m)} />,
  };
  return <>{can.map((k) => <Fragment key={k}>{parts[k] ?? <Choice label={say(OPTION_NAMES, k)} value={options[k] as string | undefined} choices={words(k as keyof typeof WORDS)} onChange={(v) => set(k, v as never)} />}</Fragment>)}</>;
}

/** The choices in words, for the details of a finished model. */
export function describeOptions(o: Options) {
  const yes = (v: boolean) => v ? "yes" : "no";
  return Object.entries(o).map(([k, v]) => `${say(OPTION_NAMES, k)}: ${k === "colors" ? (v as string[]).map((c) => c.replaceAll("_", " ")).join(", ")
    : k === "motion" ? Object.entries(v as Motion).map(([w, n]) => `${w} ${n}`).join(", ") : typeof v === "boolean" ? yes(v) : k === "weapon" ? say(WEAPONS, v as string).toLowerCase() : say(OPTION_WORDS, v as string).toLowerCase()}`).join("; ");
}
