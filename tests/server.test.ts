import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { ClaudeOptions } from "../src/claude.ts";
import { startServer, type App } from "../src/server.ts";
import type { Trouble } from "../src/setup.ts";
import { fakeBuild, fakePresetBuild } from "./helpers.ts";

let home: string, app: App, problems: Trouble[], shown: string[], prompts: string[], hangAfterBuild = false;
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]).toString("base64");
const HALF = 'META = {}\nBUILD = {"leg": .6, "shoulder_x": .28, "torso": .44, "arm": .56, "hip_x": .11}\ndef body(m, b):\n    m.block((.1, .1, .1), "steel", "chest")\n    m.blo';
async function claude(o: ClaudeOptions) {
  prompts.push(o.prompt);
  o.signal!.throwIfAborted();
  if (/\ndraw\n/.test(o.prompt)) o.onDraft?.(join(o.cwd, "character.py"), HALF, false);
  if (/\n(hang|draw)\n/.test(o.prompt) || (hangAfterBuild && o.prompt.includes("was built"))) await new Promise((_, no) => o.signal!.addEventListener("abort", () => no(o.signal!.reason)));
  if (!o.prompt.includes("was built") && o.prompt.includes("style.json")) for (const f of ["style.json", "parts.py", "STYLE.md", "slim.py", "stocky.py"]) writeFileSync(join(o.cwd, f), `${Math.random()}`);
  else if (!o.prompt.includes("was built")) writeFileSync(join(o.cwd, "character.py"), `# ${Math.random()}`);
  return { sessionId: "s-1", text: "ok", costUsd: 1 };
}
beforeEach(async () => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  problems = []; shown = []; prompts = []; hangAfterBuild = false;
  app = await startServer({
    home, port: 0, tools: { claude, build: fakeBuild, buildPreset: fakePresetBuild }, trash: async (p) => rmSync(p, { recursive: true }), setup: async () => problems, show: async (p) => { shown.push(p); },
    exporter: async (dir, engine) => { const zip = join(dir, `${engine}.zip`); writeFileSync(zip, "PK"); return { folder: dir, zip }; },
  });
});
afterEach(async () => { await app.close(); rmSync(home, { recursive: true, force: true }); });

const call = async (method: string, path: string, body?: unknown, headers = {}) => {
  const r = await fetch(app.url + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  return { status: r.status, type: r.headers.get("content-type") ?? "", text, json: () => JSON.parse(text) };
};
const state = async () => (await call("GET", "/api/state")).json();
const until = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 1000; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 15)); } throw new Error("waited too long"); };
async function made(description = "an old smith") {
  expect((await call("POST", "/api/jobs", { preset: "xyz", description })).status).toBe(200);
  await until(async () => { const s = await state(); return s.models.length === 1 && !s.jobs.length; });
  return (await state()).models[0];
}

test("from a description to a saved model", async () => {
  const m = await made();
  expect(m).toMatchObject({ name: "Old Smith", versions: [{ n: 1, status: "draft" }] });
  expect((await call("POST", `/api/models/${m.id}/versions/1/save`, {})).json().versions[0].status).toBe("saved");
  expect((await call("PATCH", `/api/models/${m.id}`, { name: "Bertram", tags: ["a"] })).json()).toMatchObject({ name: "Bertram", tags: ["a"] });
  await call("POST", `/api/models/${m.id}/change`, { version: 1, request: "longer beard" });
  await until(async () => (await state()).models[0].versions.length === 2 && !(await state()).jobs.length);
  expect((await call("POST", `/api/models/${m.id}/versions/2/save`, {})).json().current).toBe(2);
  expect((await call("POST", `/api/models/${m.id}/versions/1/restore`, {})).json().current).toBe(1);
  expect((await call("DELETE", `/api/models/${m.id}`)).status).toBe(200);
  expect((await state()).models).toEqual([]);
});

test("new colors over the address the page uses", async () => {
  const m = await made(), at = `/api/models/${m.id}/versions/1/colors`;
  expect((await call("GET", at)).status).toBe(400);                                       // the stand-in for a model file cannot be read
  expect((await call("GET", "/api/models/none/versions/1/colors")).status).toBe(404);
  expect((await call("POST", at, { colors: { body: { nope: "112233" } } })).status).toBe(400); expect((await call("POST", at, {})).status).toBe(400);
  expect((await call("POST", at, { colors: { body: { skin: "112233" } } })).status).toBe(200);
  await until(async () => { const s = await state(); return s.models[0].versions.length === 2 && !s.jobs.length; });
  expect((await state()).models[0]).toMatchObject({ current: 2, versions: [{}, { status: "saved", colors: { body: { skin: "112233" } } }] });
});

