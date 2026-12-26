import { useEffect, useRef, useState } from "react";
import type { Model, Version } from "../src/library.ts";
import { clampTriangles, kindOf } from "../src/options.ts";
import { Painter, usePainting } from "./colors.tsx";
import { refreshNow, send, type Job, type State } from "./api.ts";
import { Confirm, count as number, Facet, Icon, Images, jobLive, jobModel, JobStatus, jobPicture, nameSize, plainImages, Select, useAction } from "./parts.tsx";
import { MAKING, roomColors } from "./rooms.ts";
import { describeOptions } from "./options.tsx";
import { FILES, TRASH } from "./system.ts";
import { Stage } from "./stage.tsx";
import { Count, Slider } from "./triangles.tsx";
import type { Held, Slot } from "./viewer.ts";
import { CHANGES, KIND_NAMES, minutes, say, WEAPONS } from "./words.ts";

export function ModelPage({ state, id }: { state: State; id: string }) {
  const model = state.models.find((m) => m.id === id), making = state.jobs.find((j) => j.id === id), seen = useRef(false);
  if (model || making) seen.current = true;
  useEffect(() => { if (seen.current && !model && !making) location.hash = "#/"; }, [model, making]);
  if (model) return <Finished state={state} model={model} />;
  if (making) return <Making job={making} held={state.held} name={making.description || "From images"} />;
  return <section className="empty"><p>This model is no longer in the library.</p><a className="button" href="#/">Back to the library</a></section>;
}

