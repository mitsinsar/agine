import { build } from "esbuild";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, join } from "node:path";
import { demoFile } from "./demos.ts";
import { ENGINES, exportVersion, type Engine, type Exported } from "./export.ts";
import { move } from "./files.ts";
import { isPreset, isQuick, jobDir, type Image, type Tools } from "./job.ts";
import { Library, type Trash } from "./library.ts";
import { readOptions, readPace, readPresetOptions, readTriangles } from "./options.ts";
import { ROOT, WINDOWS } from "./paths.ts";
import { SAMPLES } from "./preset-build.ts";
import { Presets } from "./presets.ts";
import { Queue } from "./queue.ts";
import { setupProblems, type Trouble } from "./setup.ts";
import { moveToTrash, reveal } from "./system.ts";

export type AppOptions = {
  home: string; port: number; tools?: Partial<Tools>; trash?: Trash; setup?: typeof setupProblems; show?: (path: string) => Promise<void>;
  exporter?: (versionDir: string, engine: Engine, name: string) => Promise<Exported>;
};
export type App = { url: string; close: () => Promise<void> };

const MB = 1_000_000, MAX_IMAGES = 6;
const FILES: Record<string, string> = {
  "character.glb": "model/gltf-binary", "character.blend": "application/octet-stream", "thumb.png": "image/png", "still.png": "image/png", "motion.png": "image/png",
};
const CSP = "default-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Something the user can fix or should know, with its HTTP status. */
class Problem extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
const missing = () => new Problem(404, "Not found.");

