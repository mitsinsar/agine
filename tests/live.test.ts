import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { ClaudeOptions } from "../src/claude.ts";
import { continueJob, createChange, createJob, type JobState } from "../src/job.ts";
import { drawPreview, Live, readGlb, worthDrawing, type LiveView } from "../src/live.ts";
import { ROOT, WINDOWS } from "../src/paths.ts";
import { fakeBuild, leftovers, xyz } from "./helpers.ts";

let dir: string;
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 1000 && !ok(); i++) await wait(10); expect(ok()).toBe(true); };

const HEAD = 'META = {"name": "Test", "tags": ["a"], "weapon_type": "unarmed"}\nBUILD = {"leg": .6, "shoulder_x": .28, "torso": .44, "arm": .56, "hip_x": .11}\ndef body(m, b):\n';
const block = (n: number) => `    m.block((.1, .1, .1), "steel", "chest", c=.0${n})\n`;

/** A drawing that takes as long as the test wants. */
function setup() {
  const drawn: { text: string; signal: AbortSignal; finish: (glb?: string) => void }[] = [], told: (LiveView | undefined)[] = [];
  let now = 0, most = 0;
  const live = new Live({
    dir, script: join(dir, "character.py"), presetDir: xyz, restMs: 30, onLive: (v) => told.push(v),
    draw: async ({ text, signal }) => {
      most = Math.max(most, ++now);
      try { return await new Promise<Buffer | undefined>((yes, no) => { drawn.push({ text, signal: signal!, finish: (g) => yes(g === undefined ? undefined : Buffer.from(g)) }); signal!.addEventListener("abort", () => setTimeout(() => no(signal!.reason), 20)); }); }
      finally { now--; }
    },
  });
  return { live, drawn, told, most: () => most, say: (text: string, done = false) => live.draft(join(dir, "character.py"), text, done) };
}

test("one preview at a time, always of the newest whole lines", async () => {
  const t = setup();
  for (const text of ["# hi\n", HEAD, HEAD + "    m.block("]) t.say(text);
  await wait(20);
  expect(t.drawn).toHaveLength(0);                                                        // nothing to see yet
  for (let i = 1; i < 8; i++) t.say(HEAD + [1, 2, 3, 4, 5, 6, 7].slice(0, i).map(block).join("") + "    m.bl");
  await until(() => t.drawn.length === 1);
  expect(t.drawn[0]!.text).toBe(HEAD + block(1));
  await wait(60);
  expect(t.drawn).toHaveLength(1);
  t.drawn[0]!.finish("one");
  await until(() => t.drawn.length === 2);
  expect(t.drawn[1]!.text).toBe(HEAD + [1, 2, 3, 4, 5, 6, 7].map(block).join(""));
  t.drawn[1]!.finish("two");
  await wait(80);
  expect(t.drawn).toHaveLength(2);                                                        // no new text, nothing to do
  expect(t.told.map((v) => [v!.n, v!.glb.toString()])).toEqual([[1, "one"], [2, "two"]]);
  expect(t.most()).toBe(1);
  await t.live.end();
  expect(t.told.at(-1)).toBeUndefined();
});

test("a failed or unchanged preview keeps the last good one", async () => {
  const t = setup();
  let text = HEAD;
  for (const [i, glb] of ["one", undefined, "one", "two"].entries()) {
    t.say(text += block(i + 1));
    await until(() => t.drawn.length === i + 1);
    t.drawn[i]!.finish(glb);
    await wait(5);
  }
  await until(() => t.told.length === 2);
  expect(t.told.map((v) => v?.n)).toEqual([1, 2]);
  await t.live.end();
});

test("the real build stops a preview at once, and what it drew is not shown", async () => {
  const t = setup();
  t.say(HEAD + block(1));
  await until(() => t.drawn.length === 1);
  t.drawn[0]!.finish("one");
  await until(() => t.told.length === 1);
  t.say(HEAD + block(1) + block(2));
  await until(() => t.drawn.length === 2);
  t.live.pause();
  expect(t.drawn[1]!.signal.aborted).toBe(true);
  t.drawn[1]!.finish("late");
  await wait(60);
  expect(t.told).toHaveLength(1);                                                         // the last one stays until the build is there
  t.live.clear();
  expect(t.told.at(-1)).toBeUndefined();
  t.say(HEAD + block(3));                                                                 // written again from the start in the next round
  await until(() => t.drawn.length === 3);
  t.drawn[2]!.finish("three");
  await until(() => t.told.length === 3);
  expect(t.told.at(-1)!.n).toBe(2);
  await t.live.end();
});

