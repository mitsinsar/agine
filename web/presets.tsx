import { useCallback, useEffect, useRef, useState } from "react";
import type { Preset, PresetVersion } from "../src/presets.ts";
import { refreshNow, send, type Job, type State } from "./api.ts";
import { Cutout } from "./cutout.tsx";
import { Making } from "./model.tsx";
import { Confirm, count, Facet, Icon, Images, JobStatus, nameSize, plainImages, Room, roomStyle, useAction } from "./parts.tsx";
import { PRESET_ROOM, presetRoom } from "./rooms.ts";
import { Choice, Movement, PaletteStrip } from "./options.tsx";
import { TRASH } from "./system.ts";
import { Stage } from "./stage.tsx";
import { Count, DemoStage, Slider } from "./triangles.tsx";
import { OPTION_NAMES, OPTION_WORDS, say } from "./words.ts";
import { DEFAULT_ITEM_TRIANGLES, WORDS, type PresetOptions } from "../src/options.ts";

const jobOf = (state: State, slug: string) => state.jobs.find((j) => (j.kind === "preset" || j.kind === "preset_change") && j.preset === slug);
/** A draft is replaced in place, so its address carries the time it was made. */
const sample = (slug: string, v: PresetVersion, which: "draft" | "approved", name: string, file: string) =>
  `/files/presets/${slug}/${which === "draft" ? "draft" : v.version}/${name}/${file}?${encodeURIComponent(v.created)}`;

const look = (v: PresetVersion) => v.rules[0]?.split(/(?<=[.!?])\s/)[0]?.replace(/\.$/, "");

export function PresetsPage({ state }: { state: State }) {
  const making = state.jobs.filter((j) => j.kind === "preset" && !state.presets.some((p) => p.slug === j.preset));
  return (
    <div className="page">
      <div className="top"><h1>Presets</h1><a className="button" href="#/new-preset">New preset</a></div>
      <ul className="presets">
        {state.presets.map((p) => {
          const which = p.approved ? "approved" : "draft", v = p[which]!, models = state.models.filter((m) => m.preset === p.slug).length, color = presetRoom(p.slug), job = jobOf(state, p.slug);
          const news = [job && (job.status === "running" ? "Changing" : job.status === "queued" ? "Change waiting" : "Change stopped"), p.draft && "Draft to review"].filter(Boolean).join(", ");
          return (
            <li className="preset" key={p.slug} style={roomStyle(color)}>
              <a href={`#/preset/${p.slug}`}>
                <Room color={color} />
                <span className="about"><strong className="name" style={nameSize(p.name)}>{p.name}</strong>{look(v) && <span>{look(v)}</span>}<span>{models} {models === 1 ? "model" : "models"}</span>{news && <span className="glass">{news}</span>}</span>
                <span className="pals">{v.samples.map((s) => <Cutout key={s} src={sample(p.slug, v, which, s, "character.glb")} w={300} h={440} instead={sample(p.slug, v, which, s, "thumb.png")} />)}</span>
                <PaletteStrip palette={v.palette} />
              </a>
            </li>
          );
        })}
        {making.map((j) => <li className="preset making" key={j.id}><a href={`#/preset/${j.preset}`}><strong className="name" style={nameSize(j.presetName ?? "")}>{j.presetName}</strong><span>{j.description || "From images"}</span></a><JobStatus job={j} held={state.held} /></li>)}
      </ul>
    </div>
  );
}

type Color = { name: string; value: string };
const LOOKS = ["head", "proportions", "shapes"] as const;

export function NewPresetPage() {
  const [name, setName] = useState(""), [description, setDescription] = useState(""), [images, setImages] = useState<string[]>([]);
  const [options, setOptions] = useState<PresetOptions>({}), [colors, setColors] = useState<Color[]>([]);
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
        <Images images={images} onChange={setImages} />
        <details className="more"><summary>More options{set > 0 && <span className="news">{set} set</span>}<Icon name="down" /></summary>
          <div className="options">
          <p className="hint">Anything you leave on "Any" is up to Claude and your description.</p>
          {LOOKS.map((k) => <Choice key={k} label={say(OPTION_NAMES, k)} value={options[k]} choices={WORDS[k].map((w) => [w, say(OPTION_WORDS, w)] as const)} onChange={(v) => setOptions({ ...options, [k]: v })} />)}
          <Colors colors={colors} onChange={setColors} />
          <Movement value={options.motion} onChange={(motion) => setOptions({ ...options, motion })} />
          </div>
        </details>
        <div className="act">
          {error && <p className="problem" role="alert">{error}</p>}
          <button className="main" disabled={busy || !name.trim() || (!description.trim() && !images.length)}>{busy ? "Starting" : "Create"}</button>
          <span className="hint">You get two sample characters to judge the style by, and approve it when you like it.</span></div>
      </div>
      <DemoStage figures={[{ body: "humanoid", triangles }, { body: "item", triangles: itemTriangles }]} color={PRESET_ROOM} layout={sideBySide} palette={Object.fromEntries(colors.map((c) => [c.name, c.value.replace("#", "")]))}
        foot={<><Amount title="A character" value={triangles} onChange={(n) => setOptions({ ...options, triangles: n })} /><Amount title="A weapon or item" body="item" value={itemTriangles} onChange={(n) => setOptions({ ...options, itemTriangles: n })} /></>} />
    </form>
  );
}