export async function startServer(o: AppOptions): Promise<App> {
  const { home, exporter = exportVersion, setup = setupProblems } = o;
  const show = o.show ?? reveal;
  mkdirSync(home, { recursive: true });
  const library = new Library(home, o.trash ?? moveToTrash), presets = new Presets(home, o.trash ?? moveToTrash), queue = new Queue(home, library, presets, o.tools);
  presets.seed();
  const page = await bundle(), settingsFile = join(home, "settings.json");
  const settings = (): { engine: Engine } => { try { return { engine: "unity", ...JSON.parse(readFileSync(settingsFile, "utf8")) }; } catch { return { engine: "unity" }; } };
  const exports = new Map<string, string>();

  let known: { until: number; problems: Promise<Trouble[]> } | undefined;
  const problems = (fresh = false) => {
    if (fresh || !known || Date.now() > known.until) {
      const asked = known = { until: Infinity, problems: setup() };
      const keep = (ms: number) => { asked.until = Date.now() + ms; };
      asked.problems.then((p) => keep(p.length ? 2000 : 30_000), () => keep(0));       // someone who is fixing it wants to see that at once
    }
    return known.problems;
  };
  const need = (p: Trouble[]) => { if (p.length) throw new Problem(409, p.map((t) => t.message).join(" ")); };
  const ready = async () => need(await problems(true));
  /** For work that Claude has no part in. */
  const blenderReady = async () => need((await setup("blender")).filter((t) => t.what === "blender"));

  async function api(method: string, path: string[], req: IncomingMessage) {
    const [kind, id = "", sub, number, action] = path, n = Number(number);
    if (method === "GET" && kind === "state") {
      return { models: library.list(), jobs: queue.list(), held: queue.held, presets: presets.list(), engines: ENGINES, settings: settings(), problems: await problems() };
    }
    const body = method === "POST" || method === "PATCH" ? await json(req) : {};
    if (kind === "jobs" && method === "POST" && !id) {
      const preset = text(body.preset, "preset"), wanted = optional(body, "body"), colors = Object.keys(presets.list().find((p) => p.slug === preset)?.approved?.palette ?? {});
      const triangles = readTriangles(body.triangles, wanted.body), options = readOptions(body.options, wanted.body, colors);
      const job = { preset, description: text(body.description ?? "", "description", 20_000), images: images(body.images), ...wanted, ...(triangles ? { triangles } : {}), ...(options ? { options } : {}), pace: readPace(body.pace), ...optional(body, "requestId") };
      await ready();
      return queue.create(job);
    }
    if (kind === "jobs" && method === "GET" && id && !sub) { const job = jobRecord(home, queue, id); if (job) return job; throw missing(); }
    if (kind === "jobs" && method === "POST" && sub === "continue") { const job = queue.get(id); await (job && isQuick(job) ? blenderReady() : ready()); queue.continue(id, optional(body, "body")); return {}; }
    if (kind === "jobs" && method === "POST" && sub === "keep") { queue.keep(id); return {}; }
    if (kind === "jobs" && method === "DELETE" && id) { await queue.cancel(id); return {}; }
    if (kind === "presets" && method === "POST") {
      const wish = { images: images(body.images), ...optional(body, "requestId") };
      if (!id) {
        const options = readPresetOptions(body.options);
        const made = { ...(options ? { options } : {}), name: text(body.name ?? "", "name", 60), description: text(body.description ?? "", "description", 20_000), ...wish };
        await ready();
        return queue.createPreset(made);
      }
      if (!presets.has(id)) throw missing();
      if (sub === "change") { const request = text(body.request ?? "", "request", 20_000); await ready(); return queue.changePreset({ slug: id, request, ...(body.from === "approved" || body.from === "draft" ? { from: body.from } : {}), ...wish }); }
      if (sub === "approve") { queue.approvePreset(id); return {}; }
      if (sub === "discard") { await queue.discardPreset(id); return {}; }
    }
    if (kind === "models" && id) {
      if (method === "GET" && sub === "versions" && Number.isInteger(n) && action === "colors") return queue.colorsOf(id, n);
      if (method === "PATCH") {
        const tags = body.tags;
        if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) throw new Problem(400, "Tags must be a list of words.");
        return library.update(id, { ...optional(body, "name"), ...optional(body, "description"), ...(tags ? { tags: tags as string[] } : {}) });
      }
      if (method === "DELETE") { await queue.removeModel(id); return {}; }
      if (method === "POST" && sub === "change") {
        const change = { model: id, version: Number(body.version), request: text(body.request ?? "", "request", 20_000), images: images(body.images), triangles: readTriangles(body.triangles, library.get(id).body), ...optional(body, "requestId") };
        await ready();
        return queue.change(change);
      }
      if (method === "POST" && sub === "gear") {
        library.get(id);
        const gear = { model: id, version: Number(body.version), ...optional(body, "weapon"), ...optional(body, "shield"), ...optional(body, "requestId") };
        await blenderReady();
        return queue.gear(gear);
      }
      if (method === "POST" && sub === "versions" && Number.isInteger(n)) {
        if (action === "save") return library.save(id, n);
        if (action === "restore") return library.restore(id, n);
        if (action === "discard") return await queue.discardVersion(id, n) ?? {};
        if (action === "colors") {
          library.get(id);
          const wanted = { model: id, version: n, colors: body.colors, ...optional(body, "requestId") };
          await blenderReady();
          return queue.recolor(wanted);
        }
        if (action === "export") {
          const engine = ENGINES.find((e) => e.id === body.engine)?.id;
          if (!engine) throw new Problem(400, "Choose an engine.");
          const m = library.get(id);
          if (!m.versions.some((v) => v.n === n)) throw missing();
          await blenderReady();
          if (body.remember !== false) {                                       // an agent's choice is not the owner's
            writeFileSync(`${settingsFile}.tmp`, JSON.stringify({ ...settings(), engine }));
            move(`${settingsFile}.tmp`, settingsFile);
          }
          const made = await exporter(library.versionDir(id, n), engine, m.name);
          exports.set(`${id}/${n}/${engine}`, made.zip);
          if (body.show) await show(made.folder);
          return { download: `/files/exports/${id}/${n}/${engine}`, ...made };
        }
      }
    }
    throw missing();
  }

  function file(path: string[], res: ServerResponse) {
    const [kind, id = "", n = "", name = "", picture = ""] = path;
    let at: string | undefined, type = FILES[kind === "presets" ? picture : name], download: string | undefined;
    if (kind === "models" && type && /^\d+$/.test(n)) {
      at = join(library.versionDir(id, Number(n)), name);
      if (name.endsWith(".blend")) download = `${library.get(id).name}.blend`;
    }
    if (kind === "presets" && type && /^(\d+|draft)$/.test(n) && SAMPLES.some((s) => s === name)) try { at = join(presets.dir(id, n === "draft" ? n : Number(n)), "samples", name, picture); } catch { throw missing(); }
    if (kind === "jobs" && n === "live.glb" && path.length === 3) {            // kept in memory, so no path is made from the address
      const glb = queue.live(id);
      if (!glb) throw missing();
      res.writeHead(200, { "content-type": "model/gltf-binary", "content-length": glb.length, "cache-control": "no-store" });
      res.end(glb);
      return;
    }
    if (kind === "jobs" && (!n || n === "character.glb")) {                   // the newest build of a running job, as a picture or in 3D
      const job = queue.get(id), round = job?.rounds.findLast((r) => !r.error);
      if (job && round) { const f = n || "thumb.png"; at = join(jobDir(home, job.workJob), "rounds", String(round.n), isPreset(job) ? "slim" : "", f); type = FILES[f]; }
      else if (n) throw missing();
      else if (job?.images[0]) { at = join(jobDir(home, job.workJob), job.images[0]); type = `image/${job.images[0].endsWith("jpg") ? "jpeg" : job.images[0].split(".").pop()}`; }
    }
    if (kind === "demos" && path.length === 2) { const f = demoFile(id); at = f && join(ROOT, f); type = "model/gltf-binary"; }
    if (kind === "exports") { at = exports.get(`${id}/${n}/${name}`); type = "application/zip"; download = at && basename(at); }
    if (!at || !type || !existsSync(at)) throw missing();
    res.writeHead(200, {
      "content-type": type, "content-length": statSync(at).size, "cache-control": kind === "models" ? "private, max-age=31536000, immutable" : kind === "demos" ? "private, max-age=600" : "no-store",
      ...(download ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(download)}` } : {}),
    });
    createReadStream(at).on("error", () => res.destroy()).pipe(res);
  }

  function events(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": hello\n\n");
    let timer: NodeJS.Timeout | undefined;
    const tell = () => { timer ??= setTimeout(() => { timer = undefined; res.write("data: changed\n\n"); }, 50); };
    const off = queue.on(tell), beat = setInterval(() => res.write(": still here\n\n"), 25_000);
    req.on("close", () => { off(); clearInterval(beat); clearTimeout(timer); });
  }

  const server = createServer(async (req, res) => {
    const reply = (status: number, value: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(value)); };
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-security-policy", CSP);
    try {
      if (!allowed(req)) throw new Problem(403, "This address is only for the Agine page on this computer.");
      const url = (req.url ?? "/").split("?")[0]!, path = url.split("/").slice(1).map(decode), method = req.method ?? "GET";
      if (method === "GET" && page[url]) { const { type, text, keep } = page[url]; res.writeHead(200, { "content-type": type, "cache-control": keep ? "private, max-age=86400" : "no-store" }); res.end(text); }
      else if (method === "GET" && url === "/api/events") events(req, res);
      else if (path[0] === "api") reply(200, await api(method, path.slice(1), req));
      else if (method === "GET" && path[0] === "files") file(path.slice(1), res);
      else throw missing();
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      reply(e instanceof Problem ? e.status : /^There is no model/.test((e as Error).message) ? 404 : 400, { error: (e as Error).message });
    }
  });

  await new Promise<void>((done, no) => { server.once("error", no); server.listen(o.port, "127.0.0.1", () => { server.off("error", no); done(); }); });
  queue.start();
  let closing: Promise<void> | undefined;
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => closing ??= (async () => { await queue.stop(); const end = new Promise<void>((r) => server.close(() => r())); server.closeAllConnections(); await end; })(),
  };
}

/** One job, also after it has left the list. New gear and colors leave no record; their version names the job. */
function jobRecord(home: string, queue: Queue, id: string) {
  const open = queue.list().find((j) => j.id === id);
  if (open || !/^[a-z0-9-]+$/.test(id)) return open;
  try { return { ...JSON.parse(readFileSync(join(jobDir(home, id), "job.json"), "utf8")), filed: true }; } catch { return; }
}

/** Only this app's own page may talk to the server, not some other site the browser has open. */
function allowed(req: IncomingMessage) {
  const host = req.headers.host ?? "", { origin } = req.headers, site = req.headers["sec-fetch-site"], port = req.socket.localPort;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  if (origin !== undefined && origin !== `http://${host}`) return false;
  return site === undefined || site === "same-origin" || site === "none";
}

function decode(part: string) { try { return decodeURIComponent(part); } catch { throw missing(); } }

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new Problem(400, "The request must be JSON.");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) { size += part.length; if (size > 90 * MB) throw new Problem(413, "The images are too large together."); parts.push(part); }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new Problem(400, "The request is not valid JSON."); }
  if (typeof value !== "object" || !value || Array.isArray(value)) throw new Problem(400, "The request is not valid.");
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string, max = 200) {
  if (typeof value !== "string") throw new Problem(400, `The ${name} is missing.`);
  if (value.length > max) throw new Problem(400, `The ${name} is too long.`);
  return value;
}
function optional<K extends string>(body: Record<string, unknown>, name: K): { [k in K]?: string } {
  return (body[name] === undefined || body[name] === null ? {} : { [name]: text(body[name], name, 20_000) }) as { [k in K]?: string };
}

