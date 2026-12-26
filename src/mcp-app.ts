import { ROOT, WINDOWS } from "./paths.ts";

/** Something to tell the agent, in a sentence it can act on. */
export class AppError extends Error { status?: number; constructor(message: string, status?: number) { super(message); this.status = status; } }

/** Where the app is. Only this computer: the app listens nowhere else, and pictures and descriptions must not go to another one by mistake. */
export function address() {
  const wanted = process.env.AGINE_URL || `http://127.0.0.1:${process.env.AGINE_PORT || 5275}`;
  let url: URL | undefined;
  try { url = new URL(wanted); } catch { /* explained below */ }
  if (url?.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) throw new AppError(`"${wanted}" is not an address of Agine on this computer. Set AGINE_URL to something like http://127.0.0.1:5275, or only AGINE_PORT to a number.`);
  return url.origin;
}

const notRunning = (at: string) => new AppError(`Agine is not running at ${at}. Ask the user to start it, or start it as a background process if they agree: cd ${WINDOWS ? `"${ROOT}"` : JSON.stringify(ROOT)} && npm start -- --no-open. Then call this tool again.`);

/** The app's own HTTP address is the only way in, so there is one queue for a library, however many agents are connected. */
export async function request(path: string, o: { method?: string; body?: object; signal?: AbortSignal; ms?: number } = {}): Promise<Response> {
  const at = address(), { method = "GET", body, signal, ms = 30_000 } = o, slow = AbortSignal.timeout(ms), either = signal ? AbortSignal.any([signal, slow]) : slow;
  try {
    // another program may have the port, and must not be sent anything
    const page = await fetch(`${at}/`, { redirect: "error", signal: either }).then((r) => r.text());
    if (!page.includes("<title>Agine</title>")) throw new AppError(`The program at ${at} is not Agine. Ask the user which port Agine uses, and set AGINE_PORT for this MCP server.`);
    const r = await fetch(at + path, { method, redirect: "error", signal: either, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    if (r.ok) return r;
    let error: unknown;
    try { error = (JSON.parse(await r.text()) as { error?: unknown }).error; } catch { /* not from the app's own code */ }
    throw new AppError(typeof error === "string" ? error : `Agine answered with the error ${r.status}.`, r.status);
  } catch (e) {
    if (e instanceof AppError || signal?.aborted) throw e;
    if (slow.aborted) throw new AppError("Agine did not answer in time. Try again. The same call twice does not start a second job.");
    throw notRunning(at);
  }
}

export const get = async <T>(path: string, signal?: AbortSignal) => (await request(path, { signal })).json() as Promise<T>;
export const post = async <T>(path: string, body: object, o: { signal?: AbortSignal; ms?: number } = {}) => (await request(path, { ...o, method: "POST", body })).json() as Promise<T>;
