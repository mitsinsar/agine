import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Phase } from "../src/phases.ts";
import { Cutout } from "./cutout.tsx";
import { makeGather, modeOf } from "./gather.ts";
import { Check, Icon, Room, roomStyle } from "./parts.tsx";
import { Viewer, type Box, type Held, type Paint, type Slot } from "./viewer.ts";
import { CLIPS, say } from "./words.ts";

/** The moment of each clip that shows best what it is. */
const MOMENT: Record<string, number> = { idle: 0, walk: .25, run: .3, still: 0, open: .99, drive: .06, spin: .06, sway: .25, aim: .25 };
const FIRST = ["idle", "walk", "run", "drive", "spin", "sway", "aim"];
type Layout = (w: number, h: number) => (Box | undefined)[];
const one: Layout = (w, h) => w > 600 ? [{ x: w * .37, y: 40, w: w * .57, h: h - 40 - 176 }] : [{ x: w * .06, y: 236, w: w * .88, h: Math.max(160, h - 236 - (w > 480 ? 200 : 236)) }];

/** A model that is still being made: loose triangles stand in for it, and each newer one takes its place gently. */
export type Growth = { kind?: string; phase?: Phase; running: boolean; /** What is shown is a half-finished one. */ growing?: boolean };

function gatherIn(x: Viewer, kind: string | undefined, here: () => boolean) {
  return makeGather(kind).then((g) => { if (here()) x.figures[0]!.wait(g); else g.close(); }, () => { /* the page works without them */ });
}

/** Only the loose triangles, for a place where nothing can be turned. */
export function Loose({ kind, phase, running }: Growth) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined);
  useEffect(() => {
    const x = viewer.current = new Viewer(canvas.current!);
    x.layout = (w, h) => [{ x: w * .08, y: h * .06, w: w * .84, h: h * .84 }];
    void gatherIn(x, kind, () => viewer.current === x);
    return () => { viewer.current = undefined; x.close(); };
  }, [kind]);
  useEffect(() => { viewer.current!.figures[0]!.behave(modeOf(phase, running)); }, [phase, running, kind]);
  return <canvas className="loose" ref={canvas} aria-hidden />;
}

/** On a phone the room of a model in the making is lower, so that the progress below it can be seen. */
const low: Layout = (w, h) => w > 600 ? one(w, h) : [{ x: w * .06, y: 116, w: w * .88, h: Math.max(160, h - 116 - 156) }];

/** A room with one or more models in 3D and their clips. `children` stand on the wall, behind the models. */
export function Stage({ name, src, color, weapon, hold, paint, cards, edges: start = false, tools, growth, layout = growth ? low : one, children }: {
  name: string; src: string[]; color: string; weapon?: string; hold?: Partial<Record<Slot, Held>>; /** Colors to show instead of those in the file. */ paint?: Paint; /** Shows each clip as a small picture. */ cards?: boolean; edges?: boolean; layout?: Layout; tools?: ReactNode; growth?: Growth; children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined), gathered = useRef<Promise<void>>(undefined), [hasGear, setHasGear] = useState(false);
  const [clips, setClips] = useState<string[]>([]), [clip, setClip] = useState("idle"), [gear, setGear] = useState(true), [edges, setEdges] = useState(start), [error, setError] = useState("");
  const many = Math.max(1, src.length), all = JSON.stringify(src);
  useEffect(() => {
    const x = viewer.current = new Viewer(canvas.current!, many);
    x.together = many > 1;
    for (const f of x.figures) { f.play(clip); f.showEdges(edges); f.showGear(gear); }
    if (growth) gathered.current = gatherIn(x, growth.kind, () => viewer.current === x);
    return () => { viewer.current = undefined; x.close(); };
  }, [many]);
  useEffect(() => { if (growth) viewer.current!.figures[0]!.behave(modeOf(growth.phase, growth.running)); }, [growth?.phase, growth?.running]);
  useEffect(() => { viewer.current!.layout = layout; }, [layout, many]);
  useEffect(() => {
    setError("");
    const x = viewer.current!;
    // a half-finished model is measured by the loose triangles, so they come first
    void Promise.resolve(growth?.growing ? gathered.current : undefined).then(() => viewer.current === x ? Promise.all(src.map((s, i) => x.figures[i]!.load(s, { gently: !!growth, growing: growth?.growing }))) : []).then((found) => {
      if (viewer.current !== x || !found.length || found.some((c) => !c)) return;
      // what has no legs starts with what it does all the time, if there is such a thing
      if (!growth?.growing && !found[0]!.includes("idle")) { const first = ["drive", "spin", "sway"].find((c) => found[0]!.includes(c)) ?? "still"; setClip(first); for (const f of x.figures) f.play(first); }
      setClips(found[0]!.filter((c) => found.every((f) => f!.includes(c)) || c.startsWith("attack_"))); setHasGear(x.figures.some((f) => f.hasGear));
    }, () => { if (viewer.current === x && !growth?.growing) setError("The model could not be shown. Its file may be missing."); });
  }, [all]);
  const wish = JSON.stringify(hold ?? {}), figures = () => viewer.current!.figures;
  useEffect(() => { Promise.all(figures().map((f) => f.hold(JSON.parse(wish)))).then(() => setHasGear(figures().some((f) => f.hasGear)), () => setError("What you chose could not be shown. Its file may be missing.")); }, [wish]);
  useEffect(() => { for (const f of figures()) f.repaint(paint); }, [paint, many]);
  const attacks = clips.filter((c) => c.startsWith("attack_")), own = weapon ? `attack_${weapon}` : attacks.length === 1 ? attacks[0] : "";
  const play = (c: string) => { setClip(c); for (const f of figures()) f.play(c); };
  const rest = attacks.filter((c) => c !== own), main = [...FIRST, ...clips.filter((c) => !FIRST.includes(c) && !rest.includes(c))].filter((c) => clips.includes(c));
  const others = own ? "Other attacks" : "Attacks";
  const more = rest.length > 0 && <label className="select"><select aria-label={others} value={rest.includes(clip) ? clip : ""} onChange={(e) => play(e.target.value)}><option value="" disabled>{others}</option>{rest.map((c) => <option key={c} value={c}>{say(CLIPS, c)}</option>)}</select><Icon name="down" /></label>;
  return (
    <div className={growth ? "stage making" : "stage"} style={roomStyle(color)}>
      <Room color={color} />
      <div className="wall">{children}</div>
      <canvas ref={canvas} tabIndex={0} aria-label={`${name} in 3D. Drag or use the arrow keys to turn, hold Command and scroll to zoom.`} />
      {error && <p className="problem note" role="alert">{error}</p>}
      <div className={cards ? "dock" : "dock plain"}>
        {tools}
        {clips.length > 0 && <div className={cards ? "clips cards" : "clips"} role="group" aria-label="Animation">
          {[...main, "still"].map((c) => <button key={c} aria-pressed={clip === c} onClick={() => play(c)}>
            {cards && <Cutout src={src[0]!} clip={c} at={MOMENT[c] ?? .45} shadow={false} w={76} h={84} />}{c === "still" ? "Still" : c === own ? "Attack" : say(CLIPS, c)}</button>)}
          {!cards && more}
        </div>}
        <div className="switches">
          {hasGear && !growth?.growing && <Check on={gear} onChange={(on) => { setGear(on); for (const f of figures()) f.showGear(on); }}>Weapon and shield</Check>}
          {src.length > 0 && <Check on={edges} onChange={(on) => { setEdges(on); for (const f of figures()) f.showEdges(on); }}>Show edges</Check>}
          {cards && more}
        </div>
      </div>
    </div>
  );
}
