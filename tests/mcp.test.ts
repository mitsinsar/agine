import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BuildOptions } from "../src/blender.ts";
import { ClaudeError, type ClaudeOptions } from "../src/claude.ts";
import type { Trouble } from "../src/setup.ts";
import { ENGINES } from "../src/export.ts";
import { check } from "../src/mcp-schema.ts";
import { OPTIONS_FOR } from "../src/options.ts";
import { ROOT, WINDOWS } from "../src/paths.ts";
import { startServer, type App } from "../src/server.ts";
import { fakePresetBuild, fillRound, report, xyz } from "./helpers.ts";

const palette: Record<string, string> = JSON.parse(readFileSync(join(xyz, "preset.json"), "utf8")).palette;
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]);

/** The smallest model file that shows colors: one triangle for each, and a palette image that is only its header. */
function glb(parts: Record<string, string[]>) {
  const names = Object.keys(palette), png = Buffer.alloc(24);
  png.write("\x89PNG", 0, "latin1"); png.writeUInt32BE(names.length, 16);
  const pieces: Buffer[] = [png], views = [{ byteOffset: 0 }], accessors: object[] = [], add = (b: Buffer, componentType: number, count: number) => { views.push({ byteOffset: pieces.reduce((n, p) => n + p.length, 0) }); pieces.push(b); return accessors.push({ bufferView: views.length - 1, componentType, count }) - 1; };
  const floats = (v: number[]) => Buffer.from(new Float32Array(v).buffer), meshes = Object.values(parts).map((colors) => ({ primitives: colors.map((name, i) => ({
    attributes: { POSITION: add(floats([0, 0, 0, 9 - i, 0, 0, 0, 1, 0]), 5126, 3), TEXCOORD_0: add(floats([0, 1, 2].flatMap(() => [(names.indexOf(name) + .5) / names.length, .5])), 5126, 3) }, indices: add(Buffer.from(new Uint32Array([0, 1, 2]).buffer), 5125, 3),
  })) }));
  const json = Buffer.from(JSON.stringify({ nodes: Object.keys(parts).map((name, mesh) => ({ name, mesh })), meshes, accessors, bufferViews: views, images: [{ bufferView: 0 }] })), head = Buffer.alloc(20), bin = Buffer.concat(pieces), next = Buffer.alloc(8);
  head.write("glTF"); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.write("JSON", 16); next.writeUInt32LE(bin.length); next.write("BIN\0", 4);
  return Buffer.concat([head, json, next, bin]);
}

let home: string, project: string, app: App, problems: Trouble[], asked: ClaudeOptions[], children: ChildProcess[];
async function claude(o: ClaudeOptions) {
  asked.push(o);
  o.signal!.throwIfAborted();
  if (o.prompt.includes("BROKEN")) throw new ClaudeError("failed", "Claude Code stopped: something broke.");
  if (o.prompt.includes("LIMIT")) throw new ClaudeError("usage_limit", "Your Claude usage limit is reached.");
  if (o.prompt.includes("HANG")) await new Promise((_, no) => o.signal!.addEventListener("abort", () => no(o.signal!.reason)));
  if (o.prompt.includes("SNAKE")) writeFileSync(join(o.cwd, "cannot.txt"), "A snake has no legs.");
  else if (!o.prompt.includes("was built")) for (const f of o.prompt.includes("style.json") ? ["style.json", "parts.py", "STYLE.md", "slim.py", "stocky.py"] : ["character.py", "item.py"]) writeFileSync(join(o.cwd, f), `# ${Math.random()}\nMETA = {}\n`);
  return { sessionId: "s-1", text: "A sturdy one.", costUsd: 1 };
}
async function build(o: BuildOptions) {
  const usual = report(), item = o.item && JSON.parse(readFileSync(join(o.jobDir, "job.json"), "utf8")).body, made = { ...usual, meta: { ...usual.meta, body: item || "humanoid", ...(item ? { name: "Hammer", held: true } : {}) } };
  fillRound(o.outDir, made);
  writeFileSync(join(o.outDir, "character.glb"), glb(item ? { item: ["steel", "wood"] } : { body: ["cloth_blue", "skin"], weapon: ["wood"] }));
  return { ok: true as const, dir: o.outDir, report: made };
}
beforeEach(async () => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); project = realpathSync(mkdtempSync(join(tmpdir(), "project-")));
  problems = []; asked = []; children = [];
  app = await startServer({
    home, port: 0, tools: { claude, build, buildPreset: fakePresetBuild }, trash: async (p) => rmSync(p, { recursive: true }), setup: async () => problems, show: async () => { throw new Error("nothing may open on the owner's screen"); },
    exporter: async (dir, engine, name) => { const folder = join(dir, "exports", engine, name), zip = `${folder}.zip`; mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "README.txt"), "x"); writeFileSync(join(folder, "character.glb"), "x"); writeFileSync(zip, "PK"); return { folder, zip }; },
  });
});
/** On Windows also what it started, which would keep its folder busy. */
function stop(c: ChildProcess) { if (WINDOWS && c.exitCode === null) spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"]); c.kill("SIGKILL"); }
afterEach(async () => { for (const c of children) stop(c); await app.close(); for (const d of [home, project]) rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); });