test("a draft can be discarded", async () => {
  const m = await made();
  expect((await call("POST", `/api/models/${m.id}/versions/1/discard`, {})).status).toBe(200);
  expect((await state()).models).toEqual([]);
});

test("files of a model, with the right type, and nothing else", async () => {
  const m = await made();
  expect(await call("GET", `/files/models/${m.id}/1/character.glb`)).toMatchObject({ status: 200, type: "model/gltf-binary" });
  expect(await call("GET", `/files/models/${m.id}/1/thumb.png`)).toMatchObject({ status: 200, type: "image/png" });
  for (const path of [`/files/models/${m.id}/1/..%2f..%2fmodel.json`, `/files/models/${m.id}/1/report.json`, `/files/models/..%2fjobs/1/thumb.png`, "/../package.json", "/files/models/x/1/thumb.png"]) {
    expect((await call("GET", path)).status).toBe(404);
  }
});

test("export gives a download, remembers the engine and can show the folder", async () => {
  const m = await made();
  const r = (await call("POST", `/api/models/${m.id}/versions/1/export`, { engine: "unity" })).json();
  expect(await call("GET", r.download)).toMatchObject({ status: 200, type: "application/zip", text: "PK" });
  expect((await state()).settings.engine).toBe("unity");
  await call("POST", `/api/models/${m.id}/versions/1/export`, { engine: "unity", show: true });
  expect(shown).toHaveLength(1);
  expect((await call("POST", `/api/models/${m.id}/versions/1/export`, { engine: "doom" })).status).toBe(400);
  expect((await state()).engines.find((e: { id: string }) => e.id === "unreal").tested).toBe(false);
});

test("images are accepted by what they are, not by their name", async () => {
  expect((await call("POST", "/api/jobs", { preset: "xyz", description: "", images: [PNG] })).status).toBe(200);
  const { id } = (await state()).jobs[0] ?? {};
  if (id) expect((await call("GET", `/files/jobs/${id}`)).type).toBe("image/png");          // the reference, until there is a build
  const bad = (images: string[]) => call("POST", "/api/jobs", { preset: "xyz", description: "x", images });
  expect(await bad([Buffer.from("<svg onload=x>").toString("base64")])).toMatchObject({ status: 400 });
  expect((await bad(Array(7).fill(PNG))).text).toMatch(/6/);
});

test("the page brings its own fonts and pictures", async () => {
  const css = (await call("GET", "/app.css")).text, fonts = [...css.matchAll(/url\("?(\/fonts\/[^")]+)/g)].map((m) => m[1]!);
  expect(fonts.length).toBeGreaterThanOrEqual(4);
  for (const f of fonts) expect(await call("GET", f)).toMatchObject({ status: 200, type: "font/woff2" });
  expect(await call("GET", "/pictures/goblin.webp")).toMatchObject({ status: 200, type: "image/webp" });
  expect((await call("GET", "/pictures/..%2findex.html")).status).toBe(404);
  expect(css).not.toMatch(/@import|url\("?(https?:)?\/\//);
});

test("a character can be seen while it is still being written", async () => {
  await call("POST", "/api/jobs", { preset: "xyz", description: "draw" });
  const { id } = (await state()).jobs[0], at = `/files/jobs/${id}/live.glb`;
  await until(async () => (await state()).jobs[0].live === 1);
  const r = await fetch(app.url + at);
  expect([r.status, r.headers.get("content-type"), r.headers.get("cache-control")]).toEqual([200, "model/gltf-binary", "no-store"]);
  expect((await r.text()).slice(0, 4)).toBe("glTF");
  expect(readFileSync(join(home, "jobs", id, "job.json"), "utf8")).not.toContain('"live"');
  for (const path of [`${at}/x`, "/files/jobs/none/live.glb", `/files/jobs/..%2fjobs%2f${id}/live.glb`, `/files/jobs/${id}/..%2flive.glb`, `/files/jobs/${id}/live`, `/files/models/${id}/live.glb`]) expect((await call("GET", path)).status).toBe(404);
  await call("DELETE", `/api/jobs/${id}`);
  expect((await call("GET", at)).status).toBe(404);
  expect(existsSync(join(home, "jobs", id, "live"))).toBe(false);
});

test("a build in progress can be seen in 3D", async () => {
  hangAfterBuild = true;
  await call("POST", "/api/jobs", { preset: "xyz", description: "an old smith" });
  await until(async () => (await state()).jobs[0]?.rounds.length > 0);
  const { id } = (await state()).jobs[0];
  expect(await call("GET", `/files/jobs/${id}/character.glb`)).toMatchObject({ status: 200, type: "model/gltf-binary" });
  expect(await call("GET", `/files/jobs/${id}`)).toMatchObject({ type: "image/png" });
  expect((await call("GET", `/files/jobs/${id}/job.json`)).status).toBe(404);
  await call("DELETE", `/api/jobs/${id}`);
});

