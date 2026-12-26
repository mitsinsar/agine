import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ClaudeError, type ClaudeOptions } from "../src/claude.ts";
import { saveJob } from "../src/job.ts";
import { Library } from "../src/library.ts";
import { Presets } from "../src/presets.ts";
import { Queue } from "../src/queue.ts";
import { fakeBuild } from "./helpers.ts";

let home: string, library: Library, presets: Presets, queues: Queue[];
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); library = new Library(home, async (p) => rmSync(p, { recursive: true })); presets = new Presets(home); presets.seed(); queues = []; });
afterEach(async () => { for (const q of queues) await q.stop(); rmSync(home, { recursive: true, force: true }); });

/** Writes a new script on the first turn of each job and is satisfied on the second. "hang" waits until it is stopped, "limit" hits the usage limit. */
let running = 0, most = 0;
const order: string[] = [];
async function claude(o: ClaudeOptions) {
  running++; most = Math.max(most, running);
  try {
    await new Promise((r) => setTimeout(r, 5));
    o.signal!.throwIfAborted();
    if (/\nhang\n/.test(o.prompt)) await new Promise((_, no) => o.signal!.addEventListener("abort", () => no(o.signal!.reason)));
    if (/\nlimit\n/.test(o.prompt) && limited) throw new ClaudeError("usage_limit", "Limit reached.");
    if (!o.prompt.includes("was built")) { order.push(/<(?:description|request)>\n(.*)\n/.exec(o.prompt)?.[1] ?? "?"); writeFileSync(join(o.cwd, "character.py"), `# ${Math.random()}`); }
    return { sessionId: "s-1", text: "ok", costUsd: 1 };
  } finally { running--; }
}
let limited = true;
function open() { const q = new Queue(home, library, presets, { claude, build: fakeBuild }); queues.push(q); q.start(); return q; }
const add = (q: Queue, description: string, requestId?: string) => q.create({ preset: "xyz", description, ...(requestId ? { requestId } : {}) });
const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true); };
const status = (q: Queue, id: string) => q.get(id)?.status;

test("one at a time, in order, each ending in the library", async () => {
  most = 0; order.length = 0;
  const q = open(), jobs = ["one", "two", "three"].map((d) => add(q, d));
  expect(new Set(jobs.map((j) => j.id)).size).toBe(3);
  await until(() => library.list().length === 3);
  expect(most).toBe(1);
  expect(order).toEqual(["one", "two", "three"]);
  await until(() => q.list().length === 0);                                 // finished work is in the library, not in the list
});

test("a double click makes one job", () => {
  const q = open();
  expect(add(q, "one", "r-1").id).toBe(add(q, "one", "r-1").id);
  expect(q.list()).toHaveLength(1);
});

test("a running and a waiting job can be canceled, and the next one goes on", async () => {
  const q = open(), a = add(q, "hang"), b = add(q, "two"), c = add(q, "three");
  await until(() => status(q, a.id) === "running");
  await q.cancel(b.id);
  await q.cancel(a.id);
  await until(() => library.list().length === 1);
  expect(library.list()[0]!.description).toBe("three");
  expect(status(q, c.id)).not.toBe("canceled");
  expect(q.list()).toEqual([]);
});

test("the usage limit pauses the job and holds the others until Continue", async () => {
  limited = true;
  const q = open(), a = add(q, "limit"), b = add(q, "two");
  await until(() => status(q, a.id) === "paused");
  await new Promise((r) => setTimeout(r, 50));
  expect(status(q, b.id)).toBe("queued");
  expect(q.held).toBe("Limit reached.");
  limited = false;
  q.continue(a.id);
  await until(() => library.list().length === 2);
  expect(q.held).toBeUndefined();
});

test("closing the app marks the running job interrupted and keeps the waiting ones", async () => {
  const q = open(), a = add(q, "hang"), b = add(q, "two");
  await until(() => status(q, a.id) === "running");
  await q.stop();
  expect(JSON.parse(readFileSync(join(home, "jobs", a.id, "job.json"), "utf8")).status).toBe("interrupted");
  const again = open();
  expect(status(again, a.id)).toBe("interrupted");
  await until(() => library.list().length === 1);
  expect(library.list()[0]!.description).toBe("two");
  expect(b.id).toBeTruthy();
});

test("a job that was running when the Mac went down is marked interrupted", () => {
  const q = new Queue(home, library, presets, { claude, build: fakeBuild });
  const job = add(q, "one");
  saveJob(home, { ...job, status: "running" });
  expect(status(open(), job.id)).toBe("interrupted");
});