/** The kind of image is read from its first bytes. Names and claimed types are not trusted. */
function images(value: unknown): Image[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_IMAGES) throw new Problem(400, `Add at most ${MAX_IMAGES} images.`);
  return value.map((v) => {
    const data = Buffer.from(text(v, "image", 14 * MB), "base64"), head = data.toString("latin1", 0, 12);
    const type = head.startsWith("\x89PNG\r\n\x1a\n") ? "png" : head.startsWith("\xff\xd8\xff") ? "jpg" : head.startsWith("GIF8") ? "gif" : head.startsWith("RIFF") && head.endsWith("WEBP") ? "webp" : undefined;
    if (!type) throw new Problem(400, "One of the files is not a PNG, JPEG, WebP or GIF image.");
    return { type, data };
  });
}

/** The two typefaces come with the app, so nothing is fetched from outside. */
const FONTS = ["bricolage-grotesque", "hanken-grotesk"].flatMap((f) => ["latin", "latin-ext"].map((part) => ({ name: `${f}-${part}`, file: `${f}/files/${f}-${part}-${f.startsWith("b") ? "opsz" : "wght"}-normal.woff2` })));

async function bundle(): Promise<Record<string, { type: string; text: string | Buffer; keep?: boolean }>> {
  const r = await build({
    entryPoints: { app: join(ROOT, "web/app.tsx") }, outdir: "out", bundle: true, write: false, minify: true, format: "iife", target: "es2022", jsx: "automatic", legalComments: "none", external: ["/fonts/*"],
    define: { "process.env.NODE_ENV": '"production"', "process.env.AGINE_WINDOWS": JSON.stringify(WINDOWS ? "yes" : "") },
  });
  const made = (end: string) => r.outputFiles.find((f) => f.path.endsWith(end))!.text;
  return {
    "/": { type: "text/html; charset=utf-8", text: readFileSync(join(ROOT, "web/index.html"), "utf8") },
    "/app.js": { type: "text/javascript; charset=utf-8", text: made(".js") }, "/app.css": { type: "text/css; charset=utf-8", text: made(".css") },
    "/favicon.svg": { type: "image/svg+xml", text: readFileSync(join(ROOT, "web/favicon.svg"), "utf8") },
    ...Object.fromEntries(FONTS.map(({ name, file }) => [`/fonts/${name}.woff2`, { type: "font/woff2", text: readFileSync(join(ROOT, "node_modules/@fontsource-variable", file)), keep: true }])),
    ...Object.fromEntries(readdirSync(join(ROOT, "web/pictures")).filter((f) => f.endsWith(".webp")).map((f) => [`/pictures/${f}`, { type: "image/webp", text: readFileSync(join(ROOT, "web/pictures", f)), keep: true }])),
  };
}