const sideBySide = (w: number, h: number) => [{ x: w * .06, y: 56, w: w * .5, h: h - 56 - 250 }, { x: w * .6, y: 56 + (h - 306) * .55, w: w * .32, h: (h - 306) * .45 }];
const Amount = ({ title, ...number }: { title: string; value: number; body?: string; onChange: (n: number) => void }) =>
  <div className="amount"><p>{title}</p><Count label={`Triangles for ${title.toLowerCase()}`} {...number} /><Slider label={`Triangles for ${title.toLowerCase()}`} {...number} /></div>;

function Colors({ colors, onChange }: { colors: Color[]; onChange: (colors: Color[]) => void }) {
  const set = (i: number, to: Partial<Color>) => onChange(colors.map((c, n) => n === i ? { ...c, ...to } : c));
  return (
    <div className="choice" role="group" aria-label="Your own colors, up to 8, used exactly as they are"><span>Your colors</span>
      <div className="colors">
        {colors.map((c, i) => (
          <span key={i}><input type="color" aria-label={`Color ${i + 1}`} value={c.value} onChange={(e) => set(i, { value: e.target.value })} />
            <input aria-label={`Name of color ${i + 1}`} placeholder="Used for" maxLength={30} value={c.name} onChange={(e) => set(i, { name: e.target.value })} />
            <button type="button" aria-label={`Remove color ${i + 1}`} onClick={() => onChange(colors.filter((_, n) => n !== i))}><Icon name="close" /></button></span>
        ))}
        {colors.length < 8 && <button type="button" className="add" onClick={() => onChange([...colors, { name: "", value: ["#2f6d7a", "#a2452f", "#d8cfa8", "#3b3f4a"][colors.length % 4]! }])}><Icon name="plus" />Add a color</button>}
        {colors.length > 0 && <p className="hint">Say what each is for, such as cloth. They are used exactly as they are.</p>}
      </div>
    </div>
  );
}

export function PresetPage({ state, slug }: { state: State; slug: string }) {
  const preset = state.presets.find((p) => p.slug === slug), job = jobOf(state, slug), seen = useRef(false);
  if (preset || job) seen.current = true;
  useEffect(() => { if (seen.current && !preset && !job) location.hash = "#/presets"; }, [preset, job]);
  if (preset) return <Finished state={state} preset={preset} job={job} />;
  if (job) return <Making job={job} held={state.held} name={job.presetName ?? slug} />;
  return <section className="empty"><p>This preset does not exist any more.</p><a className="button" href="#/presets">Back to the presets</a></section>;
}