type Reply = { id?: number | null; method?: string; params?: any; result?: any; error?: { code: number; message: string; data?: any } };
type Client = ReturnType<typeof connect>;
/** The real command, as a client starts it, from a folder that is not the app's. */
function connect(env: NodeJS.ProcessEnv = {}, cwd = project) {
  const { CLAUDE_PROJECT_DIR: _, AGINE_URL: __, AGINE_IMAGES: ___, ...plain } = process.env;
  const child: ChildProcess = spawn(process.execPath, [join(ROOT, "bin/mcp.mjs")], { cwd, env: { ...plain, AGINE_PORT: new URL(app.url).port, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const lines: Reply[] = [], waiting = new Map<unknown, (r: Reply) => void>();
  let partial = "", noise = "", n = 0;
  child.stdout!.setEncoding("utf8").on("data", (d: string) => {
    const all = (partial + d).split("\n");
    partial = all.pop()!;
    for (const l of all) { const m: Reply = JSON.parse(l); lines.push(m); waiting.get(m.id)?.(m); }        // anything that is not a message fails the test
  });
  child.stderr!.setEncoding("utf8").on("data", (d: string) => { noise += d; });
  const write = (m: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  const ask = (method: string, params?: object, id = ++n) => new Promise<Reply>((done) => { waiting.set(id, done); write({ id, method, ...(params ? { params } : {}) }); });
  const call = async (name: string, args: object = {}, meta?: object) => {
    const { result, error } = await ask("tools/call", { name, arguments: args, ...(meta ? { _meta: meta } : {}) });
    if (error) throw new Error(error.message);
    const text: string = result.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n"), at = text.search(/\n[[{]/);
    return { text, failed: result.isError === true, data: at < 0 || result.isError ? undefined : JSON.parse(result.content[0].text.slice(result.content[0].text.search(/\n[[{]/))), pictures: result.content.filter((c: any) => c.type === "image") as { data: string; mimeType: string }[] };
  };
  const c = { child, lines, write, ask, call, noise: () => noise };
  children.push(child);
  return c;
}
const state = async () => (await fetch(`${app.url}/api/state`)).json() as Promise<any>;
const until = async (ok: () => Promise<boolean> | boolean) => { for (let i = 0; i < 300; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 15)); } throw new Error("waited too long"); };
async function made(c: Client, more: object = {}) {
  const r = await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "an old smith", ...more });
  expect(r.failed, r.text).toBe(false);
  const done = await c.call("wait_for_job", { job: r.data.job, seconds: 20 });
  expect(done.text).toMatch(/^Done/);
  return done;
}

test("an older client shakes hands, a new one sends its version with every request", async () => {
  const c = connect();
  expect((await c.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })).result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "agine" }, instructions: expect.stringContaining("find_models") });
  c.write({ method: "notifications/initialized" });
  expect((await c.ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion).toBe("2025-11-25");
  expect((await c.ask("ping")).result).toEqual({});
  const old = (await c.ask("tools/list")).result;
  expect(old).not.toHaveProperty("resultType");
  const meta = (v: string) => ({ _meta: { "io.modelcontextprotocol/protocolVersion": v, "io.modelcontextprotocol/clientCapabilities": {} } });
  expect((await c.ask("server/discover", meta("2026-07-28"))).result).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28"], ttlMs: expect.any(Number), cacheScope: "public" });
  expect((await c.ask("tools/list", meta("2026-07-28"))).result).toMatchObject({ resultType: "complete", tools: old.tools, _meta: { "io.modelcontextprotocol/serverInfo": { name: "agine" } } });
  expect((await c.ask("tools/call", { name: "list_jobs", arguments: {}, ...meta("2026-07-28") })).result).toMatchObject({ resultType: "complete", content: [{ type: "text" }] });
  expect((await c.ask("tools/list", meta("2030-01-01"))).error).toMatchObject({ code: -32022, data: { supported: ["2026-07-28"], requested: "2030-01-01" } });
  expect((await c.ask("server/discover")).error).toMatchObject({ code: -32602 });
  expect((await c.ask("resources/list")).error).toMatchObject({ code: -32601 });
  expect((await c.ask("tools/call", { name: "delete_model" })).error).toMatchObject({ code: -32602 });
  c.child.stdin!.write("{nonsense\n");
  await until(() => c.lines.some((l) => l.error?.code === -32700));
  c.child.stdin!.end();                                                           // the client went away
  await new Promise((done) => c.child.once("exit", done));
  expect(c.child.exitCode).toBe(0);
});

