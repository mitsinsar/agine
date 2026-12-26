import { useEffect, useRef, useState, type ReactNode } from "react";
import { send, shrink, type Job } from "./api.ts";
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

export function Images({ images, onChange }: { images: string[]; onChange: (images: string[]) => void }) {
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
    <div className={over ? "images over" : "images"}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }}>
      {images.map((src, i) => (
        <span className="picked" key={src.slice(-60) + i}>
          <img src={src} alt={`Reference ${i + 1}`} />
          <button type="button" aria-label={`Remove reference ${i + 1}`} onClick={() => onChange(images.filter((_, n) => n !== i))}>×</button>
        </span>
      ))}
      {images.length < 6 && <button type="button" className="quiet" onClick={() => input.current!.click()}>{images.length ? "Add more" : "Choose images"}</button>}
      {!images.length && <span className="hint">or drop them here, up to 6</span>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = ""; }} />
      {error && <p className="problem">{error}</p>}
    </div>
  );
}
/** The mark beside every number of triangles. */
export const Facet = () => <svg className="facet" viewBox="0 0 12 11" aria-hidden><path d="M6 0 0 11h6z" /><path d="M6 0v11h6z" /></svg>;
export const count = (n: number) => n.toLocaleString("en");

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

/** Appears after a minute, so a long step does not look stuck. */
function Elapsed({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, []);
  const minutes = since ? Math.floor((now - since) / 60_000) : 0;
  return minutes > 0 && <span className="hint">, {minutes} {minutes === 1 ? "minute" : "minutes"} so far</span>;
}

/** What a job is doing, and the buttons that make sense right now. */
export function JobStatus({ job, held }: { job: Job; held?: string }) {
  const { busy, error, run } = useAction(), go = (body = {}) => run(() => send("POST", `/api/jobs/${job.id}/continue`, body));
  const [asking, setAsking] = useState(false), end = () => send("DELETE", `/api/jobs/${job.id}`), word = job.status === "running" || job.status === "queued" ? "Cancel" : "Remove";
  const running = job.status === "running", last = job.rounds.at(-1);
  return (
    <div className="job">
      <p className="step" aria-live="polite">{running && <span className="spinner" aria-hidden />}{running ? job.step ?? "Starting" : WORDS[job.status]}{running && <Elapsed since={job.stepSince} />}</p>
      {job.message && <p>{job.message}</p>}
      {job.status === "queued" && held && <p className="hint">Another job is paused. Continue or cancel that one first.</p>}
      {running && last && <p className="hint">{job.rounds.length} of at most {job.maxBuilds ?? 6} builds. {last.error ? "The last one did not build." : last.failed.length ? `Last build: ${last.failed.length} ${last.failed.length === 1 ? "problem" : "problems"} to fix.` : "The last build passed every check."}</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="row">
        {["paused", "interrupted", "failed"].includes(job.status) && <button className="main" disabled={busy} onClick={() => go()}>{job.status === "failed" ? "Try again" : "Continue"}</button>}
        {job.status === "needs_body" && (job.bodies ?? ["humanoid"]).map((body) => <button key={body} disabled={busy} onClick={() => go({ body })}>Make it {say(BODIES, body).toLowerCase()}</button>)}
        {["paused", "interrupted", "failed"].includes(job.status) && job.bestRound && <button disabled={busy} onClick={() => run(() => send("POST", `/api/jobs/${job.id}/keep`))}>Keep the latest build</button>}
        <button disabled={busy} onClick={() => job.bestRound ? setAsking(true) : run(end)}>{word}</button>
      </div>
      {asking && <Confirm title={word === "Cancel" ? "Cancel this job?" : "Remove this job?"} action={word === "Cancel" ? "Cancel the job" : "Remove it"} onClose={() => setAsking(false)} onDo={end}>
        <p>What it has built so far is not kept.</p></Confirm>}
    </div>
  );
}