test("mistakes are explained", async () => {
  expect((await call("POST", "/api/jobs", { preset: "xyz", description: " " })).text).toMatch(/describe/i);
  expect((await call("POST", "/api/jobs", { preset: "nope", description: "x" })).status).toBe(400);
  expect((await call("POST", "/api/jobs", { preset: 5 })).status).toBe(400);
  expect((await call("GET", "/api/nothing")).status).toBe(404);
  const broken = await fetch(`${app.url}/api/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
  expect(broken.status).toBe(400);
});

test("setup problems are shown and stop new jobs before they start", async () => {
  problems = [{ what: "claude", state: "signed_out", message: "Claude Code is not signed in." }];
  expect((await state()).problems).toEqual(problems);
  const r = await call("POST", "/api/jobs", { preset: "xyz", description: "x" });
  expect(r).toMatchObject({ status: 409 });
  expect(r.text).toContain("not signed in");
  expect((await state()).jobs).toEqual([]);
});

test("without Claude, work that only needs Blender still goes on", async () => {
  const m = await made(), at = `/api/models/${m.id}/versions/1`;
  problems = [{ what: "claude", state: "missing", message: "Claude Code was not found." }];
  expect((await call("POST", `/api/models/${m.id}/change`, { version: 1, request: "longer beard" })).status).toBe(409);
  expect((await call("POST", `${at}/export`, { engine: "godot" })).status).toBe(200);
  expect((await call("POST", `/api/models/${m.id}/gear`, { version: 1, weapon: "nope" })).status).not.toBe(409);
  problems = [{ what: "blender", state: "missing", message: "Blender is missing." }];
  for (const [path, body] of [["/export", { engine: "godot" }], ["/colors", { colors: {} }]] as const) expect((await call("POST", at + path, body)).status).toBe(409);
});

test("cancel ends a job", async () => {
  await call("POST", "/api/jobs", { preset: "xyz", description: "hang" });
  await until(async () => (await state()).jobs[0]?.status === "running");
  await call("DELETE", `/api/jobs/${(await state()).jobs[0].id}`);
  expect((await state()).jobs).toEqual([]);
});

/** fetch does not allow a chosen Host, so this goes one level deeper. */
const raw = (headers: Record<string, string>, method = "GET", path = "/api/state") => new Promise<number>((done, no) => {
  request({ host: "127.0.0.1", port: new URL(app.url).port, path, method, headers }, (r) => { r.resume(); done(r.statusCode!); }).on("error", no).end();
});
test("other web pages cannot use the server", async () => {
  const host = new URL(app.url).host;
  expect(await raw({ host })).toBe(200);
  expect(await raw({ host: "evil.example" })).toBe(403);
  expect(await raw({ host: `evil.example:${new URL(app.url).port}` })).toBe(403);
  expect(await raw({ host, origin: "https://evil.example" }, "POST", "/api/jobs")).toBe(403);
  expect(await raw({ host, origin: "null" }, "POST", "/api/jobs")).toBe(403);
  expect(await raw({ host, "sec-fetch-site": "cross-site" })).toBe(403);
  expect(await raw({ host, "content-type": "text/plain" }, "POST", "/api/jobs")).toBe(400);
});

test("the page loads nothing from the web", async () => {
  const page = await call("GET", "/"), code = await call("GET", "/app.js");
  expect(page).toMatchObject({ status: 200, type: "text/html; charset=utf-8" });
  expect(page.text).not.toMatch(/(src|href)="https?:/);
  expect(code.status).toBe(200);
  const csp = (await fetch(app.url)).headers.get("content-security-policy");
  expect(csp).toContain("default-src 'self'");
});

test("the page is told when something changes", async () => {
  const stop = new AbortController(), r = await fetch(`${app.url}/api/events`, { signal: stop.signal });
  const reader = r.body!.getReader();
  await reader.read();
  await call("POST", "/api/jobs", { preset: "xyz", description: "x" });
  expect(new TextDecoder().decode((await reader.read()).value)).toContain("data:");
  stop.abort();
});

test("closing keeps the running job for later", async () => {
  await call("POST", "/api/jobs", { preset: "xyz", description: "hang" });
  await until(async () => (await state()).jobs[0]?.status === "running");
  const { id } = (await state()).jobs[0];
  await app.close();
  expect(existsSync(join(home, "jobs", id))).toBe(true);
  expect(JSON.parse(readFileSync(join(home, "jobs", id, "job.json"), "utf8")).status).toBe("interrupted");
});

test("a preset is made, looked at, changed, approved and used", async () => {
  const find = async () => (await state()).presets.find((p: { slug: string }) => p.slug === "dark-sea"), idle = () => until(async () => !(await state()).jobs.length);
  await call("POST", "/api/presets", { name: "Dark Sea", description: "gloomy pirates", images: [PNG] });
  await idle();
  expect(await find()).toMatchObject({ name: "Dark Sea", draft: { version: 1 } });
  const glb = await call("GET", "/files/presets/dark-sea/draft/slim/character.glb");
  expect(glb).toMatchObject({ status: 200, type: "model/gltf-binary" });
  for (const bad of ["dark-sea/2/slim/character.glb", "dark-sea/draft/..%2F..%2F/character.glb", "dark-sea/draft/slim/about.json", "..%2Fjobs/draft/slim/character.glb"]) expect((await call("GET", `/files/presets/${bad}`)).status, bad).toBe(404);
  expect((await call("POST", "/api/jobs", { preset: "dark-sea", description: "x" })).status).toBe(400);
  expect((await call("POST", "/api/presets/dark-sea/change", { request: "bigger hats" })).status).toBe(200);
  await idle();
  expect((await find()).draft.request).toBe("bigger hats");
  expect((await call("POST", "/api/presets/dark-sea/approve", {})).status).toBe(200);
  expect(await find()).toMatchObject({ approved: { version: 1 } });
  expect((await call("GET", "/files/presets/dark-sea/1/stocky/thumb.png")).type).toBe("image/png");
  expect((await call("POST", "/api/jobs", { preset: "dark-sea", description: "x" })).status).toBe(200);
});

test("a preset draft can be discarded, and problems are explained", async () => {
  await call("POST", "/api/presets", { name: "Dark Sea", description: "gloomy" });
  await until(async () => !(await state()).jobs.length);
  expect((await call("POST", "/api/presets", { name: "dark sea", description: "x" })).json().error).toMatch(/already/);
  expect((await call("POST", "/api/presets/dark-sea/discard", {})).status).toBe(200);
  expect((await state()).presets).toHaveLength(1);
  expect((await call("POST", "/api/presets/nope/approve", {})).status).toBe(404);
  problems.push({ what: "blender", state: "missing", message: "Blender is missing." });
  expect((await call("POST", "/api/presets", { name: "A", description: "x" })).status).toBe(409);
});

test("triangles and options are checked before a job starts", async () => {
  const ask = (more: object) => call("POST", "/api/jobs", { preset: "xyz", description: "a smith", ...more });
  for (const bad of [{ triangles: 499 }, { triangles: 20_001 }, { triangles: "x" }, { options: { colors: ["pink"] } }, { options: { hat: 1 } }]) {
    const r = await ask(bad);
    expect(r.status).toBe(400);
    expect(r.json().error).toMatch(/\.$/);
  }
  expect((await state()).jobs).toEqual([]);
  expect((await ask({ triangles: 1500, options: { height: "tall" } })).json()).toMatchObject({ triangles: 1500, options: { height: "tall" } });
});

test("demo models are served, and nothing else beside them", async () => {
  const r = await fetch(`${app.url}/files/demos/item-100.glb`);
  expect([r.status, r.headers.get("content-type")]).toEqual([200, "model/gltf-binary"]);
  for (const name of ["list.json", "..%2Flist.json", "item-101.glb", "%2E%2E"]) expect((await call("GET", `/files/demos/${name}`)).status).toBe(404);
});

test("preset options are checked", async () => {
  expect((await call("POST", "/api/presets", { name: "Odd", description: "x", options: { triangles: 3 } })).status).toBe(400);
  expect((await call("POST", "/api/presets", { name: "Fine", description: "x", options: { head: "large", colors: [{ name: "Sea", value: "#010203" }] } })).json()).toMatchObject({ presetOptions: { head: "large", colors: [{ name: "sea", value: "010203" }] } });
});

test("items and gear through the web address", async () => {
  expect((await call("POST", "/api/jobs", { preset: "xyz", description: "a sword", body: "weapon", triangles: 20 })).status).toBe(400);
  expect((await call("POST", "/api/jobs", { preset: "xyz", description: "a snake", body: "snake" })).status).toBe(400);
  expect((await call("POST", "/api/jobs", { preset: "xyz", description: "a sword", body: "weapon", triangles: 200, options: { weapon: "heavy" } })).json()).toMatchObject({ body: "weapon", triangles: 200 });
  expect((await call("POST", "/api/models/nobody/gear", { version: 1, weapon: "none" })).status).toBe(404);
});

test("a new model is made quickly unless the owner wants it careful", async () => {
  const pace = async (more: object) => { const r = await call("POST", "/api/jobs", { preset: "xyz", description: "a smith", ...more }); return r.status === 200 ? r.json().pace : r.text; };
  expect(await pace({})).toBe("quick");
  expect(await pace({ pace: "careful" })).toBe("careful");
  expect(await pace({ pace: "sloppy" })).toMatch(/Choose quick or careful/);
});
