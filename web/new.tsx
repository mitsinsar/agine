import { useEffect, useRef, useState, type CSSProperties } from "react";
import { OPTIONS_FOR, rangeOf, USUAL_PACE, usualTriangles, type Options, type Pace } from "../src/options.ts";
import { send, type Job, type State } from "./api.ts";
import { draft } from "./draft.ts";
import { Choice, ModelOptions } from "./options.tsx";
import { Icon, Images, plainImages, Select, useAction } from "./parts.tsx";
import { Count, DemoStage, Slider } from "./triangles.tsx";
import { GROUPS, KINDS } from "./words.ts";

const last = { preset: "", kind: "character" as string, pace: USUAL_PACE };
const PACE: [Pace, string, string][] = [
  ["quick", "Quick", "Good for most models"],
  ["careful", "Careful", "More polish, about twice the time and usage"],
];

export function NewPage({ state }: { state: State }) {
  const ready = state.presets.filter((p) => p.approved), asked = new URLSearchParams(location.hash.split("?")[1]);
  const wanted = asked.get("preset") ?? last.preset;
  const [preset, setPreset] = useState(ready.some((p) => p.slug === wanted) ? wanted : ready[0]?.slug ?? ""), [kindId, setKind] = useState(asked.get("kind") ?? last.kind);
  const [description, setDescription] = useState(draft.description), [images, setImages] = useState(draft.images), [options, setOptions] = useState<Options>({}), [human, setHuman] = useState(false), [pace, setPace] = useState(last.pace);
  const [numbers, setNumbers] = useState<Partial<Record<string, number>>>({});            // empty until the owner moves the slider
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  useEffect(() => { Object.assign(draft, { description: "", images: [] }); }, []);
  const chosen = ready.find((p) => p.slug === preset)?.approved, kinds = KINDS.filter((k) => k.body !== "quadruped" || chosen?.bodies.includes("quadruped"));
  const kind = kinds.find((k) => k.id === kindId) ?? kinds[0]!, body = kind.body ?? (human ? "humanoid" : undefined), range = rangeOf(body);
  const triangles = numbers[range] ?? (chosen ? usualTriangles(body, chosen) : 0), palette = chosen?.palette ?? {};
  // what another kind or preset does not have is left out, but comes back when the owner switches back
  const can = (OPTIONS_FOR[body ?? "humanoid"] ?? []).filter((k): boolean => k !== "held"), fits = Object.fromEntries(Object.entries(options).filter(([k, v]) => can.includes(k as keyof Options) && !(k === "weapon" && body === "weapon" && v === "unarmed"))) as Options;
  if (fits.colors) { const known = fits.colors.filter((c) => c in palette); if (known.length) fits.colors = known; else delete fits.colors; }
  const set = Object.keys(fits).length + (human && kind.id === "character" ? 1 : 0), waiting = state.jobs.filter((j) => j.status === "running" || j.status === "queued").length;
  const create = () => run(async () => {
    Object.assign(last, { preset, kind: kind.id, pace });
    const job = await send<Job>("POST", "/api/jobs", { preset, description, images: plainImages(images), ...(body ? { body } : {}), triangles, options: fits, pace, requestId: requestId.current });
    location.hash = `#/model/${job.id}`;
  });
  const number = { value: triangles, body, onChange: (n: number) => setNumbers({ ...numbers, [range]: n }) };
  return (
    <form className="maker" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <div className="form">
        <h1>New model</h1>
        <div className="kinds" role="radiogroup" aria-label="What to make">
          {GROUPS.map((g) => { const mine = kinds.filter((k) => k.group === g.id); return (
            <div key={g.id} role="group" aria-labelledby={`kinds-${g.id}`} className={g.id} style={{ "--n": mine.length } as CSSProperties}><span className="group" id={`kinds-${g.id}`}>{g.name}</span>
              {mine.map((k) => <label key={k.id}><input type="radio" name="kind" checked={k.id === kind.id} aria-describedby="kind-hint" onChange={() => setKind(k.id)} /><span><img src={`/pictures/kind-${k.id}.webp`} alt="" />{k.name}</span></label>)}
            </div>); })}
          <p className="hint" id="kind-hint">{kind.hint}</p>
        </div>
        <label className="field">{kind.ask}
          <textarea rows={3} autoFocus value={description} placeholder={kind.example} onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void create(); }} />
          <span className="hint">The preset takes care of the style, so say only what it is and what it looks like.</span>
        </label>
        <div className="pair">
          <Select label="Preset" value={preset} onChange={setPreset}>{ready.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</Select>
          <Images images={images} label="Images, up to 6" onChange={setImages} />
        </div>
        <div className="pace" role="radiogroup" aria-label="How carefully to make it">
          {PACE.map(([id, name, hint]) => <label key={id}><input type="radio" name="pace" checked={pace === id} onChange={() => setPace(id)} /><span><b>{name}</b><small>{hint}</small></span></label>)}
        </div>
        <details className="more"><summary>More options{set > 0 && <span className="news">{set} set</span>}<Icon name="down" /></summary>
          <div className="options">
            <p className="hint">Anything you leave on "Any" is up to Claude and your description.</p>
            {kind.id === "character" && <Choice label="Body" value={human ? "human" : ""} any="Let Claude decide" choices={[["human", "Always human-shaped"]]} onChange={(v) => setHuman(!!v)} />}
            <ModelOptions body={body} options={fits} palette={palette} motion={chosen?.motion} onChange={(o) => setOptions({ ...Object.fromEntries(Object.entries(options).filter(([k]) => !can.includes(k as keyof Options))), ...o })} />
          </div>
        </details>
        <div className="act">
          {error && <p className="problem" role="alert">{error}</p>}
          <button className="main" disabled={busy || !preset || (!description.trim() && !images.length)}>{busy ? "Starting" : "Create"}</button>
          <span className="hint">{waiting ? `Starts after ${waiting} other ${waiting === 1 ? "job" : "jobs"}.` : "Takes a few minutes. You can leave this page."}</span></div>
      </div>
      <DemoStage figures={[{ body, triangles }]} palette={palette} ends layout={place}
        top={<div><Count {...number} /><p>A demo at this triangle count.<br />Your model will look different.</p></div>}
        foot={<Slider {...number} />} />
    </form>
  );
}
const place = (w: number, h: number) => w > 620 ? [{ x: w * .2, y: 130, w: w * .6, h: h - 130 - 150 }] : [{ x: w * .1, y: 70, w: w * .8, h: h - 70 - 110 }];