/** A model or a preset that is still being built: its newest build with every edge, and what is happening. */
export function Making({ job, held, name }: { job: Job; held?: string; name: string }) {
  const built = jobModel(job), live = jobLive(job), picture = built ? undefined : jobPicture(job), seen = useRef({ built, live: built ? live : undefined });
  // the half-finished model belongs to the build that comes next, so it gives way when that one is there
  if (seen.current.built !== built) seen.current = { built, live };
  const growing = !!live && live !== seen.current.live && (!built || job.step === "improving" || job.step === "building"), model = growing ? live : built;
  return (
    <div className="model">
      <Stage name={growing ? "The model so far" : built ? "The latest build" : "Loose triangles where the model will stand"} src={model ? [model] : []} color={MAKING} edges growth={{ kind: job.body, phase: job.step, running: job.status === "running", growing }}>
        <h1 className={name.length > 80 ? "name long longer" : "name long"}>{name}</h1>
        {picture && <img className="reference" src={picture} alt="Your reference" />}
      </Stage>
      <div className="side"><section className="big"><h2>Progress</h2><JobStatus job={job} held={held} list /></section>
        {name.length > 140 && <section><h2>Description</h2><p>{name}</p></section>}</div>
    </div>
  );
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
  const painting = usePainting(model, v), color = roomColors(state.models).get(model.id)!;
  return (
    <div className="model">
      <Stage name={model.name} color={color} cards weapon={attack} hold={{ weapon: shown(wish.weapon), shield: shown(wish.shield) }} paint={painting.paint} src={[`/files/models/${model.id}/${v.n}/character.glb`]}>
        <Title model={model} v={v} preset={preset?.name ?? model.preset} />
      </Stage>
      <div className="side">
        <section>
          {model.versions.length > 1 && (
            <div className="chips" role="group" aria-label="Versions">
              {model.versions.toReversed().map((x) => <button key={x.n} aria-pressed={x.n === v.n} onClick={() => setPicked(x.n)}>{x.n}{x.status === "draft" ? ", draft" : x.n === model.current ? ", current" : ""}</button>)}
            </div>
          )}
          {v.request && <p>Changed: {v.request}</p>}
          {v.problems.length > 0 ? <div className="problems"><strong>Problems that are left</strong><ul>{v.problems.map((p) => <li key={p}>{p}</li>)}</ul></div> : <p className="passed"><Icon name="check" />All checks passed</p>}
          <div className="row wide">
            {v.status === "draft" && <button className="main" disabled={act.busy} onClick={() => version("save")}>Save this version</button>}
            {v.status === "draft" && <button disabled={act.busy} onClick={() => setAsking("discard")}>Discard</button>}
            {v.status === "saved" && v.n !== model.current && <button className="main" disabled={act.busy} onClick={() => version("restore")}>Use this version</button>}
          </div>
          {act.error && <p className="problem" role="alert">{act.error}</p>}
        </section>
        <section>
          <h2>{job ? "Changing" : "Ask for a change"}</h2>
          {job ? <><p>{job.request || "From images"}</p><JobStatus job={job} held={state.held} /></> : <Change model={model} v={v} />}
        </section>
        {!job && <Painter model={model} v={v} painting={painting} />}
        {v.body === "humanoid" && !job && <Hold state={state} model={model} v={v} wish={wish} onChange={setWish} />}
        <Export state={state} model={model} v={v} />
        <section>
          <h2>Details</h2>
          <dl>
            <div className="tall"><dt>Description</dt><dd>{model.description || "From images"}</dd></div>
            {v.note && <div className="tall"><dt>Claude's note</dt><dd>{v.note}</dd></div>}
            {v.options && <div className="tall"><dt>Options</dt><dd>{describeOptions(v.options)}</dd></div>}
            {v.size && <div><dt>{v.body === "vehicle" ? "Length" : "Depth"}</dt><dd>{v.size[1].toFixed(2)} m</dd></div>}
            {v.size && <div><dt>Width</dt><dd>{v.size[0].toFixed(2)} m</dd></div>}
            <div><dt>{v.body === "weapon" ? "Length" : "Height"}</dt><dd>{v.height.toFixed(2)} m</dd></div>
            {v.moving && v.moving.length > 0 && <div className="tall"><dt>Moving parts</dt><dd>{v.moving.map((p) => p.name.replaceAll("_", " ")).join(", ")}</dd></div>}
            {v.drive && <div><dt>Speed of the wheels</dt><dd>{v.drive.toFixed(1)} m/s</dd></div>}
            {v.speeds && <><div><dt>Walking speed</dt><dd>{v.speeds.walk.toFixed(1)} m/s</dd></div><div><dt>Running speed</dt><dd>{v.speeds.run.toFixed(1)} m/s</dd></div></>}
            <div><dt>Made</dt><dd>{v.rounds} {v.rounds === 1 ? "build" : "builds"} in {minutes(v.seconds)}</dd></div>
            <div><dt>Date</dt><dd>{new Date(v.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</dd></div>
            <div><dt>Preset version</dt><dd>{model.presetVersion}</dd></div>
          </dl>
          <div className="row ends"><a href={`/files/models/${model.id}/${v.n}/character.blend`}>Download the Blender file</a><button className="link danger" onClick={() => setAsking("delete")}>Delete model</button></div>
        </section>
      </div>
      {asking === "delete" && <Confirm title={`Delete ${model.name}?`} action={`Move to ${TRASH}`} onClose={() => setAsking(undefined)} onDo={() => send("DELETE", path)}>
        <p>{model.versions.length === 1 ? "The model moves" : `The model and its ${model.versions.length} versions move`} to the {TRASH}.{job && " The change in progress is canceled."}</p></Confirm>}
      {asking === "discard" && <Confirm title={`Discard version ${v.n}?`} action={`Move to ${TRASH}`} onClose={() => setAsking(undefined)} onDo={async () => { await send("POST", `${path}/versions/${v.n}/discard`); await refreshNow(); }}>
        <p>{model.versions.length === 1 ? job ? "Finish or cancel the change first: it is the only version." : `It is the only version, so the whole model moves to the ${TRASH}.` : `It moves to the ${TRASH}. The other versions stay.`}</p></Confirm>}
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
    <Select stacked label={label} value={wish[slot] ?? ""} onChange={(v) => { const { [slot]: _, ...rest } = wish; onChange(v ? { ...rest, [slot]: v } : rest); }}>
      <option value="">As it is</option><option value="none">Nothing</option>
      {from.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </Select>
  );
  return (
    <section>
      <h2>Holds</h2>
      <div className="pair">{pick("weapon", "Right hand", hands)}{pick("shield", "Left arm", shields)}</div>
      {!hands.length && !shields.length && <p className="hint">Weapons, shields and items you make in this style can go into these hands. <a href={`#/new?preset=${model.preset}&kind=weapon`}>Make a weapon</a></p>}
      {error && <p className="problem" role="alert">{error}</p>}
      {(wish.weapon || wish.shield) && <div className="row wide"><button className="main" disabled={busy} onClick={make}>Make it a version</button><button onClick={() => onChange({})}>Put it back</button></div>}
      {(wish.weapon || wish.shield) && <p className="hint">You are only trying it on. The new version is built and checked without Claude, which takes a few seconds.</p>}
    </section>
  );
}

function Title({ model, v, preset }: { model: Model; v: Version; preset: string }) {
  const [editing, setEditing] = useState(false), [name, setName] = useState(""), [tags, setTags] = useState(""), { busy, error, run } = useAction();
  if (!editing) return (
    <>
      <h1 className="name" style={nameSize(model.name)}>{model.name}</h1>
      <p className="count-line big"><Facet />{number(v.triangles)} triangles</p>
      {v.target && <p>{number(v.target)} chosen</p>}
      <p>{say(KIND_NAMES, kindOf(v.body, v.held))} in the {preset} style{v.weapon && `, ${say(WEAPONS, v.weapon).toLowerCase()}`}{v.body === "item" && v.held && ", held in the hand"}{v.weaponNote && `. ${v.weaponNote}`}</p>
      {model.tags.length > 0 && <p>{model.tags.join(", ")}</p>}
      <button className="glass" onClick={() => { setName(model.name); setTags(model.tags.join(", ")); setEditing(true); }}>Edit name and tags</button>
    </>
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
  const [triangles, setTriangles] = useState<number>(), [counting, setCounting] = useState(false), start = triangles ?? v.target ?? v.triangles;
  const ask = () => run(() => send("POST", `/api/models/${model.id}/change`, { version: v.n, request, images: plainImages(images), ...(triangles && triangles !== v.target ? { triangles } : {}), requestId: requestId.current }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <div className="ask">
        <textarea rows={2} aria-label="What to change" value={request} placeholder={say(CHANGES, kindOf(v.body, v.held))} onChange={(e) => setRequest(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask(); }} />
        <div className="row"><Images quiet label="Images" images={images} onChange={setImages} />
          <button type="button" className="choose" aria-expanded={counting} onClick={() => setCounting(!counting)}><Icon name="triangle" />Triangles{triangles !== undefined && <span className="news">{number(triangles)}</span>}</button>
          <button className="go" disabled={busy || (!request.trim() && !images.length && (!triangles || triangles === v.target))}>Ask</button></div>
        {counting && <div className="triangles"><Count label="New number of triangles" value={clampTriangles(start, v.body)} body={v.body} onChange={setTriangles} /><Slider label="New number of triangles" value={clampTriangles(start, v.body)} body={v.body} onChange={setTriangles} /></div>}
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      <p className="hint">Makes a new version{model.versions.length > 1 ? ` from version ${v.n}` : ""}. This one stays.</p>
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
      <fieldset className="chips even"><legend className="hidden">Engine</legend>
        {state.engines.map((e) => <label key={e.id}><input type="radio" name="engine" checked={e.id === engine} onChange={() => setEngine(e.id)} /><span>{e.id === "generic" ? "GLB" : e.name}</span></label>)}
      </fieldset>
      {chosen && !chosen.tested && <p className="hint">This export has not been tried in {chosen.name} yet, so check it before you rely on it.</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row even"><button disabled={busy} onClick={() => make(false)}>{busy ? "Exporting" : "Download"}</button><button disabled={busy} onClick={() => make(true)}>Show in {FILES}</button></div>
    </section>
  );
}
