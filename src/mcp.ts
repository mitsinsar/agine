import { AppError, INSTRUCTIONS, TOOLS, type Content } from "./mcp-tools.ts";
import { check } from "./mcp-schema.ts";

/**
 * The Model Context Protocol over stdin and stdout, one JSON message per line. Only tools, so it is small enough to need no package.
 * Clients speak it in two ways: the older ones shake hands with `initialize`, those since 2026-07-28 send their version with every request.
 */
const MODERN = "2026-07-28", OLDER = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const META = "io.modelcontextprotocol/", SERVER = { name: "agine", title: "Agine", version: "1.0.0" };
const FRESH = { ttlMs: 3_600_000, cacheScope: "public" };                  // the tools only change with the app itself

type Id = string | number;
type Message = { id?: Id; method?: string; params?: Record<string, unknown> };
class ProtocolError extends Error { code: number; data?: unknown; constructor(code: number, message: string, data?: unknown) { super(message); this.code = code; this.data = data; } }

export function serve(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout) {
  // stdout belongs to the protocol, so anything a library prints goes to the client's log instead
  console.log = console.info = console.debug = console.error;
  const send = (message: object) => { output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`); };
  const running = new Map<Id, AbortController>();

  async function receive(line: string) {
    let m: Message;
    try { m = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: "This line is not valid JSON." } }); return; }
    if (typeof m !== "object" || !m || Array.isArray(m)) { send({ id: null, error: { code: -32600, message: "Send one request per line." } }); return; }
    if (m.method === "notifications/cancelled") { running.get(m.params?.requestId as Id)?.abort(); return; }
    if (m.id === undefined || m.id === null || typeof m.method !== "string") return;                  // a notification, or an answer to a question nobody asked
    const stop = new AbortController(), { id } = m;
    running.set(id, stop);
    try {
      const result = await answer(m.method, m.params ?? {}, stop.signal);
      if (!stop.signal.aborted) send({ id, result });                                                // a canceled request gets no answer
    } catch (e) {
      if (stop.signal.aborted) return;
      const known = e instanceof ProtocolError;
      if (!known) console.error(e);
      send({ id, error: { code: known ? e.code : -32603, message: (e as Error).message, ...(known && e.data ? { data: e.data } : {}) } });
    } finally { running.delete(id); }
  }

  async function answer(method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<object> {
    const meta = (params._meta ?? {}) as Record<string, unknown>, version = meta[`${META}protocolVersion`], modern = version !== undefined || method === "server/discover";
    if (modern) {
      if (typeof version !== "string" || typeof meta[`${META}clientCapabilities`] !== "object") throw new ProtocolError(-32602, "The request must say its protocol version and the client's capabilities.");
      if (version !== MODERN) throw new ProtocolError(-32022, "Unsupported protocol version", { supported: [MODERN], requested: version });
    }
    const done = (result: object, more: object = {}) => modern ? { resultType: "complete", ...result, ...more, _meta: { [`${META}serverInfo`]: SERVER } } : result;
    switch (method) {
      case "server/discover": return done({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: INSTRUCTIONS }, FRESH);
      case "initialize": return { protocolVersion: OLDER.find((v) => v === params.protocolVersion) ?? OLDER[0], capabilities: { tools: {} }, serverInfo: SERVER, instructions: INSTRUCTIONS };
      case "ping": return done({});
      case "tools/list": return done({ tools: TOOLS.map(({ run: _, ...tool }) => tool) }, FRESH);
      case "tools/call": return done(await callTool(params, meta.progressToken as Id | undefined, signal));
    }
    throw new ProtocolError(-32601, `There is no method "${method}".`);
  }

  async function callTool({ name, arguments: given = {} }: Record<string, unknown>, token: Id | undefined, signal: AbortSignal): Promise<{ content: Content[]; isError?: boolean }> {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) throw new ProtocolError(-32602, `There is no tool "${String(name)}".`);
    const wrong = check(tool.inputSchema, given);
    // mistakes in the input go back as a result, because that is what the model gets to read
    const failed = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });
    if (wrong) return failed(wrong);
    let last = -1;
    const progress = (now: number, total: number, message: string) => {
      if (token === undefined || now <= last || signal.aborted) return;
      last = now;
      send({ method: "notifications/progress", params: { progressToken: token, progress: now, total, message } });
    };
    try { return { content: await tool.run(given as Record<string, unknown>, { signal, progress }) }; }
    catch (e) {
      if (!(e instanceof AppError) && !signal.aborted) console.error(e);
      return failed((e as Error).message);
    }
  }

  let partial = "";
  input.setEncoding("utf8");
  input.on("data", (d: string | Buffer) => {
    const lines = (partial + d).split("\n");                             // not readline: it also ends a line at U+2028, which JSON may contain
    partial = lines.pop()!;
    for (const line of lines) if (line.trim()) void receive(line);
  });
  // the client is gone. Jobs go on in the app
  input.on("end", () => process.exit(0));
  output.on("error", () => process.exit(0));
}
