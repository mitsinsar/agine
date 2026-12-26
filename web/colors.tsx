import { useEffect, useMemo, useRef, useState } from "react";
import { sameColors, type Colors, type Part, type Used } from "../src/colors.ts";
import type { Model, Version } from "../src/library.ts";
import { send } from "./api.ts";
import { Icon, useAction } from "./parts.tsx";
import type { Paint } from "./viewer.ts";

type Info = { palette: Record<string, string>; parts: Used[] };
const TITLES: Record<Part, string> = { body: "Body", weapon: "Weapon", shield: "Shield", item: "" };
const plain = (name: string) => { const t = name.replaceAll("_", " "); return t[0]!.toUpperCase() + t.slice(1); };

/** What the owner is trying out. The stage shows it at once; saving makes it a version. */
export function usePainting(model: Model, v: Version) {
  const [info, setInfo] = useState<Info>(), [mine, setMine] = useState<Colors>(), [lit, setLit] = useState<Paint["lit"]>();
  useEffect(() => {
    let here = true;
    setMine(undefined); setLit(undefined);
    send<Info>("GET", `/api/models/${model.id}/versions/${v.n}/colors`).then((i) => { if (here) setInfo(i); }, () => { if (here) setInfo(undefined); });
    return () => { here = false; };
  }, [model.id, v.n]);
  const saved = JSON.stringify(v.colors ?? {}), colors = useMemo<Colors>(() => mine ?? JSON.parse(saved), [mine, saved]);
  const paint = useMemo<Paint | undefined>(() => info && { palette: info.palette, colors, ...(lit ? { lit } : {}) }, [info, colors, lit]);
  return { info, colors, setMine, setLit, paint };
}

export function Painter({ model, v, painting: { info, colors, setMine, setLit } }: { model: Model; v: Version; painting: ReturnType<typeof usePainting> }) {
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  // hidden while a new version is made, so nothing may stay pointed out
  useEffect(() => () => setLit(undefined), []);
  if (!info) return null;
  const changed = !sameColors(colors, v.colors), painted = !sameColors(colors, {});
  const set = (part: Part, name: string, hex?: string) => {
    const { [name]: _, ...rest } = colors[part] ?? {}, value = hex?.slice(1).toUpperCase();
    setMine({ ...colors, [part]: value && value !== info.palette[name]!.toUpperCase() ? { ...rest, [name]: value } : rest });
  };
  const save = () => run(async () => { await send("POST", `/api/models/${model.id}/versions/${v.n}/colors`, { colors, requestId: requestId.current }); requestId.current = crypto.randomUUID(); });
  return (
    <section>
      <h2>Colors</h2>
      {info.parts.map(({ part, colors: names }) => (
        <div key={part} className="paints" role="group" aria-label={`${TITLES[part] || "Model"} colors`}>
          {info.parts.length > 1 && <h3>{TITLES[part]}</h3>}
          {names.map((name) => { const own = colors[part]?.[name], point = { onPointerEnter: () => setLit({ part, name }), onPointerLeave: () => setLit(undefined) }; return (
            <div key={name} className="paint" {...point}>
              {/* the color shows as it will be while it is being picked */}
              <label><input type="color" value={`#${(own ?? info.palette[name]!).toLowerCase()}`} onPointerDown={() => setLit(undefined)} onChange={(e) => { setLit(undefined); set(part, name, e.target.value); }} /><span>{plain(name)}</span></label>
              {own && <button title="Back to the original color" aria-label={`${plain(name)}: back to the original color`} onClick={() => set(part, name)}><Icon name="undo" /></button>}
            </div>
          ); })}
        </div>
      ))}
      {error && <p className="problem" role="alert">{error}</p>}
      {(changed || painted) && <div className="row wide">
        {changed && <button className="main" disabled={busy} onClick={save}>Save colors</button>}
        {changed && <button disabled={busy} onClick={() => setMine(undefined)}>Undo</button>}
        {painted && <button disabled={busy} onClick={() => setMine({})}>Original colors</button>}
      </div>}
      <p className="hint">{changed ? "Saving makes a new version, which takes a few seconds. This one stays." : "Point at a color to see where it is, click it to change it."}</p>
    </section>
  );
}
