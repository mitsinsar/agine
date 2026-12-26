import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PHASE_WORDS, phaseList, type Phase } from "../src/phases.ts";
import { send, shrink, type Job } from "./api.ts";
import { ink, tones } from "./rooms.ts";
import { BODIES, say } from "./words.ts";

/** Runs an action, shows that it is busy, and keeps the message if it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return { busy, error, run, setError };
}

const ICONS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4.5 4.5", down: "m6 9 6 6 6-6", check: "m5 12.5 4.5 4.5L19 7.5", plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6 6 18", menu: "M4 6h16M4 12h16M4 18h16",
  pencil: "M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19zM14.5 6.5l3 3", image: "M20 11v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7M18 3v6M15 6h6M4 17l4.5-4.5L16 20M9 9h.01", triangle: "M12 4.5 21 20H3z", undo: "M9 6 4.5 10.5 9 15M5 10.5h9a5 5 0 0 1 0 10h-3",
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden><path d={ICONS[name]} /></svg>;
export const Logo = () => <svg className="logo" viewBox="0 0 28 28" aria-hidden><path fill="#ff9a7a" d="M14 1 1 27l13-8z" /><path fill="#f2603a" d="m14 1 13 26-13-8z" /><path fill="#b53a1c" d="m1 27 13-8 13 8z" /></svg>;
/** The mark beside every number of triangles. */
export const Facet = () => <svg className="facet" viewBox="0 0 11 10" aria-hidden><path d="M5.5 0 11 10H0z" /></svg>;
export const count = (n: number) => n.toLocaleString("en");

/** Colors for whatever stands in this room. */
export const roomStyle = (color: string) => ({ "--room": color, "--ink": ink(color) }) as CSSProperties;
/** The flat walls and floor that every model stands in. */
export function Room({ color }: { color: string }) {
  const [left, right, floor, corner] = tones(color);
  return (
    <svg className="room" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path fill={left} d="M0 0H100V100H0z" /><path fill={right} d="M62 0H100V72L46 66z" /><path fill={floor} d="M0 76 46 66 70 100H0z" /><path fill={corner} d="M46 66 100 72V100H70z" />
    </svg>
  );
}

/** A big name gets smaller when it is long, so that it still fits beside the model. */
export const nameSize = (name: string) => ({ "--longest": Math.max(4, ...name.split(/\s+/).map((w) => w.length)), "--much": Math.max(1, name.length / 22) }) as CSSProperties;