test("a result that was not yet in the library when the app closed is added at the start", async () => {
  const q = open(), job = add(q, "one");
  await until(() => q.list().length === 0);
  await q.stop();
  rmSync(join(home, "models"), { recursive: true });
  const file = join(home, "jobs", job.id, "job.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), filed: undefined }));
  open();
  expect(library.list()).toHaveLength(1);
  expect(library.list()[0]!.workJob).toBe(job.id);
});

test("a change becomes a new version; a second change has to wait for the first", async () => {
  const q = open();
  add(q, "one");
  await until(() => library.list().length === 1);
  const m = library.list()[0]!;
  q.change({ model: m.id, version: 1, request: "longer beard" });
  expect(() => q.change({ model: m.id, version: 1, request: "other" })).toThrow(/already/i);
  await until(() => library.get(m.id).versions.length === 2);
  await until(() => q.list().length === 0);
  expect(library.get(m.id).versions[1]).toMatchObject({ request: "longer beard", status: "draft" });
});

test("a deleted model's jobs stop with it", async () => {
  const q = open();
  add(q, "one");
  await until(() => library.list().length === 1);
  const m = library.list()[0]!, job = q.change({ model: m.id, version: 1, request: "hang" });
  await until(() => status(q, job.id) === "running");
  await q.removeModel(m.id);
  expect(library.list()).toEqual([]);
  expect(existsSync(join(home, "jobs", job.id))).toBe(false);
  expect(q.list()).toEqual([]);
});

test("listeners hear about changes", async () => {
  const q = open();
  let heard = 0;
  q.on(() => { heard++; });
  add(q, "one");
  await until(() => library.list().length === 1);
  expect(heard).toBeGreaterThan(3);
});

test("only bodies the preset can build are accepted", async () => {
  const queue = open();
  expect(() => queue.create({ preset: "xyz", description: "x", body: "snake" })).toThrow(/body/i);
  expect(queue.create({ preset: "xyz", description: "x", body: "quadruped" })).toMatchObject({ body: "quadruped", bodies: ["humanoid", "quadruped"] });
});

test("a running job says what it is doing and since when", async () => {
  const queue = open(), started = Date.now(), { id } = queue.create({ preset: "xyz", description: "hang" });
  for (let i = 0; i < 100 && !queue.list()[0]?.step; i++) await new Promise((r) => setTimeout(r, 5));
  const job = queue.list().find((j) => j.id === id)!;
  expect(job.step).toBe("reading");
  expect(job.stepSince).toBeGreaterThanOrEqual(started);
  expect(job.began).toBeGreaterThanOrEqual(started);
  await queue.cancel(id);
});

test("the time of a job counts what it did before it was continued, and its phase starts at zero", async () => {
  const q = new Queue(home, library, presets, { claude, build: fakeBuild }), job = add(q, "hang");
  saveJob(home, { ...job, status: "interrupted", seconds: 600 });
  const again = open(), now = Date.now();
  again.continue(job.id);
  await until(() => !!again.list()[0]?.step);
  const j = again.list()[0]!;
  expect(now - j.began!).toBeGreaterThan(599_000);
  expect(now - j.stepSince!).toBeLessThan(5000);
  await again.cancel(job.id);
  expect(JSON.parse(readFileSync(join(home, "jobs", job.id, "job.json"), "utf8"))).not.toHaveProperty("began");
});

test("the only version of a model cannot be discarded while a change waits, so no hidden job holds the queue", async () => {
  const q = open(), a = add(q, "one");
  await until(() => library.list().length === 1 && !q.list().length);
  limited = true;
  const c = q.change({ model: a.id, version: 1, request: "limit" });
  await until(() => status(q, c.id) === "paused");
  await expect(q.discardVersion(a.id, 1)).rejects.toThrow(/in progress/);
  expect(library.list()).toHaveLength(1);
  await q.cancel(c.id);
  await q.discardVersion(a.id, 1);
  expect(library.list()).toEqual([]);
});

test("a good build can be kept when the job cannot go on", async () => {
  const q = new Queue(home, library, presets, { build: fakeBuild, claude: async (o) => {
    if (o.prompt.includes("was built")) throw new ClaudeError("usage_limit", "Limit reached.");
    writeFileSync(join(o.cwd, "character.py"), "# one");
    return { sessionId: "s-1", text: "ok", costUsd: 1 };
  } });
  queues.push(q); q.start();
  const a = add(q, "one");
  await until(() => status(q, a.id) === "paused");
  q.keep(a.id);
  expect(library.get(a.id).versions).toMatchObject([{ n: 1, status: "draft" }]);
  expect(q.list()).toEqual([]);
  expect(q.held).toBeUndefined();
});

test("a job without a build has nothing to keep", async () => {
  limited = true;
  const q = open(), a = add(q, "limit");
  await until(() => status(q, a.id) === "paused");
  expect(() => q.keep(a.id)).toThrow(/no build/i);
});
