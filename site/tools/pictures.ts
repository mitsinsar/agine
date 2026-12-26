/** Takes the pictures that the page shows without 3D, and the one for social previews. Needs Google Chrome. Run it when a model or the first screen changes, then keep the files it made. */
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { make, serve } from "../build.ts";
import { counts } from "../counts.ts";
import { KNIGHT, MODELS } from "../models.ts";
import { chrome } from "./chrome.ts";

const OUT = fileURLToPath(new URL("../pictures/", import.meta.url));
mkdirSync(OUT, { recursive: true });
await make();
const site = serve(0);
await new Promise((ok) => site.once("listening", ok));
const url = (s: typeof site) => `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
const code = (await build({ entryPoints: [fileURLToPath(new URL("camera.ts", import.meta.url))], bundle: true, write: false, format: "iife", target: "es2022" })).outputFiles[0]!.text;

const tab = await chrome();
try {
  await tab.open(`${url(site)}favicon.svg`);
  await tab.open(`${url(site)}?flat`);
  await tab.run(`${code};0`);
  const take = async (name: string, file: string, edges = false) => { writeFileSync(`${OUT}${name}.webp`, Buffer.from((await tab.run<string>(`picture(${JSON.stringify(file)}, ${edges})`)).split(",")[1]!, "base64")); console.log(name); };
  for (const id of [...MODELS.map((m) => m.id), KNIGHT.id]) await take(id, `models/${id}.glb`);
  for (const { level } of counts("humanoid")) await take(`count-${level}`, `demos/humanoid-${level}.glb`, true);

  await make();
  await tab.size(1200, 630, 1);
  await tab.open(url(site));
  await tab.run(`document.head.insertAdjacentHTML("beforeend", "<style>header nav, .cast, .hero .row, .hero .about { display: none !important } header { padding: 0 56px } .hero { min-height: 630px; padding: 90px 56px 40px } h1 { font-size: 124px } .sentences p { font-size: 34px } .hero .say { width: 60% } .hero .spot { left: 54%; top: 24px; bottom: 24px }</style>"); 0`);
  await tab.run(`new Promise((ok) => { const go = () => document.querySelector(".hero.live") ? setTimeout(ok, 2380) : requestAnimationFrame(go); go(); })`);
  writeFileSync(`${OUT}social.jpg`, await tab.shot({ format: "jpeg", quality: 88 }));
  console.log("social");
} finally { tab.close(); site.close(); }
