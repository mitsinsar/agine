import { useEffect, useState } from "react";
import type { ENGINES } from "../src/export.ts";
import type { JobState } from "../src/job.ts";
import type { Model } from "../src/library.ts";
import type { Phase } from "../src/phases.ts";
import type { Preset } from "../src/presets.ts";
import type { Trouble } from "../src/setup.ts";

export type Job = JobState & { step?: Phase; stepSince?: number; began?: number; /** Goes up whenever a newer half-finished model can be shown. */ live?: number };
export type State = {
  models: Model[]; jobs: Job[]; held?: string; presets: Preset[]; engines: typeof ENGINES; settings: { engine: string }; problems: Trouble[];
};

export async function send<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method, ...(method === "POST" || method === "PATCH" ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) } : {}) });
  } catch { throw new Error("Agine is not running any more. Start it again with npm start."); }
  const value = await r.json();
  if (!r.ok) throw new Error(value.error);
  return value;
}

/** The whole state of the app, fetched again whenever the server says something changed. */
export function useAppState() {
  const [state, setState] = useState<State>(), [lost, setLost] = useState(false);
  useEffect(() => {
    let busy = false, again = false, open = true;
    const refresh = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try { const s = await send<State>("GET", "/api/state"); if (open) { setState(s); setLost(false); } } catch { if (open) setLost(true); }
      busy = false;
      if (again && open) { again = false; void refresh(); }
    };
    const events = new EventSource("/api/events");
    events.onopen = events.onmessage = () => void refresh();
    events.onerror = () => setLost(true);
    refreshNow = refresh;
    const back = () => void refresh();                 // for example after signing in to Claude in a terminal
    addEventListener("focus", back);
    return () => { open = false; events.close(); removeEventListener("focus", back); };
  }, []);
  const waiting = !!state?.problems.length;
  useEffect(() => {                                    // nobody tells the server when a program was installed
    if (!waiting) return;
    const look = setInterval(() => { if (!document.hidden) void refreshNow(); }, 3000);
    return () => clearInterval(look);
  }, [waiting]);
  return { state, lost };
}
/** For changes the server does not announce, such as a new name. */
export let refreshNow: () => Promise<void> = async () => {};

/** Smaller copies are enough for Claude to look at, and any format the browser can show becomes one the server accepts. */
export async function shrink(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(`"${file.name}" cannot be opened as an image here. Try a PNG or JPEG.`); }
  const by = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * by));
  canvas.height = Math.max(1, Math.round(bitmap.height * by));
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .9);
}
