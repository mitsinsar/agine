import { useRef, useState } from "react";
import { send, type Job, type State } from "./api.ts";
import { draft } from "./draft.ts";
import { Images, plainImages, Room, roomStyle, useAction } from "./parts.tsx";
import { FIRST_ROOM } from "./rooms.ts";

/** What someone sees before there is any model. */
export function FirstPage({ state }: { state: State }) {
  const preset = state.presets.find((p) => p.approved), [description, setDescription] = useState(""), [images, setImages] = useState<string[]>([]);
  const { busy, error, run } = useAction(), requestId = useRef(crypto.randomUUID());
  const create = () => run(async () => {
    const job = await send<Job>("POST", "/api/jobs", { preset: preset!.slug, description, images: plainImages(images), triangles: preset!.approved!.budget, requestId: requestId.current });
    location.hash = `#/model/${job.id}`;
  });
  return (
    <section className="first" style={roomStyle(FIRST_ROOM)}>
      <Room color={FIRST_ROOM} />
      <div className="cast" aria-hidden>{["goblin", "squire", "wolf"].map((n) => <span key={n}><img src={`/pictures/${n}.webp`} alt="" /></span>)}</div>
      <div className="say">
        <h1>Describe it.<br />It walks.</h1>
        <p>Characters arrive ready to walk, run and attack. Weapons and items fit into their hands.</p>
        {preset ? (
          <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <textarea rows={2} autoFocus aria-label="Describe the first model" placeholder="An old blacksmith with a huge hammer" value={description} onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} />
            {error && <p className="problem" role="alert">{error}</p>}
            <div className="row"><Images quiet label="Images" images={images} onChange={setImages} />
              <a className="button quiet" href="#/new" onClick={() => Object.assign(draft, { description, images })}>More options</a>
              <button className="main" disabled={busy || (!description.trim() && !images.length)}>{busy ? "Starting" : "Make the first model"}</button></div>
          </form>
        ) : <a className="button main" href="#/presets">Choose a style first</a>}
      </div>
    </section>
  );
}