test("the tools say what they do, follow the app's own lists, and none deletes", async () => {
  const { tools } = (await connect().ask("tools/list")).result, by = Object.fromEntries(tools.map((t: any) => [t.name, t]));
  expect(tools.map((t: any) => t.name)).toEqual(["find_models", "get_model", "list_presets", "create_model", "wait_for_job", "list_jobs", "change_model", "set_colors", "equip_gear", "save_version", "export_model", "continue_job", "cancel_job", "create_preset"]);
  for (const t of tools) {
    expect(t.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    expect(Object.keys(t.annotations).sort()).toEqual(["destructiveHint", "idempotentHint", "openWorldHint", "readOnlyHint"]);
    expect(t.description.length).toBeLessThan(1000);
  }
  for (const name of ["create_model", "change_model", "create_preset", "continue_job"]) { expect(by[name].description).toContain("owner's Claude plan"); expect(by[name].annotations.readOnlyHint).toBe(false); }
  expect(tools.filter((t: any) => t.annotations.destructiveHint).map((t: any) => t.name)).toEqual(["cancel_job"]);
  expect(by.create_model.inputSchema.properties.kind.enum).toEqual(Object.keys(OPTIONS_FOR));
  expect(Object.keys(by.create_model.inputSchema.properties.options.properties).sort()).toEqual([...new Set(Object.values(OPTIONS_FOR).flat())].sort());
  expect(by.export_model.inputSchema.properties.engine.enum).toEqual(ENGINES.map((e) => e.id));
});

test("from presets to a new model with its picture, found again and exported", async () => {
  const c = connect(), presets = await c.call("list_presets");
  expect(presets.data.presets[0]).toMatchObject({ id: "xyz", kinds: Object.keys(OPTIONS_FOR), palette });
  expect(presets.data.kinds.weapon).toMatchObject({ triangles: "50 to 5000", options: { size: ["small", "average", "large"] } });
  expect((await c.call("find_models")).text).toMatch(/No model/);

  const done = await made(c, { triangles: 1500, options: { height: "tall", colors: ["skin"], shield: false } });
  expect(done.data).toMatchObject({ name: "Old Smith", kind: "humanoid", version: 1, status: "draft", current: true });
  expect(done.pictures[0]).toMatchObject({ mimeType: "image/png" });
  expect((await state()).models[0].versions[0]).toMatchObject({ target: 1500, options: { height: "tall", colors: ["skin"], shield: false } });
  const id = done.data.model;

  expect((await c.call("find_models", { query: "Smith, old!", kind: "humanoid", weapon: "heavy" })).data).toMatchObject([{ id, draft: true }]);
  expect((await c.call("find_models", { query: "smith with a dragon" })).text).toMatch(/None has every word/);
  expect((await c.call("find_models", { weapon: "bow" })).text).toMatch(/No model fits/);
  const seen = await c.call("get_model", { model: id });
  expect(seen.data).toMatchObject({ colors: { body: { cloth_blue: "#2F5D9B", skin: "#E0A177" }, weapon: { wood: "#9A6A3C" } }, versions: [{ version: 1 }] });
  expect(Buffer.from(seen.pictures[0]!.data, "base64").toString()).toContain("still.png");
  expect((await c.call("get_model", { model: id, picture: "none" })).pictures).toEqual([]);

  const out = await c.call("export_model", { model: id, engine: "godot" });
  expect(out.data).toMatchObject({ version: 1, files: ["README.txt", "character.glb"] });
  expect(existsSync(out.data.folder) && existsSync(out.data.zip)).toBe(true);
  expect(out.text).not.toMatch(/not been tried/);
  expect((await c.call("export_model", { model: id, engine: "unity" })).text).toMatch(/not been tried/);
  expect((await state()).settings.engine).toBe("unity");                       // the first choice of the page, not the agent's godot
  expect(existsSync(join(home, "settings.json"))).toBe(false);
});

test("the same call twice makes one job, before and after it is done", async () => {
  const c = connect(), other = connect(), words = { preset: "xyz", kind: "humanoid", description: "HANG a guard" };
  const [a, b] = [await c.call("create_model", words), await other.call("create_model", words)];
  expect(b.data.job).toBe(a.data.job); expect(b.text).toMatch(/already there/);
  expect((await state()).jobs).toHaveLength(1);
  await c.call("cancel_job", { job: a.data.job });
  const first = await made(c), again = await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "an old smith" });
  expect(again.text).toMatch(/made already/); expect(again.data).toBeDefined();
  expect((await state()).models).toHaveLength(1);
  expect((await made(c, { variation: 2 })).data.model).not.toBe(first.data.model);
});

