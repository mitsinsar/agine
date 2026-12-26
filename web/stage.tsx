import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cutout } from "./cutout.tsx";
import { Check, Icon, Room, roomStyle } from "./parts.tsx";
import { Viewer, type Box, type Held, type Paint, type Slot } from "./viewer.ts";
import { CLIPS, say } from "./words.ts";

/** The moment of each clip that shows best what it is. */
const MOMENT: Record<string, number> = { idle: 0, walk: .25, run: .3, still: 0 };
type Layout = (w: number, h: number) => (Box | undefined)[];
const one: Layout = (w, h) => w > 600 ? [{ x: w * .37, y: 40, w: w * .57, h: h - 40 - 176 }] : [{ x: w * .06, y: 236, w: w * .88, h: Math.max(160, h - 236 - (w > 480 ? 200 : 236)) }];

/** A room with one or more models in 3D and their clips. `children` stand on the wall, behind the models. */
export function Stage({ name, src, color, weapon, hold, paint, cards, edges: start = false, layout = one, tools, children }: {
  name: string; src: string[]; color: string; weapon?: string; hold?: Partial<Record<Slot, Held>>; /** Colors to show instead of those in the file. */ paint?: Paint; /** Shows each clip as a small picture. */ cards?: boolean; edges?: boolean; layout?: Layout; tools?: ReactNode; children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined), [hasGear, setHasGear] = useState(false);
  const [clips, setClips] = useState<string[]>([]), [clip, setClip] = useState("idle"), [gear, setGear] = useState(true), [edges, setEdges] = useState(start), [error, setError] = useState("");
  const many = src.length, all = JSON.stringify(src);
  useEffect(() => {
    const x = viewer.current = new Viewer(canvas.current!, many);
    x.together = many > 1;
    for (const f of x.figures) { f.play(clip); f.showEdges(edges); f.showGear(gear); }
    return () => x.close();
  }, [many]);
  useEffect(() => { viewer.current!.layout = layout; }, [layout, many]);
  useEffect(() => {
    setError("");
    const x = viewer.current!;
    void Promise.all(src.map((s, i) => x.figures[i]!.load(s))).then((found) => {
      if (viewer.current !== x || found.some((c) => !c)) return;
      setClips(found[0]!.filter((c) => found.every((f) => f!.includes(c)) || c.startsWith("attack_"))); setHasGear(x.figures.some((f) => f.hasGear));
    }, () => { if (viewer.current === x) setError("The model could not be shown. Its file may be missing."); });
  }, [all]);
  const wish = JSON.stringify(hold ?? {}), figures = () => viewer.current!.figures;
  useEffect(() => { Promise.all(figures().map((f) => f.hold(JSON.parse(wish)))).then(() => setHasGear(figures().some((f) => f.hasGear)), () => setError("What you chose could not be shown. Its file may be missing.")); }, [wish]);
  useEffect(() => { for (const f of figures()) f.repaint(paint); }, [paint, many]);
  const attacks = clips.filter((c) => c.startsWith("attack_")), own = weapon ? `attack_${weapon}` : attacks.length === 1 ? attacks[0] : "";
  const play = (c: string) => { setClip(c); for (const f of figures()) f.play(c); };
  const rest = attacks.filter((c) => c !== own), main = ["idle", "walk", "run", ...clips.filter((c) => !["idle", "walk", "run"].includes(c) && !rest.includes(c))].filter((c) => clips.includes(c));
  const others = own ? "Other attacks" : "Attacks";
  const more = rest.length > 0 && <label className="select"><select aria-label={others} value={rest.includes(clip) ? clip : ""} onChange={(e) => play(e.target.value)}><option value="" disabled>{others}</option>{rest.map((c) => <option key={c} value={c}>{say(CLIPS, c)}</option>)}</select><Icon name="down" /></label>;
  return (
    <div className="stage" style={roomStyle(color)}>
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
          {hasGear && <Check on={gear} onChange={(on) => { setGear(on); for (const f of figures()) f.showGear(on); }}>Weapon and shield</Check>}
          <Check on={edges} onChange={(on) => { setEdges(on); for (const f of figures()) f.showEdges(on); }}>Show edges</Check>
          {cards && more}
        </div>
      </div>
    </div>
  );
}
