import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchColors, nearestDemo } from "../src/demos.ts";
import { clampTriangles, fromSlider, isItemKind, LIMITS, toSlider } from "../src/options.ts";
import { Cutout } from "./cutout.tsx";
import { Check, count, Facet, Icon, Room, roomStyle } from "./parts.tsx";
import { DEMO_ROOM } from "./rooms.ts";
import { parseCount, strip } from "./strip.ts";
import { Viewer, type Box } from "./viewer.ts";

type Props = { label?: string; value: number; body?: string; onChange: (triangles: number) => void };

/** The number itself, which can be typed. Only numbers in range get out. */
export function Count({ label = "Triangles", value, body, onChange }: Props) {
  const [typed, setTyped] = useState<string>(), text = typed ?? count(value);
  const type = (t: string) => { setTyped(t); const n = parseCount(t); if (n !== undefined && n === clampTriangles(n, body)) onChange(n); };
  const settle = () => { const n = typed === undefined ? undefined : parseCount(typed); if (n !== undefined) onChange(clampTriangles(n, body)); setTyped(undefined); };
  return (
    <label className="number"><Facet />
      <span className="typed"><span aria-hidden>{text || "0"}</span><input inputMode="numeric" aria-label={`${label}, exact number`} value={text} maxLength={9} onFocus={(e) => e.target.select()} onChange={(e) => type(e.target.value)} onBlur={settle}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } if (e.key === "Escape") setTyped(undefined); }} /></span>
      <Icon name="pencil" /></label>
  );
}

/** A slider whose track gets finer, like the model does. */
export function Slider({ label = "Triangles", value, body, onChange }: Props) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [low, high] = LIMITS[isItemKind(body) ? "item" : "character"], at = toSlider(value, body), h = 38;
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const d = useMemo(() => strip(w, h).map((t) => t.d).join(""), [w]), edge = 6 + (w - 12) * at / 100;
  return (
    <div className="slider">
      <div className="track" ref={box}>
        {w > 0 && <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden><path d={d} opacity=".35" /><path d={d} style={{ clipPath: `inset(0 ${w - edge}px 0 0)` }} /></svg>}
        <input type="range" aria-label={label} min={0} max={100} step={1} value={at} aria-valuetext={`${count(value)} triangles`} onChange={(e) => onChange(fromSlider(Number(e.target.value), body))} />
      </div>
      <div className="ends" aria-hidden><span>{count(low)}</span><span>{count(high)}</span></div>
    </div>
  );
}

export type DemoFigure = { body?: string; triangles: number };
/** Ready-made models at about the chosen level of detail, in the colors of the preset. `top` and `foot` stand in the same room. */
export function DemoStage({ figures, palette, color = DEMO_ROOM, layout, ends, top, foot }: {
  figures: DemoFigure[]; palette: Record<string, string>; color?: string; layout: (w: number, h: number) => Box[]; /** Shows the lowest and highest number beside it. */ ends?: boolean; top?: ReactNode; foot?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined), [edges, setEdges] = useState(true), [error, setError] = useState("");
  const demos = figures.map((f) => nearestDemo(f.body, f.triangles)), key = JSON.stringify(palette), colors = useMemo(() => matchColors(palette), [key]), urls = demos.map((d) => d.url).join();
  useEffect(() => { const x = viewer.current = new Viewer(canvas.current!, figures.length); x.layout = layout; return () => x.close(); }, []);
  const each = (go: (f: Viewer["figures"][number], i: number) => unknown) => viewer.current!.figures.map(go);
  useEffect(() => { each((f) => f.recolor(colors)); }, [colors]);
  useEffect(() => { each((f) => f.showEdges(edges)); }, [edges]);
  const shown = useRef<string[]>([]);
  useEffect(() => {
    const x = viewer.current!;
    setError("");
    demos.forEach((d, i) => { if (shown.current[i] !== d.url || !x.figures[i]!.root) { shown.current[i] = d.url; x.figures[i]!.load(d.url).catch(() => { if (viewer.current === x) setError("The demo could not be shown."); }); } });
  }, [urls]);
  const [low, high] = LIMITS[isItemKind(figures[0]!.body) ? "item" : "character"];
  return (
    <div className="stage demo" style={roomStyle(color)}>
      <Room color={color} />
      {ends && [low, high].map((n) => <span key={n} className={n === low ? "extreme low" : "extreme high"}><Cutout src={nearestDemo(figures[0]!.body, n).url} edges={edges} colors={colors} w={150} h={250} /></span>)}
      <canvas ref={canvas} tabIndex={0} aria-label={`Demo model with about ${count(demos[0]!.triangles)} triangles. Drag or use the arrow keys to turn it.`} />
      <div className="top">{top}<Check on={edges} onChange={setEdges}>Show edges</Check></div>
      {error && <p className="problem note" role="alert">{error}</p>}
      <div className="foot">{foot}</div>
    </div>
  );
}
