import { useEffect, useRef, useState } from "react";
import type { Model, Version } from "../src/library.ts";
import { clampTriangles } from "../src/options.ts";
import { refreshNow, send, type State } from "./api.ts";
import { Confirm, count as number, Facet, Images, JobStatus, jobPicture, plainImages, useAction } from "./parts.tsx";
import { describeOptions } from "./options.tsx";
import { Stage } from "./stage.tsx";
import { Triangles } from "./triangles.tsx";
import type { Held, Slot } from "./viewer.ts";
import { KIND_NAMES, minutes, say, WEAPONS } from "./words.ts";

export function ModelPage({ state, id }: { state: State; id: string }) {
  const model = state.models.find((m) => m.id === id), making = state.jobs.find((j) => j.id === id), seen = useRef(false);
  if (model || making) seen.current = true;
  useEffect(() => { if (seen.current && !model && !making) location.hash = "#/"; }, [model, making]);
  if (model) return <Finished state={state} model={model} />;
  if (making) return (
    <div className="narrow">
      <h1>{making.description || "From images"}</h1>
      <JobStatus job={making} held={state.held} />
      {jobPicture(making) && <img className="preview" src={jobPicture(making)} alt={making.rounds.some((r) => !r.error) ? "The latest build" : "Your reference"} />}
    </div>
  );
  return <section className="empty"><p>This model is no longer in the library.</p><a className="button" href="#/">Back to the library</a></section>;
}

