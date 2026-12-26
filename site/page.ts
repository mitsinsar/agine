import { tones } from "../web/rooms.ts";
import { strip } from "../web/strip.ts";
import { ADDRESS, REPO } from "./config.ts";
import { MODELS } from "./models.ts";

export type Facts = { palette: Record<string, string>; rules: string[]; preset: string; code: string[]; knight: { triangles: number; bones: number; clips: number } };

const safe = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const count = (n: number) => n.toLocaleString("en-US");
const TITLE = "Agine: low-poly game characters from a sentence";
const ABOUT = "Describe a character, animal, weapon or item. Claude Code writes it, Blender builds and checks it, on your own Mac. Try five finished models on this page.";

const logo = `<svg class="logo" viewBox="0 0 28 28" aria-hidden="true"><path fill="#ff9a7a" d="M14 1 1 27l13-8z"/><path fill="#f2603a" d="m14 1 13 26-13-8z"/><path fill="#b53a1c" d="m1 27 13-8 13 8z"/></svg>`;
const facet = `<svg class="facet" viewBox="0 0 11 10" aria-hidden="true"><path d="M5.5 0 11 10H0z"/></svg>`;
/** The app's room: two walls and a floor. */
const room = `<svg class="room" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="M0 0H100V100H0z"/><path class="b" d="M62 0H100V72L46 66z"/><path class="c" d="M0 76 46 66 70 100H0z"/><path class="d" d="M46 66 100 72V100H70z"/></svg>`;
export const roomStyle = (hex: string) => { const [a, b, c, d] = tones(hex); return `--a:${a};--b:${b};--c:${c};--d:${d}`; };
const picture = (id: string, alt = "", lazy = true) => `<img src="pictures/${id}.webp" alt="${safe(alt)}" width="720" height="800"${lazy ? ` loading="lazy"` : ""} draggable="false">`;
const check = (id: string, label: string, on = false) => `<label class="check"><input type="checkbox" id="${id}"${on ? " checked" : ""}>${label}</label>`;
const first = MODELS[0]!;

const STEPS = [
  ["Claude writes", "Every model is a short program. Claude Code writes it from your sentence, shape by shape."],
  ["Blender builds", "The program becomes a mesh with a skeleton and animations."],
  ["Agine checks", "It measures every frame of every animation and lists what is wrong."],
  ["Claude improves", "It gets the list and the pictures, changes the program and builds again, up to 6 builds in all."],
] as const;
/** In the words of blender/agine/checks.py. */
export const CHECKS = ["feet stay on the floor", "gear is clear of the body", "gear stays above the floor", "every part is attached", "every point follows a bone"];
const PARTS = [
  ["A skeleton", "20 bones in a character, 22 in a four-legged animal."],
  ["Animations", "Idle, walk and run loop. A character has all four attacks: one-handed, two-handed, bow and unarmed."],
  ["Gear that comes off", "Weapon and shield hang on bones of their own, so a character can hold something else."],
] as const;
const ENGINES = [["Godot", "GLB", "Tried in Godot 4.7.2", true], ["Anything that reads GLB", "GLB", "Tried in the app, with three.js", true], ["Unity", "FBX", "Not tried in Unity yet", false], ["Unreal", "FBX", "Not tried in Unreal yet", false]] as const;

function palette(colors: Record<string, string>) {
  const all = Object.values(colors), wide = 1000 / (all.length + 1) * 2;
  return `<svg class="palette" viewBox="0 0 1000 ${Math.round(wide * .8)}" preserveAspectRatio="none" aria-hidden="true">${all.map((hex, i) => { const x = i * wide / 2, h = Math.round(wide * .8), [top, low] = i % 2 ? [h, 0] : [0, h]; return `<path fill="#${hex}" style="--n:${i}" d="M${x.toFixed(1)} ${low}h${wide.toFixed(1)}L${(x + wide / 2).toFixed(1)} ${top}z"/>`; }).join("")}</svg>`;
}