export function Select({ label, value, stacked, onChange, children }: { label: string; value: string; stacked?: boolean; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className={stacked ? "select stacked" : "select"}><span>{label}</span>
      <select value={value} style={{ "--label": `${label.length}ch` } as CSSProperties} onChange={(e) => onChange(e.target.value)}>{children}</select><Icon name="down" /></label>
  );
}
export const Check = ({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) =>
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{children}</label>;

/** Choosing or dropping reference images. `label` is what the empty box says. */
export function Images({ images, label = "Choose images or drop them here, up to 6", quiet, onChange }: { images: string[]; label?: string; quiet?: boolean; onChange: (images: string[]) => void }) {
  const [over, setOver] = useState(false), [error, setError] = useState(""), input = useRef<HTMLInputElement>(null);
  const add = async (files: Iterable<File>) => {
    setError("");
    try {
      const added = await Promise.all([...files].map(shrink));
      if (images.length + added.length > 6) setError("Only the first 6 images are used.");
      onChange([...images, ...added].slice(0, 6));
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className={`images${quiet ? " quiet" : ""}${over ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }}>
      {images.map((src, i) => (
        <span className="picked" key={src.slice(-60) + i}>
          <img src={src} alt={`Reference ${i + 1}`} />
          <button type="button" aria-label={`Remove reference ${i + 1}`} onClick={() => onChange(images.filter((_, n) => n !== i))}><Icon name="close" /></button>
        </span>
      ))}
      {images.length < 6 && <button type="button" className="choose" onClick={() => input.current!.click()}><Icon name="image" />{images.length ? "Add more" : label}</button>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = ""; }} />
      {error && <p className="problem">{error}</p>}
    </div>
  );
}

export const plainImages = (images: string[]) => images.map((i) => i.slice(i.indexOf(",") + 1));

export function Confirm({ title, children, action, onDo, onClose }: { title: string; children: ReactNode; action: string; onDo: () => Promise<unknown>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), { busy, error, run } = useAction();
  useEffect(() => { dialog.current!.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose}>
      <h2>{title}</h2>
      {children}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row end">
        <button onClick={() => dialog.current!.close()}>Keep it</button>
        <button className="danger" disabled={busy} onClick={() => run(async () => { await onDo(); dialog.current?.close(); })}>{action}</button>
      </div>
    </dialog>
  );
}

const WORDS: Record<string, string> = {
  queued: "Waiting for its turn", paused: "Paused", interrupted: "Stopped before it was finished", failed: "It did not work", needs_body: "Needs another body",
};

export function jobPicture(job: Job) {
  const n = job.rounds.findLast((r) => !r.error)?.n;
  return n || job.images.length ? `/files/jobs/${job.id}?${n ?? 0}` : undefined;
}

/** The newest build in 3D, once there is one. */
export function jobModel(job: Job) {
  const n = job.rounds.findLast((r) => !r.error)?.n;
  return n ? `/files/jobs/${job.id}/character.glb?${n}` : undefined;
}
/** What Claude has written so far, in 3D, before it is built. */
export const jobLive = (job: Job) => job.live === undefined ? undefined : `/files/jobs/${job.id}/live.glb?${job.live}`;
/** Which build the work is for: while one is looked at, no new one has begun. */
function buildsOf(job: Job) {
  const most = job.maxBuilds ?? 6;
  return { most, now: Math.min(most, job.rounds.length + (job.status === "running" && (job.step !== "checking" || !job.rounds.length) ? 1 : 0)) };
}
/** One triangle for each build it may use. */
export function Builds({ job }: { job: Job }) {
  const { most, now } = buildsOf(job);
  return <span className="builds" role="img" aria-label={`Build ${now} of at most ${most}`}>{Array.from({ length: most }, (_, i) => <svg key={i} className={i < now ? "on" : ""} viewBox="0 0 11 10"><path d="M5.5 0 11 10H0z" /></svg>)}</span>;
}

/** Minutes and seconds since a moment, so a long phase does not look stuck. */
function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [since]);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="clock">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

/** A small triangle that folds open again and again. */
const Folding = () => <svg className="folding" viewBox="0 0 24 21" aria-hidden><path d="M12 0 18 10.5H6z" /><path d="M6 10.5h12L12 21z" /><path d="M6 10.5 12 21H0z" /><path d="M18 10.5 24 21H12z" /></svg>;

const ABOUT: Partial<Record<Phase, string>> = {
  reading: "Your words, the style and an example", thinking: "How it should look. This can take a few minutes", writing: "One part after the other", building: "Blender puts it together and measures it", checking: "Looking at the result from all sides", improving: "Changing what is not right yet",
};
/** What is done, what goes on and what comes. */
function Phases({ job }: { job: Job }) {
  return (
    <ol className="phases">
      {phaseList(job.step, job.rounds.length).map(({ phase, state }) => (
        <li key={phase} className={state} aria-current={state === "now" ? "step" : undefined}>
          {state === "now" ? <Folding /> : <Facet />}
          <span>{PHASE_WORDS[phase]}{state === "done" && <span className="hidden">, done</span>}{state === "next" && phase === "improving" && ", if needed"}{state === "next" && phase === "building" && job.rounds.length > 0 && " again"}</span>
          {state === "now" && job.stepSince && <Clock since={job.stepSince} />}
          {state === "now" && <small>{ABOUT[phase]}</small>}
        </li>
      ))}
    </ol>
  );
}

/** What a job is doing, and the buttons that make sense right now. */
export function JobStatus({ job, held, list }: { job: Job; held?: string; /** Shows every phase, not only the one that goes on. */ list?: boolean }) {
  const { busy, error, run } = useAction(), go = (body = {}) => run(() => send("POST", `/api/jobs/${job.id}/continue`, body));
  const [asking, setAsking] = useState(false), end = () => send("DELETE", `/api/jobs/${job.id}`), word = job.status === "running" || job.status === "queued" ? "Cancel" : "Remove";
  const running = job.status === "running", last = job.rounds.at(-1), builds = buildsOf(job), now = running && job.step ? PHASE_WORDS[job.step] : running ? "Starting" : WORDS[job.status];
  return (
    <div className="job">
      {!list && <Builds job={job} />}
      {/* only the word is read out, not the clock */}
      <p className={running ? "step on" : "step"}>{running && !list && <Folding />}<span aria-live="polite" className={list && running ? "hidden" : undefined}>{now}</span>{running && !list && job.stepSince && <Clock since={job.stepSince} />}</p>
      {list && running && <Phases job={job} />}
      {list && <p className="tally"><Builds job={job} /><span aria-hidden>{builds.now ? `Build ${builds.now} of at most ${builds.most}` : "No build yet"}</span>{running && job.began && <span className="total"><Clock since={job.began} /> in total</span>}</p>}
      {job.message && <p>{job.message}</p>}
      {job.status === "queued" && held && <p className="hint">Another job is paused. Continue or cancel that one first.</p>}
      {running && last && <p className="hint last">{last.error ? "The last one did not build." : last.failed.length ? `Last build: ${last.failed.length} ${last.failed.length === 1 ? "problem" : "problems"} to fix.` : "The last build passed every check."}</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row">
        {["paused", "interrupted", "failed"].includes(job.status) && <button className="main" disabled={busy} onClick={() => go()}>{job.status === "failed" ? "Try again" : "Continue"}</button>}
        {job.status === "needs_body" && (job.bodies ?? ["humanoid"]).map((body) => <button key={body} disabled={busy} onClick={() => go({ body })}>Make it {say(BODIES, body).toLowerCase()}</button>)}
        {["paused", "interrupted", "failed"].includes(job.status) && job.bestRound && <button disabled={busy} onClick={() => run(() => send("POST", `/api/jobs/${job.id}/keep`))}>Keep the latest build</button>}
        <button className="stop" disabled={busy} onClick={() => job.bestRound ? setAsking(true) : run(end)}>{word}</button>
      </div>
      {asking && <Confirm title={word === "Cancel" ? "Cancel this job?" : "Remove this job?"} action={word === "Cancel" ? "Cancel the job" : "Remove it"} onClose={() => setAsking(false)} onDo={end}>
        <p>What it has built so far is not kept.</p></Confirm>}
    </div>
  );
}