function Finished({ state, model }: { state: State; model: Model }) {
  const newest = model.versions.at(-1)!, [picked, setPicked] = useState<number>(), [asking, setAsking] = useState<"delete" | "discard">(), seen = useRef(model.versions.length);
  // a change that has just arrived is what the owner wants to see
  useEffect(() => { if (model.versions.length > seen.current) setPicked(newest.n); seen.current = model.versions.length; }, [model.versions.length]);
  const v = model.versions.find((x) => x.n === picked) ?? (newest.status === "draft" ? newest : model.versions.find((x) => x.n === model.current)!);
  const job = state.jobs.find((j) => j.modelId === model.id), path = `/api/models/${model.id}`, act = useAction();
  const version = (what: string) => act.run(async () => { await send("POST", `${path}/versions/${v.n}/${what}`); await refreshNow(); });
  const preset = state.presets.find((p) => p.slug === model.preset);
  const [wish, setWish] = useState<Wish>({});
  useEffect(() => setWish({}), [v.n]);
  const chosen = (id?: string) => state.models.find((m) => m.id === id), shown = (id?: string): Held => { const m = chosen(id); return m ? `/files/models/${m.id}/${m.current}/character.glb` : id === "none" ? "none" : undefined; };
  const attack = wish.weapon ? chosen(wish.weapon)?.weapon || (wish.weapon === "none" ? "unarmed" : "one_handed") : v.weapon;
  return (
    <div className="model">
      <Stage name={model.name} weapon={attack} hold={{ weapon: shown(wish.weapon), shield: shown(wish.shield) }} src={`/files/models/${model.id}/${v.n}/character.glb`} />
      <div className="side">
        <Title model={model} />
        <p className="hint">{say(KIND_NAMES, v.body)} in the {preset?.name ?? model.preset} style{v.weapon && `, ${say(WEAPONS, v.weapon).toLowerCase()}`}{v.body === "item" && (v.held ? ", held in the hand" : ", stands on the floor")}{v.weaponNote && `. ${v.weaponNote}`}</p>
        <p className="count-line"><Facet />{number(v.triangles)} triangles{v.target && <span className="hint"> of {number(v.target)} chosen</span>}</p>

        {model.versions.length > 1 && (
          <div className="versions" role="group" aria-label="Versions">
            {model.versions.map((x) => <button key={x.n} aria-pressed={x.n === v.n} onClick={() => setPicked(x.n)}>{x.n}{x.status === "draft" ? " draft" : x.n === model.current ? " current" : ""}</button>)}
          </div>
        )}
        {v.request && <p>Changed: {v.request}</p>}
        <div className="row">
          {v.status === "draft" && <button className="main" disabled={act.busy} onClick={() => version("save")}>Save</button>}
          {v.status === "draft" && <button disabled={act.busy} onClick={() => setAsking("discard")}>Discard</button>}
          {v.status === "saved" && v.n !== model.current && <button disabled={act.busy} onClick={() => version("restore")}>Use this version</button>}
        </div>
        {act.error && <p className="problem" role="alert">{act.error}</p>}
        {v.problems.length > 0 ? <div className="problems"><strong>Problems that are left</strong><ul>{v.problems.map((p) => <li key={p}>{p}</li>)}</ul></div> : <p>All checks passed.</p>}

        <section>
          <h2>Change</h2>
          {job ? <><p>{job.request || "From images"}</p><JobStatus job={job} held={state.held} /></> : <Change model={model} v={v} />}
        </section>
        {v.body === "humanoid" && !job && <Hold state={state} model={model} v={v} wish={wish} onChange={setWish} />}
        <Export state={state} model={model} v={v} />
        <details>
          <summary>Details</summary>
          <dl>
            <dt>Description</dt><dd>{model.description || "From images"}</dd>
            {v.note && <><dt>Claude's note</dt><dd>{v.note}</dd></>}
            {v.options && <><dt>Options</dt><dd>{describeOptions(v.options)}</dd></>}
            <dt>{v.body === "weapon" ? "Length" : "Height"}</dt><dd>{v.height.toFixed(2)} m</dd>
            {v.speeds && <><dt>Speed that fits the feet</dt><dd>walk {v.speeds.walk.toFixed(1)} m/s, run {v.speeds.run.toFixed(1)} m/s</dd></>}
            <dt>Made</dt><dd>{new Date(v.created).toLocaleString()}, {v.rounds} {v.rounds === 1 ? "build" : "builds"} in {minutes(v.seconds)}</dd>
            <dt>Preset version</dt><dd>{model.presetVersion}</dd>
          </dl>
          <a href={`/files/models/${model.id}/${v.n}/character.blend`}>Download the Blender file</a>
        </details>
        <button className="quiet danger" onClick={() => setAsking("delete")}>Delete model</button>
      </div>
      {asking === "delete" && <Confirm title={`Delete ${model.name}?`} action="Move to Trash" onClose={() => setAsking(undefined)} onDo={() => send("DELETE", path)}>
        <p>{model.versions.length === 1 ? "The model moves" : `The model and its ${model.versions.length} versions move`} to the Trash.{job && " The change in progress is canceled."}</p></Confirm>}
      {asking === "discard" && <Confirm title={`Discard version ${v.n}?`} action="Move to Trash" onClose={() => setAsking(undefined)} onDo={async () => { await send("POST", `${path}/versions/${v.n}/discard`); await refreshNow(); }}>
        <p>{model.versions.length === 1 ? job ? "Finish or cancel the change first: it is the only version." : "It is the only version, so the whole model moves to the Trash." : "It moves to the Trash. The other versions stay."}</p></Confirm>}
    </div>
  );
}

type Wish = Partial<Record<Slot, string>>;
/** Chooses gear from the library. The stage shows it at once; the button makes it a version. */
function Hold({ state, model, v, wish, onChange }: { state: State; model: Model; v: Version; wish: Wish; onChange: (wish: Wish) => void }) {
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  const things = state.models.filter((m) => m.preset === model.preset), current = (m: Model) => m.versions.find((x) => x.n === m.current)!;
  const hands = things.filter((m) => m.body === "weapon" || (m.body === "item" && current(m).held)), shields = things.filter((m) => m.body === "shield");
  const make = () => run(async () => { await send("POST", `/api/models/${model.id}/gear`, { version: v.n, ...wish, requestId: requestId.current }); requestId.current = crypto.randomUUID(); });
  const pick = (slot: Slot, label: string, from: Model[]) => (
    <label className="field">{label}
      <select value={wish[slot] ?? ""} onChange={(e) => { const { [slot]: _, ...rest } = wish; onChange(e.target.value ? { ...rest, [slot]: e.target.value } : rest); }}>
        <option value="">As it is</option><option value="none">Nothing</option>
        {from.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>
  );
  return (
    <section>
      <h2>Holds</h2>
      <div className="pair">{pick("weapon", "Right hand", hands)}{pick("shield", "Left arm", shields)}</div>
      {!hands.length && !shields.length && <p className="hint">Weapons, shields and items you make in this style can go into these hands. <a href={`#/new?preset=${model.preset}&kind=weapon`}>Make a weapon</a></p>}
      {error && <p className="problem" role="alert">{error}</p>}
      {(wish.weapon || wish.shield) && <div className="row"><button className="main" disabled={busy} onClick={make}>Make it a version</button><button onClick={() => onChange({})}>Put it back</button></div>}
      {(wish.weapon || wish.shield) && <p className="hint">You are only trying it on. The new version is built and checked without Claude, which takes a few seconds.</p>}
    </section>
  );
}

function Title({ model }: { model: Model }) {
  const [editing, setEditing] = useState(false), [name, setName] = useState(""), [tags, setTags] = useState(""), { busy, error, run } = useAction();
  if (!editing) return (
    <div className="title"><div><h1>{model.name}</h1>{model.tags.length > 0 && <p className="tags">{model.tags.join(", ")}</p>}</div>
      <button className="quiet" onClick={() => { setName(model.name); setTags(model.tags.join(", ")); setEditing(true); }}>Edit</button></div>
  );
  return (
    <form className="edit" onSubmit={(e) => { e.preventDefault(); void run(async () => { await send("PATCH", `/api/models/${model.id}`, { name, tags: tags.split(",") }); await refreshNow(); setEditing(false); }); }}>
      <label className="field">Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">Tags, separated by commas<input value={tags} onChange={(e) => setTags(e.target.value)} /></label>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row"><button className="main" disabled={busy || !name.trim()}>Save</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></div>
    </form>
  );
}

function Change({ model, v }: { model: Model; v: Version }) {
  const [request, setRequest] = useState(""), [images, setImages] = useState<string[]>([]), { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  const [triangles, setTriangles] = useState<number>(), start = triangles ?? v.target ?? v.triangles;
  const ask = () => run(() => send("POST", `/api/models/${model.id}/change`, { version: v.n, request, images: plainImages(images), ...(triangles && triangles !== v.target ? { triangles } : {}), requestId: requestId.current }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <label className="field"><span className="hidden">What to change</span>
        <textarea rows={2} value={request} placeholder={v.body === "humanoid" ? "Longer beard, smaller hammer" : v.body === "quadruped" ? "Bushier tail, darker back" : "Thicker, with a second gem"} onChange={(e) => setRequest(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask(); }} />
      </label>
      <Images images={images} onChange={setImages} />
      <details className="more"><summary>Triangles{triangles !== undefined && <span className="count">{triangles.toLocaleString("en")}</span>}</summary><Triangles label="New number" value={clampTriangles(start, v.body)} body={v.body} onChange={setTriangles} /></details>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row"><button disabled={busy || (!request.trim() && !images.length && (!triangles || triangles === v.target))}>Ask for this change</button>
        <span className="hint">Makes a new version{model.versions.length > 1 ? ` from version ${v.n}` : ""}. This one stays.</span></div>
    </form>
  );
}

function Export({ state, model, v }: { state: State; model: Model; v: Version }) {
  const [engine, setEngine] = useState(state.settings.engine), { busy, error, run } = useAction(), chosen = state.engines.find((e) => e.id === engine);
  const make = (show: boolean) => run(async () => {
    const { download } = await send<{ download: string }>("POST", `/api/models/${model.id}/versions/${v.n}/export`, { engine, show });
    if (!show) { const a = document.createElement("a"); a.href = download; a.download = ""; a.click(); }
  });
  return (
    <section>
      <h2>Export</h2>
      <label className="field"><span className="hidden">Engine</span>
        <select value={engine} onChange={(e) => setEngine(e.target.value)}>{state.engines.map((e) => <option key={e.id} value={e.id}>{e.name}{e.tested ? "" : " (untested)"}</option>)}</select>
      </label>
      {chosen && !chosen.tested && <p className="hint">This export has not been tried in {chosen.name} yet, so check it before you rely on it.</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row"><button disabled={busy} onClick={() => make(false)}>{busy ? "Exporting" : "Download"}</button><button disabled={busy} onClick={() => make(true)}>Show in Finder</button></div>
    </section>
  );
}
