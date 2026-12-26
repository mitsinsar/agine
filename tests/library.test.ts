import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Library } from "../src/library.ts";
import { FILES, finishedChange, finishedJob, report } from "./helpers.ts";

let home: string, library: Library;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agine-")));
  mkdirSync(join(home, "trash"));
  library = new Library(home, async (path) => renameSync(path, join(home, "trash", `${readdirSync(join(home, "trash")).length}-${basename(path)}`)));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("a finished job becomes a draft with every file", () => {
  const job = finishedJob(home), m = library.addVersion(job)!;
  expect(m).toMatchObject({ name: "Old Smith", tags: ["old", "smith"], weapon: "heavy", body: "humanoid", preset: "xyz", presetVersion: 1, current: 1, description: "an old blacksmith", workJob: job.id, sessionId: "s-1" });
  expect(m.versions).toMatchObject([{ n: 1, status: "draft", problems: [], jobId: job.id }]);
  expect(readdirSync(library.versionDir(m.id, 1)).sort()).toEqual([...FILES, "report.json"].sort());
  expect(library.list()).toEqual([m]);
});

test("the same job never makes two versions", () => {
  const job = finishedJob(home);
  library.addVersion(job);
  expect(library.addVersion(job)!.versions).toHaveLength(1);
  expect(library.list()).toHaveLength(1);
});

test("a job without a result adds nothing", () => {
  expect(library.addVersion(finishedJob(home, { status: "failed", bestRound: undefined, rounds: [] }))).toBeUndefined();
  expect(library.list()).toEqual([]);
});

test("problems that are left travel with the version", () => {
  const checks = [{ id: "floor", ok: false, detail: "foot in the floor", warn_only: false }, { id: "cloth_legs", ok: false, detail: "x", warn_only: true }];
  const m = library.addVersion(finishedJob(home, { status: "done_with_problems" }, report({ ok: false, checks })))!;
  expect(m.versions[0]!.problems).toEqual(["foot in the floor"]);
});

test("a change stays a draft beside the current version until it is saved", async () => {
  const first = library.addVersion(finishedJob(home))!;
  library.save(first.id, 1);
  const m = library.addVersion(finishedChange(home, first.id, first.workJob, 2))!;
  expect(m).toMatchObject({ id: first.id, current: 1, sessionId: "s-2", sessionCost: 3 });
  expect(m.versions).toMatchObject([{ n: 1, status: "saved" }, { n: 2, status: "draft", request: "longer beard" }]);
  expect(library.save(m.id, 2)).toMatchObject({ current: 2 });
  expect(library.restore(m.id, 1)).toMatchObject({ current: 1 });
  await expect(library.discard(m.id, 2)).rejects.toThrow(/saved/);
});

test("a change to an unsaved draft becomes the one that is shown", () => {
  const first = library.addVersion(finishedJob(home))!;
  expect(library.addVersion(finishedChange(home, first.id, first.workJob, 2))).toMatchObject({ current: 2 });
});

test("names the owner chose are not replaced by a change", () => {
  const m = library.addVersion(finishedJob(home))!;
  library.update(m.id, { name: "  Bertram ", tags: ["Smith", "smith", " "], description: "old" });
  expect(library.get(m.id)).toMatchObject({ name: "Bertram", tags: ["Smith"], description: "old" });
  expect(library.addVersion(finishedChange(home, m.id, m.workJob, 2))).toMatchObject({ name: "Bertram", tags: ["Smith"] });
  expect(() => library.update(m.id, { name: " " })).toThrow(/name/i);
});

test("a copy that stops halfway leaves no version", () => {
  const job = finishedJob(home);
  rmSync(join(home, "jobs", job.id, "rounds/1/motion.png"));
  expect(() => library.addVersion(job)).toThrow();
  expect(library.list()).toEqual([]);
});

test("discarding a draft moves it to the Trash, and the model with it when nothing is left", async () => {
  const m = library.addVersion(finishedJob(home))!;
  library.addVersion(finishedChange(home, m.id, m.workJob, 2));
  expect(await library.discard(m.id, 2)).toMatchObject({ current: 1, versions: [{ n: 1 }] });
  expect(await library.discard(m.id, 1)).toBeUndefined();
  expect(library.list()).toEqual([]);
  expect(readdirSync(join(home, "trash")).length).toBe(3);                  // both, and the work folder
});

test("a discarded version's number is not used again", async () => {
  const m = library.addVersion(finishedJob(home))!;
  library.addVersion(finishedChange(home, m.id, m.workJob, 2));
  await library.discard(m.id, 2);
  expect(library.addVersion(finishedChange(home, m.id, m.workJob, 3))!.versions.map((v) => v.n)).toEqual([1, 3]);
});

test("deleting moves the model and its work to the Trash", async () => {
  const m = library.addVersion(finishedJob(home))!;
  await library.remove(m.id);
  expect(existsSync(join(home, "models", m.id))).toBe(false);
  expect(existsSync(join(home, "jobs", m.workJob))).toBe(false);
  expect(readdirSync(join(home, "trash"))).toHaveLength(2);
});

test("a damaged model does not hide the others", () => {
  library.addVersion(finishedJob(home));
  const bad = library.addVersion(finishedJob(home))!;
  writeFileSync(join(home, "models", bad.id, "model.json"), "{");
  expect(library.list()).toHaveLength(1);
});

test("newest first", () => {
  const a = library.addVersion(finishedJob(home))!, b = library.addVersion(finishedJob(home))!;
  const file = join(home, "models", a.id, "model.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), changed: "2020-01-01T00:00:00Z" }));
  expect(library.list().map((m) => m.id)).toEqual([b.id, a.id]);
});

test.each(["..", "../jobs", "a/b", "", "."])("the id %j is refused", (id) => { expect(() => library.get(id)).toThrow(/no model/i); });

test("each version keeps its own weapon and body, and the model shows those of the current one", async () => {
  const meta = report().meta, first = library.addVersion(finishedJob(home))!;
  library.save(first.id, 1);
  const wolf = report({ meta: { ...meta, weapon_type: "", body: "quadruped" } });
  const m = library.addVersion(finishedChange(home, first.id, first.workJob, 2, wolf))!;
  expect(m).toMatchObject({ weapon: "heavy", body: "humanoid", versions: [{ weapon: "heavy", body: "humanoid" }, { weapon: "", body: "quadruped" }] });
  expect(library.save(m.id, 2)).toMatchObject({ weapon: "", body: "quadruped" });
  expect(library.restore(m.id, 1)).toMatchObject({ weapon: "heavy", body: "humanoid" });
});

test("a model from before versions had a weapon still shows it", () => {
  const m = library.addVersion(finishedJob(home))!, file = join(home, "models", m.id, "model.json");
  const { weapon: _w, body: _b, ...v } = m.versions[0]!;
  writeFileSync(file, JSON.stringify({ ...m, versions: [v] }));
  expect(library.get(m.id).versions[0]).toMatchObject({ weapon: "heavy", body: "humanoid" });
});