test("waiting ends in time, tells how it goes, and can be stopped", async () => {
  const c = connect(), { data } = await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "HANG" });
  await until(async () => (await state()).jobs[0].status === "running");
  const began = Date.now(), r = await c.call("wait_for_job", { job: data.job, seconds: 2 }, { progressToken: "p" });
  expect(Date.now() - began).toBeGreaterThan(1900); expect(Date.now() - began).toBeLessThan(6000);
  expect(r).toMatchObject({ failed: false, text: expect.stringMatching(/^Not finished yet. Still being made/), data: { status: "running", step: expect.any(String) } });
  const steps = c.lines.filter((l) => l.method === "notifications/progress").map((l) => l.params);
  expect(steps.length).toBeGreaterThan(1); expect(steps[0]).toMatchObject({ progressToken: "p", total: 2, message: expect.any(String) });
  expect(steps.every((s, i) => !i || s.progress > steps[i - 1].progress)).toBe(true);
  const second = await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "another" });
  expect((await c.call("wait_for_job", { job: second.data.job, seconds: 0 })).text).toMatch(/Waiting for its turn, 1 before it/);
  expect((await c.call("list_jobs")).data.map((j: any) => j.job)).toEqual([data.job, second.data.job]);

  void c.ask("tools/call", { name: "wait_for_job", arguments: { job: data.job, seconds: 200 } }, 777);
  c.write({ method: "notifications/cancelled", params: { requestId: 777 } });
  await c.ask("ping");
  const wait = c.call("wait_for_job", { job: data.job, seconds: 30 });
  expect((await c.call("cancel_job", { job: data.job })).text).toMatch(/is canceled/);
  expect((await wait).text).toMatch(/was canceled/);
  expect((await c.call("cancel_job", { job: data.job })).text).toMatch(/was canceled/);
  expect(c.lines.some((l) => l.id === 777)).toBe(false);
});