export function page({ palette: colors, rules, preset, code, knight }: Facts) {
  const d = strip(1000, 38).map((t) => t.d).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${TITLE}</title>
<meta name="description" content="${safe(ABOUT)}">
<meta property="og:type" content="website"><meta property="og:title" content="${TITLE}"><meta property="og:description" content="${safe(ABOUT)}">
<meta property="og:image" content="${ADDRESS}social.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="A low-poly guard captain whose last triangles are landing, beside the words: Describe it. It walks.">${ADDRESS ? `<meta property="og:url" content="${ADDRESS}"><link rel="canonical" href="${ADDRESS}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
<script type="module" src="main.js"></script>
<noscript><style>.stage .spot img, .line img, .code span { opacity: 1 !important; visibility: visible !important } .needs-3d, .slider { display: none !important }</style></noscript>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header>
  <a class="brand" href="#top">${logo}Agine</a>
  <nav aria-label="Page"><a href="#try">Try it</a><a href="#how">How it works</a><a class="wide" href="#run">Run it</a>${REPO ? `<a href="${safe(REPO)}">GitHub</a>` : ""}</nav>
</header>
<main id="main">

<section class="hero stage" id="top" style="${roomStyle(first.room)}">
  ${room}
  <canvas tabindex="0" role="img" aria-label="A low-poly figure in 3D. Drag or use the arrow keys to turn it."></canvas>
  <div class="spot">${picture(first.id, "Low-poly guard captain with sword, shield and red cape", false)}</div>
  <div class="say">
    <h1>Describe it.<br>It walks.</h1>
    <div class="sentences">${MODELS.map((m, i) => `<p${i ? ` aria-hidden="true"` : ` class="on"`}>“${m.sentence}”</p>`).join("")}</div>
    <p class="about">Agine makes low-poly characters, animals, weapons, buildings and vehicles for games, on your own Mac. Characters come rigged, with idle, walk, run and attack.</p>
    <div class="row"><a class="button main" href="#try">Try the models</a><a class="button" href="#run">Run it yourself</a></div>
  </div>
  <div class="cast needs-3d" role="group" aria-label="Figures">${MODELS.map((m, i) => `<button type="button" aria-label="${m.name}" title="${m.name}" aria-pressed="${!i}"><svg viewBox="0 0 22 20" aria-hidden="true"><path d="M11 0 22 20H0z"/></svg></button>`).join("")}<button type="button" class="pause" aria-label="Pause all animation"><svg viewBox="0 0 20 20" aria-hidden="true"><path class="bars" d="M5 3h4v14H5zM11 3h4v14h-4z"/><path class="play" d="M5 2.5 17 10 5 17.5z"/></svg></button></div>
</section>

<section class="wrap" id="try" aria-labelledby="try-title">
  <div class="intro"><h2 id="try-title">Take one for a walk</h2>
    <p>These five were made with Agine, each from one sentence. This page only shows finished models. To make your own, <a href="#run">run the app on your Mac</a> with Claude Code and Blender.</p></div>
  <div class="demo">
    <div class="stage" style="${roomStyle(first.room)}">
      ${room}
      <div class="wall"><h3 class="name">${first.name}</h3><p class="made">${first.sentence}</p><p class="count">${facet}<span>${count(first.triangles)}</span> triangles</p></div>
      <canvas tabindex="0" role="img" aria-label="${first.name} in 3D. Drag or use the arrow keys to turn it."></canvas>
      <div class="spot">${picture(first.id, `${first.name}, a low-poly figure`)}</div>
      <div class="dock needs-3d"><div class="clips" role="group" aria-label="Animation">${["Idle", "Walk", "Run", "Attack"].map((c) => `<button type="button" data-clip="${c.toLowerCase()}" aria-pressed="${c === "Walk"}">${c}</button>`).join("")}</div>
        <div class="switches">${check("edges", "Triangles")}${check("gear", first.gear ?? "Gear", true)}</div></div>
    </div>
    <div class="cards" role="group" aria-label="Model">${MODELS.map((m, i) => `<button type="button" data-model="${m.id}" aria-pressed="${!i}" style="${roomStyle(m.room)}"><span>${room}${picture(m.id)}</span>${m.name}</button>`).join("")}</div>
    <div class="paints needs-3d"><div class="head"><h3>Colors</h3><button type="button" class="reset" hidden>Original colors</button></div><div class="list"></div></div>
    <p class="flat-only">This browser cannot show 3D here, so these are pictures. With WebGL turned on you can turn, animate and paint the models.</p>
  </div>
</section>

<section class="wrap" id="how" aria-labelledby="how-title">
  <div class="intro"><h2 id="how-title">From a sentence to a model</h2>
    <p>One character usually takes 2 to 10 minutes. This knight comes with Agine, and the lines are from its real program.</p></div>
  <div class="acts">
    <ol class="steps">${STEPS.map(([title, text], i) => `<li${i ? "" : ` class="on"`}><button type="button" aria-pressed="${!i}"><strong>${title}</strong></button><p>${text}</p></li>`).join("")}</ol>
    <div class="stage" data-act="0" style="${roomStyle("#47705d")}">
      ${room}
      <canvas role="img" aria-label="A knight on its way from code to a finished figure"></canvas>
      <div class="spot">${picture("knight", "Low-poly knight with sword and shield")}</div>
      <pre class="code" data-on="0"><code>${code.map((l, i) => `<span${i ? ` data-line="${i - 1}"` : ""}>${safe(l)}</span>`).join("")}</code></pre>
      <ul class="made-of" data-on="1"><li>${count(knight.triangles)} triangles</li><li>${knight.bones} bones</li><li>${knight.clips} animations</li></ul>
      <ul class="checks" data-on="2">${CHECKS.map((c) => `<li><svg viewBox="0 0 22 20" aria-hidden="true"><path d="M11 0 22 20H0z"/></svg>${c[0]!.toUpperCase()}${c.slice(1)}</li>`).join("")}</ul>
      <div class="views"></div>
      <p class="builds" data-on="3">${`<svg viewBox="0 0 22 20" aria-hidden="true"><path d="M11 0 22 20H0z"/></svg>`.repeat(6)}<span>Build 2 of at most 6</span></p>
    </div>
  </div>
</section>

<section class="parade stage" aria-labelledby="style-title" style="${roomStyle("#e9995c")}">
  ${room}
  <canvas role="img" aria-label="Six low-poly characters in the same style walk past"></canvas>
  <div class="line">${["monk", "goblin", "captain", "innkeeper", "squire", "knight"].map((m) => picture(m)).join("")}</div>
  <div class="intro"><h2 id="style-title">One style for a whole game</h2>
    <p>A preset holds the colors, shapes, rules and movement of your game. Everything you make with it belongs together. All of these follow ${preset}, the one that comes with Agine.</p></div>
  <div class="rules">${palette(colors)}<ul>${rules.map((r) => `<li>${facet}${safe(r)}</li>`).join("")}</ul></div>
</section>

<section class="wrap" id="triangles" aria-labelledby="count-title">
  <div class="counter">
    <div class="intro"><h2 id="count-title">You choose the triangles</h2>
      <p>From 500 to 20,000 for a character or animal, and from 50 to 5,000 for a weapon, shield or item. The app shows a demo figure with about that many before you create anything.</p>
      <p class="number">${facet}<span>3,494</span></p>
      <div class="slider"><svg viewBox="0 0 1000 38" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/><path class="fill" d="${d}"/></svg><input type="range" id="amount" min="0" max="7" step="1" value="3" aria-label="Triangles" aria-valuetext="3,494 triangles"></div>
      <div class="kinds needs-3d" role="group" aria-label="Kind">${[["humanoid", "Character", "character"], ["quadruped", "Animal", "animal"], ["weapon", "Weapon", "weapon"], ["shield", "Shield", "shield"], ["item", "Item", "item"]].map(([id, name, file], i) => `<button type="button" data-kind="${id}" aria-pressed="${!i}"><img src="pictures/kind-${file}.webp" alt="" width="76" height="76" loading="lazy">${name}</button>`).join("")}</div>
    </div>
    <div class="stage" style="${roomStyle("#e39b8e")}">${room}<canvas tabindex="0" role="img" aria-label="Demo figure with its triangles drawn. Drag or use the arrow keys to turn it."></canvas><div class="spot"><img src="pictures/count-3500.webp" alt="Demo figure with its triangles drawn" width="720" height="800" loading="lazy" draggable="false"></div></div>
  </div>
</section>

<section class="wrap" id="engine" aria-labelledby="engine-title">
  <div class="engine">
    <div class="stage" style="${roomStyle("#2f7f86")}">${room}<canvas role="img" aria-label="The captain with his skeleton showing, then attacking, then with sword and shield apart"></canvas><div class="spot">${picture("captain", "The captain with sword and shield")}</div></div>
    <div class="intro"><h2 id="engine-title">What your engine gets</h2>
      <ol class="steps">${PARTS.map(([title, text], i) => `<li${i ? "" : ` class="on"`}><button type="button" aria-pressed="${!i}"><strong>${title}</strong></button><p>${text}</p></li>`).join("")}</ol>
      <table><caption>Exports</caption><tbody>${ENGINES.map(([name, file, note, tried]) => `<tr><th scope="row">${name}</th><td>${file}</td><td${tried ? "" : ` class="open"`}>${note}</td></tr>`).join("")}</tbody></table>
    </div>
  </div>
</section>

<section class="run stage" id="run" aria-labelledby="run-title" style="${roomStyle("#a94937")}">
  ${room}
  <canvas role="img" aria-label="The goblin scout runs"></canvas>
  <div class="spot">${picture("goblin")}</div>
  <div class="say"><h2 id="run-title">Run it on your Mac</h2>
    <p>You need macOS, <a href="https://nodejs.org">Node</a> 22 or newer, <a href="https://www.blender.org">Blender</a> 5.2 and <a href="https://code.claude.com">Claude Code</a>, signed in.${REPO ? " Agine is open source, under the MIT license." : ""}</p>
    <div class="commands"><pre><code>${REPO ? `git clone ${safe(REPO)}\ncd agine\n` : ""}npm install\nnpm start</code></pre><button type="button" class="copy" hidden>Copy</button></div>
    <p>${REPO ? "" : "The code is not public yet. With it, this is all it takes. "}The app opens at http://127.0.0.1:5275. Each model counts against your Claude usage.</p>${REPO ? `
    <p><a class="button" href="${safe(REPO)}">View the code on GitHub</a></p>` : ""}</div>
</section>
</main>
<footer><a class="brand" href="#top">${logo}Agine</a><p>Every figure on this page is a real model from the app.</p>${REPO ? `<a href="${safe(REPO)}">Agine on GitHub</a>` : ""}</footer>
</body>
</html>
`;
}
