import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export type Tab = { send: (method: string, params?: object) => Promise<any>; run: <T>(js: string) => Promise<T>; open: (url: string) => Promise<void>; size: (w: number, h: number, scale?: number, mobile?: boolean) => Promise<void>; shot: (options?: object) => Promise<Buffer>; close: () => void; said: string[] };

/** A Chrome without a window and with a profile of its own, only for taking pictures of the page. */
export async function chrome(flags: string[] = []): Promise<Tab> {
  const home = mkdtempSync(join(tmpdir(), "agine-site-")), child = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--hide-scrollbars", "--use-angle=metal", ...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const port = await new Promise<string>((ok, no) => { let text = ""; child.stderr.on("data", (d) => { text += d; const m = /127\.0\.0\.1:(\d+)/.exec(text); if (m) ok(m[1]!); }); child.on("error", no); child.on("exit", () => no(new Error("Chrome did not start."))); });
  const page = ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === "page")!, socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok) => { socket.onopen = ok; });
  let last = 0;
  const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(), said: string[] = [], events = new Map<string, () => void>();
  socket.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); return; }
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) said.push(m.params.args.map((a: any) => a.value ?? a.description).join(" "));
    if (m.method === "Runtime.exceptionThrown") said.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Network.loadingFailed") said.push(`failed: ${m.params.errorText}`);
    events.get(m.method)?.();
  };
  const send = (method: string, params: object = {}) => new Promise<any>((ok, no) => { waiting.set(++last, { ok, no }); socket.send(JSON.stringify({ id: last, method, params })); });
  for (const d of ["Page", "Runtime", "Network"]) await send(`${d}.enable`);
  return {
    send, said,
    run: async (js) => { const r = await send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; },
    open: async (url) => { const loaded = new Promise<void>((ok) => { events.set("Page.loadEventFired", ok); }); await send("Page.navigate", { url }); await loaded; },
    size: (w, h, scale = 1, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile }),
    shot: async (options = {}) => Buffer.from((await send("Page.captureScreenshot", { format: "png", ...options })).data, "base64"),
    // its helpers write for a moment after it has stopped
    close: () => { socket.close(); child.once("exit", () => setTimeout(() => { try { rmSync(home, { recursive: true, force: true }); } catch { /* the system empties this folder */ } }, 500)); child.kill(); },
  };
}
