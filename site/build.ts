/** Makes the website in site/dist. With --serve it also shows it at http://127.0.0.1:5293. */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { usedColors } from "../src/colors.ts";
import { KNIGHT, MODELS } from "./models.ts";
import { measure, pack } from "./pack.ts";
import { page } from "./page.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), OUT = join(ROOT, "site/dist"), from = (path: string) => join(ROOT, path);
const FONTS = { bricolage: "bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2", hanken: "hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2" };

/** The lines of one function in a model's program. */
export function lines(script: string, name: string) {
  const all = script.split("\n"), at = all.findIndex((l) => l.startsWith(`def ${name}(`)), end = all.findIndex((l, i) => i > at && !/^\s/.test(l));
  if (at < 0) throw new Error(`There is no ${name} in the script.`);
  return all.slice(at, end < 0 ? undefined : end).map((l) => l.replace(/\s+#.*$/, "")).filter(Boolean);
}

export async function make(out = OUT) {
  rmSync(out, { recursive: true, force: true });
  for (const d of ["models", "demos", "fonts", "pictures"]) mkdirSync(join(out, d), { recursive: true });
  const preset = JSON.parse(readFileSync(from("presets/xyz/preset.json"), "utf8")) as { name: string; palette: Record<string, string>; rules: string[] };
  const glb = Object.fromEntries([...MODELS.map((m) => [m.id, `site/models/${m.id}.glb`]), [KNIGHT.id, KNIGHT.from]].map(([id, file]) => [id!, readFileSync(from(file!))]));
  for (const [id, data] of Object.entries(glb)) writeFileSync(join(out, "models", `${id}.glb`), pack(data));
  writeFileSync(join(out, "colors.json"), JSON.stringify({ palette: preset.palette, used: Object.fromEntries(MODELS.map((m) => [m.id, usedColors(glb[m.id]!, preset.palette)])) }));
  cpSync(from("web/demos"), join(out, "demos"), { recursive: true, filter: (f) => !f.endsWith(".json") });
  for (const [name, file] of Object.entries(FONTS)) cpSync(from(`node_modules/@fontsource-variable/${file}`), join(out, "fonts", `${name}.woff2`));
  if (existsSync(from("site/pictures"))) cpSync(from("site/pictures"), join(out, "pictures"), { recursive: true, filter: (f) => !f.endsWith("social.jpg") });
  for (const f of readdirSync(from("web/pictures")).filter((f) => f.startsWith("kind-"))) cpSync(from(`web/pictures/${f}`), join(out, "pictures", f));
  if (existsSync(from("site/pictures/social.jpg"))) cpSync(from("site/pictures/social.jpg"), join(out, "social.jpg"));
  cpSync(from("web/favicon.svg"), join(out, "favicon.svg"));
  writeFileSync(join(out, "index.html"), page({ palette: preset.palette, rules: preset.rules, preset: preset.name, code: lines(readFileSync(from(KNIGHT.script), "utf8"), "weapon"), knight: measure(glb[KNIGHT.id]!) }));
  await build({ entryPoints: [from("site/main.ts"), from("site/style.css")], outdir: out, bundle: true, splitting: true, minify: true, format: "esm", target: "es2022", legalComments: "none", external: ["fonts/*"], chunkNames: "[name]-[hash]", logLevel: "warning" });
  // a host may keep the old script for hours, and it asks for parts that an update has taken away
  const html = readFileSync(join(out, "index.html"), "utf8"), mark = (f: string) => createHash("sha256").update(readFileSync(join(out, f))).digest("hex").slice(0, 8);
  writeFileSync(join(out, "index.html"), html.replace(/"(main\.js|style\.css)"/g, (_, f: string) => `"${f}?v=${mark(f)}"`));
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
/** Shows the finished files, also below another address, as on a project page. */
export const serve = (port: number, base = "/") => createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url!, "http://x").pathname), file = join(OUT, normalize(`/${path.startsWith(base) ? path.slice(base.length) : "404"}`)), found = existsSync(file) && statSync(file).isDirectory() ? join(file, "index.html") : file;
  if (!existsSync(found)) { res.writeHead(404).end("Not found"); return; }
  res.writeHead(200, { "content-type": TYPES[extname(found)] ?? "application/octet-stream", "cache-control": "no-store" }).end(readFileSync(found));
}).listen(port, "127.0.0.1");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await make();
  const files = readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  console.log(`Made ${files.length} files in site/dist`);
  if (process.argv.includes("--serve")) { serve(5293); console.log("Look at it on http://127.0.0.1:5293"); }
}