test("a script that is written again starts over, after the old preview is gone", async () => {
  const t = setup();
  t.say(HEAD + block(1) + block(2));
  await until(() => t.drawn.length === 1);
  t.say(HEAD + block(3));
  await until(() => t.drawn.length === 2);
  expect(t.drawn[0]!.signal.aborted).toBe(true);
  expect(t.drawn[1]!.text).toBe(HEAD + block(3));
  expect(t.most()).toBe(1);
  await t.live.end();
  t.say(HEAD + block(3) + block(4));
  await wait(60);
  expect(t.drawn).toHaveLength(2);                                                        // ended is ended
});

test("only the script itself is followed", async () => {
  const t = setup(), text = HEAD + block(1);
  mkdirSync(join(dir, "reference"));
  for (const f of ["reference/character.py", "notes.py", "/nowhere/character.py", "../character.py"]) t.live.draft(f, text, true);
  await wait(30);
  expect(t.drawn).toHaveLength(0);
  t.live.draft("character.py", text, true);
  await until(() => t.drawn.length === 1);
  await t.live.end();
});

test("only a new shape is worth drawing", () => {
  expect(worthDrawing("", HEAD)).toBe(false);
  expect(worthDrawing("", HEAD + block(1))).toBe(true);
  expect(worthDrawing(HEAD, `${HEAD}    x = 1\n    # and now\n`)).toBe(false);
  expect(worthDrawing("", "def helper(m):\n    m.block(1)\n")).toBe(false);
});

test("a file made by generated code is only passed on when it is a complete model", () => {
  const glb = (json: unknown) => {
    const text = Buffer.from(JSON.stringify(json)), out = Buffer.alloc(20 + text.length);
    out.write("glTF"); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(text.length, 12); out.write("JSON", 16); text.copy(out, 20);
    return out;
  }, at = join(dir, "live.glb"), good = glb({ meshes: [{}] });
  const seen = (data: Buffer | string) => { rmSync(at, { force: true }); writeFileSync(at, data); return readGlb(at); };
  expect(readGlb(at)).toBeUndefined();
  expect(seen(good)).toEqual(good);
  for (const bad of ["", "secret", Buffer.concat([good, Buffer.from("more")]), glb({ meshes: [] }), glb(null), glb({ meshes: [{}], images: [{ uri: "https://example.com/x.png" }] }), glb({ meshes: [{}], buffers: [{ uri: "/api/state" }] })]) expect(seen(bad)).toBeUndefined();
  rmSync(at); writeFileSync(join(dir, "other"), good); symlinkSync(join(dir, "other"), at);
  expect(readGlb(at)).toBeUndefined();
  if (!WINDOWS) {
    rmSync(at); execFileSync("mkfifo", [at]);
    expect(readGlb(at)).toBeUndefined();                                                  // and does not wait forever for someone to write
  }
  rmSync(at); mkdirSync(at);
  expect(readGlb(at)).toBeUndefined();
});

const nodes = (glb: Buffer) => (JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))).nodes as { name: string; mesh?: number }[]).filter((n) => n.mesh !== undefined).map((n) => n.name).sort();
const draw = (text: string, more = {}) => drawPreview({ text, dir, presetDir: xyz, ...more });

test("half a script becomes a model, in a folder that is gone afterwards", async () => {
  const example = readFileSync(join(xyz, "example.py"), "utf8"), half = await draw(example.slice(0, 2500)), whole = await draw(example);
  expect(nodes(half!)).toEqual(["body"]);
  expect(nodes(whole!)).toEqual(["body", "shield", "weapon"]);
  expect(whole!.length).toBeGreaterThan(half!.length);
  expect(nodes((await draw(readFileSync(join(ROOT, "presets/base/item.py"), "utf8"), { item: true }))!)).toEqual(["item"]);
  expect(await draw("x = (\n")).toBeUndefined();
  expect(readdirSync(dir)).toEqual([]);
});

