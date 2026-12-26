import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { describe, runJob, type Status } from "./job.ts";
import { isItemKind, ITEM_KINDS, readTriangles, USUAL_PACE } from "./options.ts";
import { home, ROOT } from "./paths.ts";
import { PHASE_WORDS } from "./phases.ts";
import { blenderTrouble } from "./setup.ts";

const ENDINGS: Record<Status, string> = {
  queued: "", canceled: "Canceled.", needs_body: "This character needs another body type.",
  running: "", done: "Done. Every check passed.", done_with_problems: "Finished, but some problems are left.",
  failed: "It did not work.", interrupted: "Stopped.", paused: "Paused.",
};

const { values, positionals } = parseArgs({ allowPositionals: true, options: { preset: { type: "string", default: "xyz" }, kind: { type: "string" }, triangles: { type: "string" }, careful: { type: "boolean" } } });
const description = positionals.join(" "), presetDir = join(ROOT, "presets", values.preset), body = values.kind;
if (!description.trim()) fail('Describe the character, for example: npm run generate -- "old blacksmith with a huge hammer"');
if (!/^[a-z0-9_-]+$/i.test(values.preset) || !existsSync(join(presetDir, "preset.json"))) fail(`There is no preset called "${values.preset}".`);

if (body && !isItemKind(body) && !["humanoid", "quadruped"].includes(body)) fail(`There is no kind called "${body}". Choose from: humanoid, quadruped, ${ITEM_KINDS.join(", ")}.`);
try { readTriangles(values.triangles && Number(values.triangles), body); } catch (e) { fail((e as Error).message); }
const trouble = await blenderTrouble();
if (trouble) fail(trouble.message);
for (const s of [process.stdout, process.stderr]) s.on("error", () => { /* the terminal was closed */ });

const stop = new AbortController(), start = Date.now();
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => stop.abort());
const clock = () => { const s = Math.round((Date.now() - start) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const say = (text: string) => console.log(`[${clock()}] ${text}`);
let told = 0;
const job = await runJob({
  description, presetDir, ...(body ? { body } : {}), ...(values.triangles ? { triangles: Number(values.triangles) } : {}), pace: values.careful ? "careful" : USUAL_PACE, home: home(), signal: stop.signal, onStep: (p) => say(PHASE_WORDS[p]),
  onSave: (j) => { for (const r of j.rounds.slice(told)) say(describe(r)); told = j.rounds.length; },
});
const dir = join(home(), "jobs", job.id), round = job.rounds.find((r) => r.n === job.bestRound);
console.log(`\n${ENDINGS[job.status]}${job.message ? ` ${job.message}` : ""}`);
if (round) for (const f of round.failed) console.log(`- ${f.detail}`);
console.log(`${isItemKind(body) ? "Model" : "Character"}: ${round ? join(dir, "rounds", String(round.n)) : "none"}`);
console.log(`Job folder: ${dir}`);
console.log(`Rounds: ${job.rounds.length}. Time: ${clock()}. Cost at API prices: $${job.costUsd.toFixed(2)}`);
process.exitCode = job.status === "done" ? 0 : 1;

function fail(message: string): never { console.error(message); process.exit(2); }