test("a job that fails, is paused or needs another kind says what to do", async () => {
  const c = connect(), begin = async (description: string) => (await c.call("create_model", { preset: "xyz", kind: "humanoid", description })).data.job, wait = (job: string) => c.call("wait_for_job", { job, seconds: 20 });
  const broken = await begin("BROKEN"), r = await wait(broken);
  expect(r).toMatchObject({ failed: false, text: expect.stringMatching(/^It failed. continue_job/), data: { status: "failed", message: expect.stringContaining("something broke") } });
  expect((await c.call("continue_job", { job: broken })).text).toMatch(/goes on/);
  expect((await wait(broken)).data.status).toBe("failed");
  expect(await c.call("continue_job", { job: broken, keep_best: true })).toMatchObject({ failed: true, text: "There is no build to keep yet." });
  await c.call("cancel_job", { job: broken });
  const snake = await begin("SNAKE");
  expect((await wait(snake)).data).toMatchObject({ status: "needs_body", kinds: ["humanoid", "quadruped"], message: "A snake has no legs." });
  await c.call("cancel_job", { job: snake });
  const limit = await begin("LIMIT");
  expect((await wait(limit)).text).toMatch(/paused[^]*usage limit/);
  expect((await wait(await begin("late"))).text).toMatch(/another job is paused/);
}, 60_000);

test("a change is a draft beside a saved version until it is made current", async () => {
  const c = connect(), { data: { model } } = await made(c);
  expect((await c.call("save_version", { model, version: 1 })).data.versions).toMatchObject([{ status: "saved", current: true }]);
  const change = await c.call("change_model", { model, request: "longer beard", triangles: 2000 }), done = await c.call("wait_for_job", { job: change.data.job, seconds: 20 });
  expect(done.text).toMatch(/version 1 is still the current one/);
  expect(done.data).toMatchObject({ version: 2, current: false, request: "longer beard" });
  expect((await c.call("export_model", { model, engine: "godot" })).data.version).toBe(1);
  expect((await c.call("export_model", { model, engine: "godot", version: 2 })).data.version).toBe(2);
  expect((await c.call("save_version", { model, version: 2 })).text).toMatch(/Version 2 is saved/);
  expect((await c.call("save_version", { model, version: 1 })).text).toMatch(/Version 1 is saved/);                // back again
  expect((await state()).models[0].versions).toHaveLength(2);
});

