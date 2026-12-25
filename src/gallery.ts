import { build } from "esbuild";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Report } from "./blender.ts";
import type { JobState } from "./job.ts";
import { home as defaultHome, ROOT } from "./paths.ts";

export type Entry = {
  id: string; name: string; description: string; weapon: string; problems: string[]; triangles: number; height: number;
  rounds: number; minutes: number; cost: number; glb: string;
};

/** Writes one page with the chosen characters and everything it needs inside, so it opens without a network. */
export async function writeGallery(home: string, ids: string[], file: string) {
  if (!ids.length) throw new Error("Give at least one job id.");
  const entries = ids.map((id) => entry(home, id));
  const page = await build({
    entryPoints: [join(ROOT, "src/gallery-page.ts")], bundle: true, write: false, minify: true, format: "iife", target: "es2022", legalComments: "none",
  });
  // "<" is escaped so no text inside can end the script element
  const data = JSON.stringify(entries).replaceAll("<", "\\u003c");
  const code = page.outputFiles[0]!.text.replaceAll("</script", "<\\/script").replaceAll("<script", "<\\script");
  writeFileSync(file, HTML.replace("/*DATA*/", () => `window.CHARACTERS=${data}`).replace("/*CODE*/", () => code));
  return file;
}

function entry(home: string, id: string): Entry {
  const dir = join(home, "jobs", id);
  if (!/^[a-z0-9-]+$/.test(id) || !existsSync(join(dir, "job.json"))) throw new Error(`There is no job called "${id}".`);
  const job: JobState = JSON.parse(readFileSync(join(dir, "job.json"), "utf8"));
  if (!job.bestRound) throw new Error(`Job "${id}" has no finished character.`);
  const round = join(dir, "rounds", String(job.bestRound));
  const report: Report = JSON.parse(readFileSync(join(round, "report.json"), "utf8"));
  return {
    id, name: report.meta.name, description: job.description, weapon: report.meta.weapon_type,
    problems: report.checks.filter((c) => !c.ok && !c.warn_only).map((c) => c.detail), triangles: report.triangles, height: report.height,
    rounds: job.rounds.length, minutes: Math.round(job.seconds / 60), cost: job.costUsd, glb: readFileSync(join(round, "character.glb")).toString("base64"),
  };
}

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Agine trial characters</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#e9ebee;color:#1d2126;font:15px/1.45 system-ui,sans-serif}
#stage{position:relative;height:min(62vh,640px);min-height:320px;background:#cfd4da}
canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:pan-y}
canvas:active{cursor:grabbing}
.controls{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;padding:12px 16px;background:#fff;border-bottom:1px solid #d5d9de}
.group{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
button{font:inherit;padding:6px 12px;border:1px solid #c3c9d0;border-radius:6px;background:#fff;color:inherit;cursor:pointer}
button:hover{background:#f1f3f5}
button[aria-pressed=true]{background:#24508f;border-color:#24508f;color:#fff}
button:focus-visible,input:focus-visible{outline:2px solid #24508f;outline-offset:2px}
label{display:flex;gap:8px;align-items:center}
#cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:24px;padding:20px 16px 32px}
h1{font-size:17px;margin:0;padding:12px 16px;background:#fff}
h2{font-size:16px;margin:0 0 4px}
p{margin:0 0 8px}
.facts{color:#555d66;font-size:14px}
.problem{color:#9b2c1f}
#error{padding:12px 16px;color:#9b2c1f}
#error:empty{display:none}
</style></head><body>
<h1>Trial characters</h1><div id="error" role="alert"></div>
<div id="stage"><canvas aria-label="The characters in 3D. Drag to turn them."></canvas></div>
<div class="controls"><div class="group" id="clips"></div>
<label>Speed <input id="speed" type="range" min="0.1" max="1.5" step="0.1" value="1"><output id="speedText">1x</output></label>
<div class="group"><button id="gear" aria-pressed="false">Hide gear</button><button id="swap">Swap gear</button><button id="all">Show all</button></div></div>
<div id="cards"></div>
<script>/*DATA*/</script><script>/*CODE*/</script></body></html>`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = resolve(process.env.AGINE_GALLERY ?? "gallery.html");
  try { console.log(`Open ${await writeGallery(defaultHome(), process.argv.slice(2), file)}`); }
  catch (e) { console.error((e as Error).message); process.exitCode = 1; }
}
