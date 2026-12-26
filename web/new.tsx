import { useRef, useState } from "react";
import { isItemKind, OPTIONS_FOR, type Options } from "../src/options.ts";
import { send, type Job, type State } from "./api.ts";
import { Choice, ModelOptions } from "./options.tsx";
import { Images, plainImages, useAction } from "./parts.tsx";
import { Demo, Triangles } from "./triangles.tsx";
import { KINDS } from "./words.ts";

const last = { preset: "", kind: "character" as string };

export function NewPage({ state }: { state: State }) {
  const ready = state.presets.filter((p) => p.approved), asked = new URLSearchParams(location.hash.split("?")[1]);
  const wanted = asked.get("preset") ?? last.preset;
  const [preset, setPreset] = useState(ready.some((p) => p.slug === wanted) ? wanted : ready[0]?.slug ?? ""), [kindId, setKind] = useState(asked.get("kind") ?? last.kind);
  const [description, setDescription] = useState(""), [images, setImages] = useState<string[]>([]), [options, setOptions] = useState<Options>({}), [human, setHuman] = useState(false);
  const [numbers, setNumbers] = useState<{ character?: number; item?: number }>({});            // empty until the owner moves the slider
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  const chosen = ready.find((p) => p.slug === preset)?.approved, kinds = KINDS.filter((k) => k.body !== "quadruped" || chosen?.bodies.includes("quadruped"));
  const kind = kinds.find((k) => k.id === kindId) ?? kinds[0]!, body = kind.body ?? (human ? "humanoid" : undefined), range = isItemKind(body) ? "item" : "character";
  const triangles = numbers[range] ?? (range === "item" ? chosen?.itemBudget : chosen?.budget) ?? 0, palette = chosen?.palette ?? {};
  // what another kind or preset does not have is left out, but comes back when the owner switches back
  const can = OPTIONS_FOR[body ?? "humanoid"] ?? [], fits = Object.fromEntries(Object.entries(options).filter(([k, v]) => can.includes(k as keyof Options) && !(k === "weapon" && body === "weapon" && v === "unarmed"))) as Options;
  if (fits.colors) { const known = fits.colors.filter((c) => c in palette); if (known.length) fits.colors = known; else delete fits.colors; }
  const set = Object.keys(fits).length + (human && kind.id === "character" ? 1 : 0), waiting = state.jobs.filter((j) => j.status === "running" || j.status === "queued").length;
  const create = () => run(async () => {
    Object.assign(last, { preset, kind: kind.id });
    const job = await send<Job>("POST", "/api/jobs", { preset, description, images: plainImages(images), ...(body ? { body } : {}), triangles, options: fits, requestId: requestId.current });
    location.hash = `#/model/${job.id}`;
  });
  return (
    <form className="maker" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <div className="form">
        <h1>New model</h1>
        <fieldset className="kinds"><legend className="hidden">What to make</legend>
          {kinds.map((k) => <label key={k.id}><input type="radio" name="kind" checked={k.id === kind.id} onChange={() => setKind(k.id)} /><span>{k.name}</span></label>)}
        </fieldset>
        <label className="field">Preset
          <select value={preset} onChange={(e) => setPreset(e.target.value)}>{ready.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
        </label>
        <label className="field">{kind.ask}
          <textarea rows={4} autoFocus value={description} placeholder={kind.example} onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void create(); }} />
          <span className="hint">The preset takes care of the style, so say only what it is and what it looks like.</span>
        </label>
        <div className="field"><span>Reference images</span><Images images={images} onChange={setImages} /></div>
        <Triangles value={triangles} body={body} onChange={(n) => setNumbers({ ...numbers, [range]: n })} />
        <details className="more"><summary>More options{set > 0 && <span className="count">{set} set</span>}</summary>
          <p className="hint">Anything you leave on "Any" is up to Claude and your description.</p>
          {kind.id === "character" && <Choice label="Body" value={human ? "human" : ""} any="Let Claude decide" choices={[["human", "Always human-shaped"]]} onChange={(v) => setHuman(!!v)} />}
          <ModelOptions body={body} options={fits} palette={palette} motion={chosen?.motion} onChange={(o) => setOptions({ ...Object.fromEntries(Object.entries(options).filter(([k]) => !can.includes(k as keyof Options))), ...o })} />
        </details>
        {error && <p className="problem" role="alert">{error}</p>}
        <div className="row act"><button className="main" disabled={busy || !preset || (!description.trim() && !images.length)}>{busy ? "Starting" : "Create"}</button>
          <span className="hint">{waiting ? `Starts after ${waiting} other ${waiting === 1 ? "job" : "jobs"}.` : "It takes a few minutes. You can leave this page."}</span></div>
      </div>
      <Demo body={body} triangles={triangles} palette={palette} />
    </form>
  );
}