test("a preview is locked in like a build: no files outside its folder, no network, no other program", async () => {
  const out = join(homedir(), "agine-live-escape.txt");
  writeFileSync(join(dir, "job.json"), "{}");
  // an escape that works adds a shape, and one that fails in another way than being forbidden loses the last one
  const tries = [`open(${JSON.stringify(out)}, "w")`, `open(${JSON.stringify(join(dir, "job.json"))}, "w")`, `os.listdir(${JSON.stringify(WINDOWS ? homedir() : join(homedir(), ".ssh"))})`, WINDOWS ? `subprocess.run(["cmd.exe", "/c", "exit"])` : `subprocess.run(["/usr/bin/true"])`, `socket.create_connection(("1.1.1.1", 443), 3)`];
  const lines = tries.map((t) => `    try: ${t}; m.block((1, 1, 1), "steel", "chest")\n    except OSError as e:\n        if not isinstance(e, PermissionError) and getattr(e, "winerror", 0) != 367: raise\n`).join("");
  const plain = await draw(HEAD + block(1) + block(2)), locked = await draw(HEAD.replace("def body", "import os, subprocess, socket\ndef body") + block(1) + lines + block(2));
  expect(locked!.length).toBe(plain!.length);
  expect(existsSync(out)).toBe(false);
  expect(readFileSync(join(dir, "job.json"), "utf8")).toBe("{}");
});

test("a preview that hangs is stopped with everything it started", async () => {
  const stop = new AbortController(), began = Date.now(), run = draw(`${HEAD}    for i in iter(int, 1): pass\n`, { signal: stop.signal });
  setTimeout(() => stop.abort(), 1500);
  await expect(run).rejects.toThrow(/abort/i);
  expect(Date.now() - began).toBeLessThan(3500);
  expect(readdirSync(dir)).toEqual([]);
  expect(leftovers(dir)).toBe("");
});

/** A job whose Claude writes in pieces, with the real previews. */
async function job(home: string, start: JobState, claude: (o: ClaudeOptions) => Promise<void>, more = {}) {
  const told: (number | undefined)[] = [];
  const end = await continueJob(start, { home, presetDir: xyz, onLive: (v) => told.push(v?.n), ...more }, { claude: async (o) => { await claude(o); return { sessionId: "s", text: "ok", costUsd: 1 }; }, build: fakeBuild });
  return { told, end };
}

test("a job shows previews until its build is there, and nothing of them is left", async () => {
  let turns = 0;
  const start = createJob({ home: dir, presetDir: xyz, description: "a smith" }), folder = join(dir, "jobs", start.id);
  const { told, end } = await job(dir, start, async (o) => {
    if (turns++) return;
    const file = join(o.cwd, "character.py"), text = HEAD + block(1);
    o.onDraft!(file, text, false);
    await until(() => existsSync(join(folder, "live/character.py")));
    await wait(WINDOWS ? 9000 : 2500);                                                    // a slow PC needs longer for the preview
    writeFileSync(file, text + block(2));
    o.onDraft!(file, text + block(2), true);                                              // its preview is cut short by the build
  });
  expect(end.status).toBe("done");
  expect(told).toEqual([1, undefined]);
  expect(readdirSync(folder).sort()).toEqual(["character.py", "job.json", "reference", "rounds"]);
  expect(readFileSync(join(folder, "job.json"), "utf8")).not.toContain('"live"');
});

test("canceling a job in the middle of a preview leaves no folder and no Blender", async () => {
  const stop = new AbortController(), start = createChange({ home: dir, presetDir: xyz, request: "new", script: "x", version: 1, model: { id: "m", workJob: createJob({ home: dir, presetDir: xyz, description: "a smith" }).id, description: "a smith" } });
  const folder = join(dir, "jobs", start.id, "live");
  const { told, end } = await job(dir, start, async (o) => {
    o.onDraft!(join(o.cwd, "character.py"), `${HEAD}    for i in iter(int, 1): pass\n`, false);
    await until(() => existsSync(folder));
    stop.abort();
    o.signal!.throwIfAborted();
  }, { signal: stop.signal });
  expect(end.status).toBe("interrupted");
  expect(told).toEqual([]);
  expect(existsSync(folder)).toBe(false);
  expect(leftovers(dir)).toBe("");
});