function Finished({ state, preset, job }: { state: State; preset: Preset; job?: Job }) {
  const [picked, setPicked] = useState<"draft" | "approved">(), [who, setWho] = useState(""), [asking, setAsking] = useState(false), act = useAction();
  const which = picked && preset[picked] ? picked : preset.draft ? "draft" : "approved", v = preset[which]!, shown = v.samples.includes(who) ? who : "";
  const path = `/api/presets/${preset.slug}`, color = presetRoom(preset.slug), sources = v.samples.map((s) => sample(preset.slug, v, which, s, "character.glb")), at = v.samples.indexOf(shown);
  const layout = useCallback((w: number, h: number) => {
    const y = w > 760 ? 150 : 110, tall = h - y - (w > 760 ? 110 : w > 480 ? 170 : 226), all = v.samples.length;
    return v.samples.map((_, i) => shown ? i === at ? { x: w * .2, y, w: w * .6, h: tall } : undefined : { x: w * (.08 + .86 / all * i), y, w: w * .86 / all, h: tall });
  }, [shown, at, v.samples.length]);
  return (
    <div className="model">
      {sources.length ? (
        <Stage name={shown ? `The ${shown} sample` : "The samples"} src={sources} color={color} layout={layout}
          tools={sources.length > 1 && <div className="clips" role="group" aria-label="Samples">{["", ...v.samples].map((s) => <button key={s} aria-pressed={s === shown} onClick={() => setWho(s)}>{!s ? "Both samples" : s === "slim" ? "Slim" : "Stocky"}</button>)}</div>}>
          <h1 className="name huge" style={nameSize(preset.name)}>{preset.name}</h1>
        </Stage>
      ) : <div className="stage" style={roomStyle(color)}><Room color={color} /><div className="wall"><h1 className="name huge" style={nameSize(preset.name)}>{preset.name}</h1><p>This preset has no samples.</p></div></div>}
      <div className="side">
        <section>
        {preset.draft && preset.approved && (
          <div className="chips" role="group" aria-label="Versions">
            <button aria-pressed={which === "draft"} onClick={() => setPicked("draft")}>{preset.draft.version}, draft</button>
            <button aria-pressed={which === "approved"} onClick={() => setPicked("approved")}>{preset.approved.version}, in use</button>
          </div>
        )}
        {v.request && <p>Changed: {v.request}</p>}
        {which === "draft" ? (
          <>
            <p>{preset.approved ? "New models use this style once you approve it. Models you already have stay as they are." : "Approve this style to make models with it."}</p>
            <div className="row wide">
              <button className="main" disabled={act.busy || !!job} onClick={() => act.run(async () => { await send("POST", `${path}/approve`); setPicked(undefined); await refreshNow(); })}>Approve this style</button>
              <button disabled={act.busy || !!job} onClick={() => setAsking(true)}>Discard</button>
            </div>
          </>
        ) : <div className="row wide"><a className="button main" href={`#/new?preset=${preset.slug}`}>New model in this style</a></div>}
        {act.error && <p className="problem" role="alert">{act.error}</p>}
        {v.problems.length > 0 && <div className="problems"><strong>Problems that are left</strong><ul>{v.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        </section>
        <section><h2>Colors</h2><PaletteStrip palette={v.palette} /></section>
        <section><h2>Rules</h2><ul className="rules">{v.rules.map((r) => <li key={r}><Facet /><span>{r}</span></li>)}</ul></section>
        <section>
          <h2>{job ? "Changing" : "Ask for a change"}</h2>
          {job ? <><p>{job.request || "From images"}</p><JobStatus job={job} held={state.held} /></> : <Change path={path} from={which} replaces={!!preset.draft} />}
        </section>
        <section>
          <h2>Details</h2>
          <dl>
            {v.description && <div className="tall"><dt>Description</dt><dd>{v.description}</dd></div>}
            {v.note && <div className="tall"><dt>Claude's note</dt><dd>{v.note}</dd></div>}
            <div><dt>Triangles</dt><dd>{count(v.budget)} a character, {count(v.itemBudget)} an item</dd></div>
            <div><dt>Movement</dt><dd>{Object.entries(v.motion).map(([k, x]) => `${k} ${x}`).join(", ") || "normal"}</dd></div>
          </dl>
        </section>
      </div>
      {asking && <Confirm title="Discard this draft?" action={`Move to ${TRASH}`} onClose={() => setAsking(false)} onDo={async () => { await send("POST", `${path}/discard`); await refreshNow(); }}>
        <p>{preset.approved ? `The draft moves to the ${TRASH}. Version ${preset.approved.version} stays in use.` : `It was never approved, so the whole preset moves to the ${TRASH}.`}</p></Confirm>}
    </div>
  );
}

function Change({ path, from, replaces }: { path: string; from: "draft" | "approved"; replaces: boolean }) {
  const [request, setRequest] = useState(""), [images, setImages] = useState<string[]>([]), { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(() => send("POST", `${path}/change`, { request, from, images: plainImages(images), requestId: requestId.current })); }}>
      <div className="ask"><textarea rows={2} aria-label="What to change" value={request} placeholder="Smaller heads, colder colors" onChange={(e) => setRequest(e.target.value)} />
        <div className="row"><Images quiet label="Images" images={images} onChange={setImages} /><button className="go" disabled={busy || (!request.trim() && !images.length)}>Ask</button></div></div>
      {error && <p className="problem" role="alert">{error}</p>}
      <p className="hint">{replaces ? `Makes a new draft. The draft you have now moves to the ${TRASH}.` : "Makes a draft for you to approve."}</p>
    </form>
  );
}