test("colors are added to those already painted, and only where they are used", async () => {
  const c = connect(), { data: { model } } = await made(c), paint = (colors: object) => c.call("set_colors", { model, colors });
  expect((await paint({ body: { cloth_blue: "#4f7a3a" } })).data).toMatchObject({ version: 2, status: "saved", current: true });
  const both = await paint({ weapon: { wood: "101010" } });
  expect(both.data.version).toBe(3); expect(both.pictures).toHaveLength(1);
  expect((await c.call("get_model", { model, picture: "none" })).data.colors).toEqual({ body: { cloth_blue: "#4F7A3A", skin: "#E0A177" }, weapon: { wood: "#101010" } });
  expect((await paint({ weapon: { wood: "101010" } })).text).toMatch(/already/);
  expect((await paint({ body: { cloth_blue: "original" }, weapon: { wood: "original" } })).data.request).toBe("Original colors");
  expect(await paint({ body: { steel: "000000" } })).toMatchObject({ failed: true, text: 'The body does not use a color "steel". It uses: cloth_blue, skin.' });
  expect((await paint({ shield: { wood: "000000" } })).text).toMatch(/has no shield. It has: body, weapon/);
  expect((await paint({ body: { skin: "red" } })).text).toMatch(/#RRGGBB/);
  expect(asked.length).toBe(2);                                                                                   // only for the model itself
});

test("gear goes into the hands", async () => {
  const c = connect(), who = (await made(c)).data.model, hammer = (await made(c, { kind: "weapon", description: "a hammer" })).data;
  expect(hammer.kind).toBe("weapon");
  expect((await c.call("equip_gear", { character: who, weapon: hammer.model })).data).toMatchObject({ model: who, version: 2, request: "Hammer in the hand" });
  expect((await c.call("equip_gear", { character: who, weapon: "none" })).data.request).toBe("Nothing in the hand");
  for (const [args, why] of [[{ character: who }, /Name a "weapon"/], [{ character: who, weapon: "nope" }, /no model with the id "nope"/], [{ character: who, shield: hammer.model }, /is not a shield/], [{ character: hammer.model, weapon: hammer.model }, /Only human-shaped/]] as const) {
    const r = await c.call("equip_gear", args);
    expect(r.failed).toBe(true); expect(r.text).toMatch(why);
  }
});

test("a preset is made here and approved by the owner on the page", async () => {
  const c = connect(), asked = await c.call("create_preset", { name: "Dark Sea", description: "gloomy pirates", head: "large", colors: [{ name: "deep sea", value: "#010203" }], item_triangles: 300 });
  const done = await c.call("wait_for_job", { job: asked.data.job, seconds: 20 });
  expect(done.text).toMatch(/owner must look at it and approve/); expect(done.data.page).toMatch(/#\/preset\/dark-sea$/); expect(done.pictures).toHaveLength(2);
  expect((await c.call("list_presets")).data.presets[0]).toMatchObject({ id: "dark-sea", note: expect.stringContaining("Not usable yet") });
  expect(await c.call("create_model", { preset: "dark-sea", kind: "humanoid", description: "x" })).toMatchObject({ failed: true, text: expect.stringContaining("Approve this preset") });
});

test("mistakes are explained in words", async () => {
  const c = connect(), { data: { model } } = await made(c);
  for (const [tool, args, why] of [
    ["get_model", {}, /"model" is missing/], ["get_model", { model: "nope" }, /no model with the id "nope". find_models/], ["get_model", { model, version: 9 }, /has no version 9. It has: 1/], ["get_model", { model: "../jobs" }, /no model/],
    ["wait_for_job", { job: "nope" }, /no job with the id "nope"/], ["wait_for_job", { job: "../models" }, /no job/], ["cancel_job", { job: "nope" }, /no job/], ["continue_job", { job: "nope" }, /no job/], ["wait_for_job", { job: "x", seconds: 9999 }, /from 0 to 300/],
    ["create_model", { preset: "xyz", kind: "dragon", description: "x" }, /"kind" must be one of: humanoid/], ["create_model", { preset: "nope", kind: "humanoid", description: "x" }, /no preset called "nope"/], ["create_model", { preset: "xyz", kind: "humanoid", description: " " }, /must not be empty/],
    ["create_model", { preset: "xyz", kind: "weapon", description: "x", triangles: 9000 }, /50 to 5,000/], ["create_model", { preset: "xyz", kind: "humanoid", description: "x", hat: 1 }, /There is no "hat" here/], ["create_model", { preset: "xyz", kind: "shield", description: "x", options: { height: "tall" } }, /does not exist here/],
    ["change_model", { model, request: "" }, /must not be empty/], ["save_version", { model, version: 9 }, /no version 9/], ["export_model", { model, engine: "doom" }, /must be one of/], ["export_model", { model: "nope", engine: "godot" }, /no model/], ["find_models", { limit: 1.5 }, /must be an integer, not 1.5/],
  ] as const) {
    const r = await c.call(tool, args);
    expect(r.failed, `${tool} ${JSON.stringify(args)}: ${r.text}`).toBe(true); expect(r.text).toMatch(why); expect(r.text.length).toBeLessThan(300);
  }
  problems.push({ what: "blender", state: "missing", message: "Blender is missing." });
  expect(await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "y" })).toMatchObject({ failed: true, text: "Blender is missing." });
  expect((await state()).jobs).toEqual([]);
});

