import { useEffect, useId, useMemo, useRef, useState } from "react";
import { matchColors, nearestDemo } from "../src/demos.ts";
import { clampTriangles, fromSlider, isItemKind, LIMITS, toSlider } from "../src/options.ts";
import { Facet } from "./parts.tsx";
import { Viewer } from "./viewer.ts";

const say = (n: number) => n.toLocaleString("en");

/** A slider with a number field for exact values. Whatever is typed, only numbers in range get out. */
export function Triangles({ label = "Triangles", value, body, onChange }: { label?: string; value: number; body?: string; onChange: (triangles: number) => void }) {
  const [typed, setTyped] = useState<string>(), id = useId(), [low, high] = LIMITS[isItemKind(body) ? "item" : "character"];
  const type = (text: string) => { setTyped(text); const n = Number(text); if (text.trim() && n === clampTriangles(n, body)) onChange(n); };
  const settle = () => { if (typed !== undefined && typed.trim()) onChange(clampTriangles(Number(typed), body)); setTyped(undefined); };
  return (
    <div className="triangles">
      <label htmlFor={id}><Facet />{label}</label>
      <input type="number" aria-label={`${label}, exact number`} min={low} max={high} value={typed ?? value} onChange={(e) => type(e.target.value)} onBlur={settle} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); settle(); } }} />
      <input id={id} type="range" min={0} max={100} step={1} value={toSlider(value, body)} aria-valuetext={`${say(value)} triangles`} onChange={(e) => { setTyped(undefined); onChange(fromSlider(Number(e.target.value), body)); }} />
      <span className="ends" aria-hidden><span>{say(low)}</span><span>{say(high)}</span></span>
    </div>
  );
}

/** A ready-made model at about this level of detail, in the colors of the preset. */
export function Demo({ body = "humanoid", triangles, palette }: { body?: string; triangles: number; palette: Record<string, string> }) {
  const canvas = useRef<HTMLCanvasElement>(null), viewer = useRef<Viewer>(undefined), [edges, setEdges] = useState(true), [error, setError] = useState("");
  const demo = nearestDemo(body, triangles), key = JSON.stringify(palette), colors = useMemo(() => matchColors(palette), [key]);
  useEffect(() => { const x = viewer.current = new Viewer(canvas.current!); return () => x.close(); }, []);
  useEffect(() => { viewer.current!.recolor(colors); }, [colors]);
  useEffect(() => { viewer.current!.showEdges(edges); }, [edges]);
  useEffect(() => { setError(""); viewer.current!.load(demo.url).catch(() => setError("The demo could not be shown.")); }, [demo.url]);
  return (
    <figure className="demo">
      <canvas ref={canvas} tabIndex={0} aria-label={`Demo model with about ${say(demo.triangles)} triangles. Drag or use the arrow keys to turn it.`} />
      <figcaption>
        {error ? <span className="problem" role="alert">{error}</span> : <span>Demo with about <strong>{say(demo.triangles)}</strong> triangles. Your model will look different.</span>}
        <label className="check"><input type="checkbox" checked={edges} onChange={(e) => setEdges(e.target.checked)} /> Show edges</label>
      </figcaption>
    </figure>
  );
}
