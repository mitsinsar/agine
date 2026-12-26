import { useEffect, useRef, useState, type ReactNode } from "react";
import { Viewer } from "./viewer.ts";
import { CLIPS, say } from "./words.ts";

/** A character in 3D with its clips. `children` go above the clips. */
export function Stage({ name, src, weapon, children }: { name: string; src: string; weapon?: string; children?: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined), [hasGear, setHasGear] = useState(false);
  const [clips, setClips] = useState<string[]>([]), [clip, setClip] = useState("idle"), [gear, setGear] = useState(true), [edges, setEdges] = useState(false), [error, setError] = useState("");
  useEffect(() => { const x = viewer.current = new Viewer(canvas.current!); return () => x.close(); }, []);
  useEffect(() => {
    setError("");
    viewer.current!.load(src).then((c) => { if (c) { setClips(c); setHasGear(viewer.current!.hasGear); } }, () => setError("The model could not be shown. Its file may be missing."));
  }, [src]);
  const attacks = clips.filter((c) => c.startsWith("attack_")), own = weapon ? `attack_${weapon}` : attacks.length === 1 ? attacks[0] : "";
  const play = (c: string) => { setClip(c); viewer.current!.play(c); };
  const rest = attacks.filter((c) => c !== own), main = ["idle", "walk", "run", ...clips.filter((c) => !["idle", "walk", "run"].includes(c) && !rest.includes(c))].filter((c) => clips.includes(c));
  const others = own ? "Other attacks" : "Attacks";
  return (
    <div className="stage">
      <canvas ref={canvas} tabIndex={0} aria-label={`${name} in 3D. Drag or use the arrow keys to turn, hold Command and scroll to zoom.`} />
      {error && <p className="problem" role="alert">{error}</p>}
      {children}
      <div className="controls">
        {main.map((c) => <button key={c} aria-pressed={clip === c} onClick={() => play(c)}>{c === own ? "Attack" : say(CLIPS, c)}</button>)}
        {rest.length > 0 && <select aria-label={others} value={rest.includes(clip) ? clip : ""} onChange={(e) => play(e.target.value)}><option value="" disabled>{others}</option>{rest.map((c) => <option key={c} value={c}>{say(CLIPS, c)}</option>)}</select>}
        <button aria-pressed={clip === "still"} onClick={() => play("still")}>Still</button>
        {hasGear && <label className="check"><input type="checkbox" checked={gear} onChange={(e) => { setGear(e.target.checked); viewer.current!.showGear(e.target.checked); }} /> Weapon and shield</label>}
        <label className="check"><input type="checkbox" checked={edges} onChange={(e) => { setEdges(e.target.checked); viewer.current!.showEdges(e.target.checked); }} /> Show edges</label>
      </div>
    </div>
  );
}