test("reference pictures come only from the project, and only pictures", async () => {
  const c = connect(), ask = (path: string, client = c) => client.call("create_model", { preset: "xyz", kind: "humanoid", description: "HANG", images: [path] });
  const outside = join(home, "private.png"), link = join(project, "link.png"), text = join(project, "secret.png"), good = join(project, "a.png");
  writeFileSync(outside, PNG); symlinkSync(outside, link); writeFileSync(text, "password"); writeFileSync(good, PNG);
  for (const [path, why] of [["a.png", /full path/], [join(project, "no.png"), /no file at/], [outside, /outside the folders/], [link, /outside the folders/], [text, /not a PNG/], [project, /outside the folders/]] as const) { const r = await ask(path); expect(r.failed).toBe(true); expect(r.text).toMatch(why); }
  expect((await ask(outside, connect({}, "/"))).text).toMatch(/AGINE_IMAGES/);
  expect((await state()).jobs).toEqual([]);
  expect((await ask(good)).failed).toBe(false);
  expect((await state()).jobs[0].images).toEqual(["images/1.png"]);
  expect((await ask(outside, connect({ AGINE_IMAGES: home }, "/"))).text).toMatch(/already there/);                    // opened by the owner. The same picture, so the same job
});

test("without the app, or with another program at its address, nothing is sent and the way out is named", async () => {
  const other = createServer((q, r) => { got.push(`${q.method} ${q.url}`); r.end("hello"); }), got: string[] = [];
  await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
  const port = String((other.address() as AddressInfo).port), make = { preset: "xyz", kind: "humanoid", description: "x" };
  const wrong = await connect({ AGINE_PORT: port }).call("create_model", make);
  expect(wrong).toMatchObject({ failed: true, text: expect.stringContaining("is not Agine") }); expect(got).toEqual(["GET /"]);
  other.close(); other.closeAllConnections();
  const c = connect({ AGINE_PORT: port });
  expect((await c.ask("tools/list")).result.tools.length).toBeGreaterThan(5);
  for (const [name, args] of [["find_models", {}], ["create_model", make], ["wait_for_job", { job: "x" }], ["export_model", { model: "x", engine: "godot" }]] as const) expect(await c.call(name, args)).toMatchObject({ failed: true, text: expect.stringMatching(/^Agine is not running at .*npm start -- --no-open/) });
  expect((await connect({ AGINE_URL: "http://example.com:80" }).call("find_models")).text).toMatch(/not an address of Agine on this computer/);
  expect((await connect({ AGINE_PORT: "", AGINE_URL: app.url.replace("127.0.0.1", "localhost") }).call("find_models")).failed).toBe(false);
});

test("a schema check names the place of the mistake", () => {
  const s = { type: "object", properties: { a: { type: "array", items: { type: "object", properties: { b: { type: "number", minimum: 1, maximum: 2 } }, additionalProperties: false }, maxItems: 1 } }, additionalProperties: false } as const;
  expect(check(s, { a: [{ b: 1.5 }] })).toBeUndefined();
  expect(check(s, { a: [{ b: 3 }] })).toBe('"a[0].b" must be from 1 to 2.'); expect(check(s, { a: [{}, {}] })).toMatch(/at most 1/); expect(check(s, [])).toBe("The input must be an object, not array.");
  expect(check(s, { constructor: 1 })).toMatch(/no "constructor"/);
});

test("an agent can ask for a careful model, and gets a quick one otherwise", async () => {
  const c = connect();
  expect((await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "an old smith", pace: "sloppy" })).failed).toBe(true);
  for (const [pace, variation] of [[undefined, 1], ["careful", 2]] as const) {
    const r = await c.call("create_model", { preset: "xyz", kind: "humanoid", description: "an old smith", variation, ...(pace ? { pace } : {}) });
    expect(r.failed, r.text).toBe(false);
    expect(JSON.parse(readFileSync(join(home, "jobs", r.data.job, "job.json"), "utf8")).pace).toBe(pace ?? "quick");
  }
});
