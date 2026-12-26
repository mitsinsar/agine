import { useEffect, useRef, useState } from "react";
import type { Preset, PresetVersion } from "../src/presets.ts";
import { refreshNow, send, type Job, type State } from "./api.ts";
import { Confirm, Images, JobStatus, jobPicture, plainImages, useAction } from "./parts.tsx";
import { Choice, Movement } from "./options.tsx";
import { Stage } from "./stage.tsx";
import { Demo, Triangles } from "./triangles.tsx";
import { OPTION_NAMES, OPTION_WORDS, say } from "./words.ts";
import { DEFAULT_ITEM_TRIANGLES, WORDS, type PresetOptions } from "../src/options.ts";

const jobOf = (state: State, slug: string) => state.jobs.find((j) => (j.kind === "preset" || j.kind === "preset_change") && j.preset === slug);
/** A draft is replaced in place, so its address carries the time it was made. */
const sample = (slug: string, v: PresetVersion, which: "draft" | "approved", name: string, file: string) =>
  `/files/presets/${slug}/${which === "draft" ? "draft" : v.version}/${name}/${file}?${encodeURIComponent(v.created)}`;

export function PresetsPage({ state }: { state: State }) {
  const making = state.jobs.filter((j) => j.kind === "preset" && !state.presets.some((p) => p.slug === j.preset));
  return (
    <>
      <div className="top"><h1>Presets</h1><a className="button" href="#/new-preset">New preset</a></div>
      <ul className="grid">
        {making.map((j) => (
          <li className="tile making" key={j.id}>
            <a href={`#/preset/${j.preset}`}><span className="picture">{jobPicture(j) && <img src={jobPicture(j)} alt="" />}</span><strong>{j.presetName}</strong></a>
            <JobStatus job={j} held={state.held} />
          </li>
        ))}
        {state.presets.map((p) => {
          const which = p.approved ? "approved" : "draft", v = p[which]!, models = state.models.filter((m) => m.preset === p.slug).length;
          return (
            <li className="tile" key={p.slug}>
              <a href={`#/preset/${p.slug}`}>
                <span className="picture">{v.samples[0] && <img src={sample(p.slug, v, which, v.samples[0], "thumb.png")} alt="" loading="lazy" />}</span>
                <strong>{p.name}</strong>
                <span className="hint">{models} {models === 1 ? "model" : "models"}</span>
                <span className="badges">{jobOf(state, p.slug) && <span className="badge">Changing</span>}{p.draft && <span className="badge">Draft to review</span>}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

type Color = { name: string; value: string };
const LOOKS = ["head", "proportions", "shapes"] as const;

export function NewPresetPage() {
  const [name, setName] = useState(""), [description, setDescription] = useState(""), [images, setImages] = useState<string[]>([]);
  const [options, setOptions] = useState<PresetOptions>({}), [colors, setColors] = useState<Color[]>([]), [shown, setShown] = useState<"humanoid" | "item">("humanoid");
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID()), set = Object.entries(options).filter(([k, v]) => v !== undefined && !/triangles/i.test(k)).length + (colors.length ? 1 : 0);
  const triangles = options.triangles ?? 5000, itemTriangles = options.itemTriangles ?? DEFAULT_ITEM_TRIANGLES;
  const create = () => run(async () => {
    const job = await send<Job>("POST", "/api/presets", { name, description, images: plainImages(images), options: { ...options, triangles, itemTriangles, colors }, requestId: requestId.current });
    location.hash = `#/preset/${job.preset}`;
  });
  return (
    <form className="maker" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <div className="form">
        <h1>New preset</h1>
        <label className="field">Name<input autoFocus maxLength={60} value={name} placeholder="The name of your game" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Describe the style
          <textarea rows={5} value={description} placeholder="Gloomy pirates. Tall, thin people with small heads, sharp edges and faded sea colors" onChange={(e) => setDescription(e.target.value)} />
          <span className="hint">Proportions, shapes, colors, mood and how people move. Not who the characters are.</span>
        </label>
        <div className="field"><span>Reference images</span><Images images={images} onChange={setImages} /></div>
        <div onFocus={() => setShown("humanoid")}><Triangles label="Triangles for a character" value={triangles} onChange={(n) => { setShown("humanoid"); setOptions({ ...options, triangles: n }); }} /></div>
        <div onFocus={() => setShown("item")}><Triangles label="Triangles for a weapon or item" value={itemTriangles} body="item" onChange={(n) => { setShown("item"); setOptions({ ...options, itemTriangles: n }); }} /></div>
        <details className="more"><summary>More options{set > 0 && <span className="count">{set} set</span>}</summary>
          <p className="hint">Anything you leave on "Any" is up to Claude and your description.</p>
          {LOOKS.map((k) => <Choice key={k} label={say(OPTION_NAMES, k)} value={options[k]} choices={WORDS[k].map((w) => [w, say(OPTION_WORDS, w)] as const)} onChange={(v) => setOptions({ ...options, [k]: v })} />)}
          <Colors colors={colors} onChange={setColors} />
          <Movement value={options.motion} onChange={(motion) => setOptions({ ...options, motion })} />
        </details>
        {error && <p className="problem" role="alert">{error}</p>}
        <div className="row act"><button className="main" disabled={busy || !name.trim() || (!description.trim() && !images.length)}>{busy ? "Starting" : "Create"}</button>
          <span className="hint">You get two sample characters to judge the style by, and approve it when you like it.</span></div>
      </div>
      <Demo body={shown} triangles={shown === "item" ? itemTriangles : triangles} palette={Object.fromEntries(colors.map((c) => [c.name, c.value.replace("#", "")]))} />
    </form>
  );
}

function Colors({ colors, onChange }: { colors: Color[]; onChange: (colors: Color[]) => void }) {
  const set = (i: number, to: Partial<Color>) => onChange(colors.map((c, n) => n === i ? { ...c, ...to } : c));
  return (
    <fieldset className="choice"><legend>Your own colors <small>up to 8, used exactly as they are</small></legend>
      <div className="colors">
        {colors.map((c, i) => (
          <div key={i}><input type="color" aria-label={`Color ${i + 1}`} value={c.value} onChange={(e) => set(i, { value: e.target.value })} />
            <input aria-label={`Name of color ${i + 1}`} placeholder="What it is for, such as cloth" maxLength={30} value={c.name} onChange={(e) => set(i, { name: e.target.value })} />
            <button type="button" className="quiet" onClick={() => onChange(colors.filter((_, n) => n !== i))}>Remove</button></div>
        ))}
        {colors.length < 8 && <button type="button" onClick={() => onChange([...colors, { name: "", value: ["#2f6d7a", "#a2452f", "#d8cfa8", "#3b3f4a"][colors.length % 4]! }])}>Add a color</button>}
      </div>
    </fieldset>
  );
}

export function PresetPage({ state, slug }: { state: State; slug: string }) {
  const preset = state.presets.find((p) => p.slug === slug), job = jobOf(state, slug), seen = useRef(false);
  if (preset || job) seen.current = true;
  useEffect(() => { if (seen.current && !preset && !job) location.hash = "#/presets"; }, [preset, job]);
  if (preset) return <Finished state={state} preset={preset} job={job} />;
  if (job) return (
    <div className="narrow">
      <h1>{job.presetName}</h1>
      <JobStatus job={job} held={state.held} />
      {jobPicture(job) && <img className="preview" src={jobPicture(job)} alt={job.rounds.some((r) => !r.error) ? "The latest sample" : "Your reference"} />}
    </div>
  );
  return <section className="empty"><p>This preset does not exist any more.</p><a className="button" href="#/presets">Back to the presets</a></section>;
}

function Finished({ state, preset, job }: { state: State; preset: Preset; job?: Job }) {
  const [picked, setPicked] = useState<"draft" | "approved">(), [who, setWho] = useState(""), [asking, setAsking] = useState(false), act = useAction();
  const which = picked && preset[picked] ? picked : preset.draft ? "draft" : "approved", v = preset[which]!, shown = v.samples.includes(who) ? who : v.samples[0];
  const path = `/api/presets/${preset.slug}`;
  return (
    <div className="model">
      {shown ? (
        <Stage name={`The ${shown} sample`} src={sample(preset.slug, v, which, shown, "character.glb")}>
          <div className="controls" role="group" aria-label="Samples">{v.samples.map((s) => <button key={s} aria-pressed={s === shown} onClick={() => setWho(s)}>{s === "slim" ? "Slim sample" : "Stocky sample"}</button>)}</div>
        </Stage>
      ) : <p className="hint">This preset has no samples.</p>}
      <div className="side">
        <h1>{preset.name}</h1>
        {preset.draft && preset.approved && (
          <div className="versions" role="group" aria-label="Versions">
            <button aria-pressed={which === "approved"} onClick={() => setPicked("approved")}>{preset.approved.version} in use</button>
            <button aria-pressed={which === "draft"} onClick={() => setPicked("draft")}>{preset.draft.version} draft</button>
          </div>
        )}
        {v.request && <p>Changed: {v.request}</p>}
        {which === "draft" ? (
          <>
            <p>{preset.approved ? "New models use this version once you approve it. Models you already have stay as they are." : "Approve this style to make models with it."}</p>
            <div className="row">
              <button className="main" disabled={act.busy || !!job} onClick={() => act.run(async () => { await send("POST", `${path}/approve`); setPicked(undefined); await refreshNow(); })}>Approve</button>
              <button disabled={act.busy || !!job} onClick={() => setAsking(true)}>Discard</button>
            </div>
          </>
        ) : <div className="row"><a className="button main" href={`#/new?preset=${preset.slug}`}>New model in this style</a></div>}
        {act.error && <p className="problem" role="alert">{act.error}</p>}
        {v.problems.length > 0 && <div className="problems"><strong>Problems that are left</strong><ul>{v.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        <section>
          <h2>Style</h2>
          <ul className="swatches" aria-label="Colors">{Object.entries(v.palette).map(([name, hex]) => <li key={name} title={name.replaceAll("_", " ")} style={{ background: `#${hex}` }}><span className="hidden">{name.replaceAll("_", " ")}</span></li>)}</ul>
          <ul className="rules">{v.rules.map((r) => <li key={r}>{r}</li>)}</ul>
        </section>
        <section>
          <h2>Change</h2>
          {job ? <><p>{job.request || "From images"}</p><JobStatus job={job} held={state.held} /></> : <Change path={path} from={which} replaces={!!preset.draft} />}
        </section>
        <details>
          <summary>Details</summary>
          <dl>
            {v.description && <><dt>Description</dt><dd>{v.description}</dd></>}
            {v.note && <><dt>Claude's note</dt><dd>{v.note}</dd></>}
            <dt>Triangles for a character</dt><dd>{v.budget.toLocaleString("en")}</dd>
            <dt>Triangles for a weapon or item</dt><dd>{v.itemBudget.toLocaleString("en")}</dd>
            <dt>Movement</dt><dd>{Object.entries(v.motion).map(([k, x]) => `${k} ${x}`).join(", ") || "normal"}</dd>
          </dl>
        </details>
      </div>
      {asking && <Confirm title="Discard this draft?" action="Move to Trash" onClose={() => setAsking(false)} onDo={async () => { await send("POST", `${path}/discard`); await refreshNow(); }}>
        <p>{preset.approved ? `The draft moves to the Trash. Version ${preset.approved.version} stays in use.` : "It was never approved, so the whole preset moves to the Trash."}</p></Confirm>}
    </div>
  );
}

function Change({ path, from, replaces }: { path: string; from: "draft" | "approved"; replaces: boolean }) {
  const [request, setRequest] = useState(""), [images, setImages] = useState<string[]>([]), { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(() => send("POST", `${path}/change`, { request, from, images: plainImages(images), requestId: requestId.current })); }}>
      <label className="field"><span className="hidden">What to change</span><textarea rows={2} value={request} placeholder="Smaller heads, colder colors" onChange={(e) => setRequest(e.target.value)} /></label>
      <Images images={images} onChange={setImages} />
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row"><button disabled={busy || (!request.trim() && !images.length)}>Ask for this change</button><span className="hint">{replaces ? "Makes a new draft. The draft you have now moves to the Trash." : "Makes a draft for you to approve."}</span></div>
    </form>
  );
}
