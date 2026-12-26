import { useRef, useState } from "react";
import { send, type Job, type State } from "./api.ts";
import { Images, plainImages, useAction } from "./parts.tsx";
import { BODIES, say } from "./words.ts";

const last = { preset: "" };

export function NewPage({ state }: { state: State }) {
  const ready = state.presets.filter((p) => p.approved);
  const wanted = new URLSearchParams(location.hash.split("?")[1]).get("preset") ?? last.preset;
  const [preset, setPreset] = useState(ready.some((p) => p.slug === wanted) ? wanted : ready[0]?.slug ?? "");
  const [description, setDescription] = useState(""), [images, setImages] = useState<string[]>([]), [wish, setWish] = useState("");
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  const chosen = ready.find((p) => p.slug === preset), bodies = chosen?.approved!.bodies ?? [], body = bodies.includes(wish) ? wish : "", waiting = state.jobs.filter((j) => j.status === "running" || j.status === "queued").length;
  const create = () => run(async () => {
    last.preset = preset;
    const job = await send<Job>("POST", "/api/jobs", { preset, description, images: plainImages(images), ...(body ? { body } : {}), requestId: requestId.current });
    location.hash = `#/model/${job.id}`;
  });
  return (
    <form className="narrow" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <h1>New model</h1>
      <label className="field">Preset
        <select value={preset} onChange={(e) => setPreset(e.target.value)}>{ready.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
      </label>
      <label className="field">Describe the character
        <textarea rows={4} autoFocus value={description} placeholder="An old blacksmith with a huge hammer" onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void create(); }} />
        <span className="hint">The preset takes care of the style, so say only who it is and what it looks like.</span>
      </label>
      <div className="field"><span>Reference images</span><Images images={images} onChange={setImages} /></div>
      <label className="field">Body
        <select value={body} onChange={(e) => setWish(e.target.value)}><option value="">Let Claude pick</option>{bodies.map((b) => <option key={b} value={b}>{say(BODIES, b)}</option>)}</select>
      </label>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row"><button className="main" disabled={busy || !preset || (!description.trim() && !images.length)}>{busy ? "Starting" : "Create"}</button>
        <span className="hint">{waiting ? `Starts after ${waiting} other ${waiting === 1 ? "job" : "jobs"}.` : "Usually 3 to 5 minutes. You can leave this page."}</span></div>
    </form>
  );
}
