import * as THREE from "three";
import type { Colors, Part, Used } from "../src/colors.ts";
import { matchColors } from "../src/demos.ts";
import type { Box, Paint } from "../web/viewer.ts";
import { Actor } from "./actor.ts";
import { counts, readable } from "./counts.ts";
import { clamp, shapes, smooth, type Point } from "./flight.ts";
import { MODELS, type Entry } from "./models.ts";
import { paintRoom } from "./room.ts";
import { calm, open, pauseAll, Stage, turnable } from "./theatre.ts";
import { letters } from "./words.ts";

const $ = <T extends Element>(css: string, of: ParentNode = document) => of.querySelector<T>(css)!, all = <T extends Element>(css: string, of: ParentNode = document) => [...of.querySelectorAll<T>(css)];
const model = (id: string) => `models/${id}.glb`, press = (buttons: Element[], on?: Element) => { for (const b of buttons) b.setAttribute("aria-pressed", String(b === on)); };
type Facts = { palette: Record<string, string>; used: Record<string, Used[]> };
let facts: Promise<Facts> | undefined;
const known = () => facts ??= fetch("colors.json").then((r) => r.json() as Promise<Facts>);

/** Runs once, when something is about to come into view. */
function near(el: Element, go: () => void) { const o = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { o.disconnect(); go(); } }, { rootMargin: "600px" }); o.observe(el); }

export async function show() {
  open();
  await document.fonts.load("600 32px Bricolage");
  const start = hero();
  near($(".demo"), () => demo());
  near($(".acts"), () => { void acts(); });
  near($(".parade"), () => { void parade(); });
  const rules = $(".rules");
  if (!calm.matches && rules.getBoundingClientRect().top > innerHeight) {
    rules.classList.add("waits");
    const o = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { o.disconnect(); rules.classList.replace("waits", "opens"); } }, { threshold: .15 });
    o.observe(rules);
  }
  near($(".counter"), () => counter());
  near($(".engine"), () => { void engine(); });
  near($(".run"), () => { void run(); });
  await start;
}

/** A sentence comes apart into triangles, they build the figure it describes, and it walks. Then it becomes the next sentence. */
async function hero() {
  const at = $<HTMLElement>(".hero"), spot = $(".spot", at), lines = all<HTMLElement>(".sentences p", at), buttons = all<HTMLButtonElement>(".cast button:not(.pause)", at), pause = $<HTMLButtonElement>(".pause", at);
  const actors = new Map<number, Promise<Actor>>(), get = (i: number) => { let a = actors.get(i); if (!a) { a = new Actor().load(model(MODELS[i]!.id)); a.catch(() => actors.delete(i)); actors.set(i, a); } return a; };
  let i = 0, actor: Actor | undefined, phase: "in" | "show" | "out" | "wait" = "wait", t = 0, next: number | undefined, wish: number | undefined, hit = false, back = Infinity, spun = 0, sway = 0, paused = false;
  const say = (n: number) => { lines.forEach((l, k) => { l.classList.toggle("on", k === n); if (k === n) l.removeAttribute("aria-hidden"); else l.setAttribute("aria-hidden", "true"); }); };
  const from = (n: number) => letters(lines[n]!, $("canvas", at).getBoundingClientRect());
  const enter = (a: Actor, n: number, still: boolean) => {
    i = n; actor = a; next = undefined; hit = false; back = Infinity; t = 0; sway = 0;
    press(buttons, buttons[wish ?? n]);
    paintRoom(at, MODELS[n]!.room);
    say(n);
    if (still) { wish = undefined; press(buttons, buttons[n]); a.pose("idle"); a.whole = 1; phase = "show"; return; }
    a.from(from(n)); a.whole = 0; a.play("walk", 0); phase = "in";
  };
  // only a whole figure comes apart, so what is chosen earlier waits for that moment
  const leave = (n: number) => { if (n === (wish ?? next ?? i)) return; wish = n; press(buttons, buttons[n]); void get(n); };

  const stage = new Stage(at, (by) => {
    if (!actor) return [];
    if (stage.still) by = 0;
    t += by; sway += by;
    if (phase === "in") {
      // the sentence can be read first, except when it was just written by the last figure
      if (wish !== undefined) t += by * 1.5;
      actor.whole = clamp((t - .55) / 2.1);
      if (actor.whole === 1) { phase = "show"; t = 0; }
    } else if (phase === "show" && !stage.still) {
      if (!hit && t > 3.6) { hit = true; back = t + Math.max(.3, actor.play(MODELS[i]!.attack, .2) - .3); }
      if (t > back) { back = Infinity; actor.play("walk", .3); }
      if (t > 7.4) leave((i + 1) % MODELS.length);
      if (wish === i) wish = undefined;
      if (wish !== undefined) { next = wish; wish = undefined; phase = "out"; t = 0; actor.from(from(next)); say(-1); paintRoom(at, MODELS[next]!.room); }
    } else if (phase === "out") {
      actor.whole = clamp(1 - t / 1.7);
      if (t > 1.45) lines[next!]!.classList.add("on");
      if (t > 1.95) { const n = next = wish ?? next!; wish = undefined; phase = "wait"; get(n).then((a) => enter(a, n, stage.still), () => enter(actor!, i, false)); }
    }
    actor.step(by);
    const box = stage.box(spot);
    if (phase === "wait") return [];
    return [actor.aim(box, stage, { turn: -.42 + spun + Math.sin(sway * .55) * .3 })];
  });
  turnable(stage, (by) => { spun += by; });
  buttons.forEach((b, n) => b.addEventListener("click", () => {
    if (!stage.still) { leave(n); return; }
    void get(n).then((a) => { enter(a, n, true); stage.wake(); });
  }));
  const hold = (on: boolean) => { paused = on; pauseAll(on); pause.classList.toggle("off", on); pause.setAttribute("aria-label", on ? "Play all animation" : "Pause all animation"); };
  pause.addEventListener("click", () => { if (paused && phase === "show" && actor) { actor.play("walk", .3); } hold(!paused); });
  if (calm.matches) hold(true);

  const a = await get(0), late = document.documentElement.classList.contains("late");
  enter(a, 0, stage.still || late);
  if (late) a.play("walk", .3);
  stage.wake();
  void get(1);
}

/** The five models to play with. A chosen one comes out of its own name. */
function demo() {
  const at = $<HTMLElement>(".demo"), room = $<HTMLElement>(".stage", at), spot = $(".spot", room), name = $<HTMLElement>(".name", room), cards = all<HTMLButtonElement>("[data-model]", at), clips = all<HTMLButtonElement>("[data-clip]", at);
  const edges = $<HTMLInputElement>("#edges"), gear = $<HTMLInputElement>("#gear"), list = $<HTMLElement>(".list", at), reset = $<HTMLButtonElement>(".reset", at), canvas = $("canvas", room);
  const painted = new Map<string, Colors>();
  let entry: Entry = MODELS[0]!, actor: Actor | undefined, old: Actor | undefined, clip = calm.matches ? "idle" : "walk", turn = .5, ticket = 0, lit: Paint["lit"], info: Facts | undefined, after: (() => void) | undefined;
  const stage = new Stage(room, (by) => {
    if (old) { old.whole -= by / .5; if (old.whole <= 0 || stage.still) { old.close(); old = undefined; after?.(); after = undefined; } }
    if (actor && !old) { actor.whole = stage.still ? 1 : Math.min(1, actor.whole + by / 1.35); }
    const shown = old ?? actor;
    if (!shown) return [];
    if (shown.whole === 1) shown.edges(edges.checked);
    shown.step(stage.still ? 0 : by);
    return [shown.aim(stage.box(spot), stage, { turn })];
  });
  turnable(stage, (by) => { turn += by; });
  const from = () => letters(name, canvas.getBoundingClientRect(), 4);
  const play = (c: string) => { clip = c; press(clips, clips.find((b) => b.dataset.clip === c)); actor?.play(c === "attack" ? entry.attack : c, .2); };
  const paint = () => { if (!actor || !info) return; const colors = painted.get(entry.id) ?? {}; actor.paint({ palette: info.palette, colors, ...(lit ? { lit } : {}) }); reset.hidden = !Object.values(colors).some((c) => Object.keys(c).length); stage.wake(); };
  const choose = async (m: Entry) => {
    const mine = ++ticket;
    const a = await new Actor().load(model(m.id));
    if (mine !== ticket) { a.close(); return; }
    // one that never came on stage is not needed any more
    if (old) actor?.close(); else old = actor;
    actor = a; entry = m;
    // a whole figure turns into the new name. One that is still on its way goes back into its own name first.
    const title = () => { name.textContent = m.name; name.style.setProperty("--longest", String(Math.max(...m.name.split(" ").map((w) => w.length)))); old?.from(from(), "#17191e", 3); a.from(from(), "#17191e", 3); };
    if (old && old.whole < 1) after = title; else { after = undefined; title(); }
    $(".made", room).textContent = m.sentence; $(".count span", room).textContent = readable(m.triangles);
    canvas.setAttribute("aria-label", `${m.name} in 3D. Drag or use the arrow keys to turn it.`);
    paintRoom(room, m.room);
    const box = gear.parentElement!; box.hidden = !m.gear; box.lastChild!.textContent = m.gear ?? "";
    a.figure.showGear(gear.checked);
    a.whole = 0;
    play(clip);
    lit = undefined; colors(); paint(); stage.wake();
  };
  const colors = () => {
    if (!info) return;
    list.replaceChildren(...info.used[entry.id]!.flatMap(({ part, colors: names }) => {
      const group = document.createElement("div"), title = document.createElement("h4"), label = part === "body" ? "Body" : part === "weapon" ? "Weapon" : "Shield";
      title.textContent = label; group.setAttribute("role", "group"); group.setAttribute("aria-label", `${label} colors`); group.append(title, ...names.map((n) => swatch(part, n)));
      return [group];
    }));
  };
  const swatch = (part: Part, n: string) => {
    const label = document.createElement("label"), input = document.createElement("input"), text = document.createElement("span"), words = n.replaceAll("_", " ");
    input.type = "color"; input.value = `#${(painted.get(entry.id)?.[part]?.[n] ?? info!.palette[n]!).toLowerCase()}`; text.textContent = words[0]!.toUpperCase() + words.slice(1);
    const point = (on: boolean) => { lit = on ? { part, name: n } : undefined; paint(); };
    label.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") point(true); });
    label.addEventListener("pointerleave", () => point(false)); label.addEventListener("pointerdown", () => point(false));
    input.addEventListener("input", () => { lit = undefined; const c = painted.get(entry.id) ?? {}; painted.set(entry.id, { ...c, [part]: { ...c[part], [n]: input.value.slice(1).toUpperCase() } }); paint(); });
    label.append(input, text);
    return label;
  };
  reset.addEventListener("click", () => { painted.delete(entry.id); colors(); paint(); list.querySelector("input")?.focus(); });
  for (const b of cards) b.addEventListener("click", () => { const m = MODELS.find((x) => x.id === b.dataset.model)!; press(cards, b); if (m !== entry) void choose(m).catch(() => press(cards, cards.find((c) => c.dataset.model === entry.id))); });
  for (const b of clips) b.addEventListener("click", () => { stage.still = false; play(b.dataset.clip!); stage.wake(); });
  edges.addEventListener("change", () => { actor?.edges(edges.checked); stage.wake(); });
  gear.addEventListener("change", () => { actor?.figure.showGear(gear.checked); stage.wake(); });
  press(clips, clips.find((b) => b.dataset.clip === clip));
  void known().then((f) => { info = f; colors(); paint(); });
  void choose(entry);
}

/** A list whose entries take turns on a stage beside it. Choosing one stops the turns. */
function turns(at: HTMLElement, seconds: number[], go: (n: number) => void) {
  const items = all<HTMLElement>(".steps li", at);
  let now = 0, t = 0, auto = !calm.matches;
  const set = (n: number) => { now = n; t = 0; items.forEach((li, k) => { li.classList.toggle("on", k === n); $("button", li).setAttribute("aria-pressed", String(k === n)); }); go(n); };
  items.forEach((li, n) => li.addEventListener("click", () => { auto = false; at.classList.remove("auto"); set(n); }));
  at.classList.toggle("auto", auto);
  return { step(by: number) { t += by; at.style.setProperty("--part", String(clamp(t / seconds[now]!))); if (auto && t > seconds[now]!) set((now + 1) % items.length); }, set };
}

/** Code, mesh, checks, pictures: the four steps, with the sample knight and the lines that made his sword. */
async function acts() {
  const at = $<HTMLElement>(".acts"), room = $<HTMLElement>(".stage", at), spot = $(".spot", room), views = $(".views", room), lines = all<HTMLElement>("[data-line]", room), checks = all(".checks li", room);
  const [knight, blade] = await Promise.all([new Actor().load(model("knight")), sword()]);
  knight.play("idle", 0);
  let step = 0, t = 0;
  const show = turns(at, [6.5, 5.5, 6.5, 5.5], (n) => {
    step = n; t = 0; room.dataset.act = String(n);
    knight.edges(n === 1);
    if (n === 1) { knight.from(floor(), "#e3ebe6"); knight.play("idle", .3); } else if (n === 2) knight.play("attack_one_handed", .3, .45); else knight.play("idle", .3);
    checks.forEach((c) => c.classList.remove("on"));
    stage.wake();
  });
  const floor = () => { const b = stage.box(spot); return Array.from({ length: 900 }, (_, i): Point => { const r = Math.sqrt(Math.random()) * .5, a = i * 2.4; return [b.x + b.w / 2 + Math.cos(a) * r * b.h * .9, b.y + b.h * .93 + Math.sin(a) * r * b.h * .16]; }); };
  const stage: Stage = new Stage(room, (by) => {
    t += by; show.step(by);
    const box = stage.box(spot);
    if (step === 0) {
      const at = stage.still ? 9 : t / 1.15;
      lines.forEach((l, i) => l.classList.toggle("on", at > i + .3));
      return [blade.draw(box, stage, at, t)];
    }
    knight.step(by);
    knight.whole = step === 1 && !stage.still ? clamp(t / 2.6) : 1;
    if (step === 1 && t > 3.4) knight.edges(false);
    if (step === 2) checks.forEach((c, i) => c.classList.toggle("on", stage.still || t > .7 + i * .75));
    if (step !== 3) return [knight.aim(box, stage, { turn: step === 2 ? 1 : .5 })];
    // the four sides that Claude gets as a picture
    const sheet = stage.box(views);
    return [0, .7, Math.PI / 2, Math.PI].flatMap((turn, i) => {
      const there = stage.still ? 1 : smooth((t - .15 - i * .22) / .5), narrow = sheet.w < 600, w = sheet.w / (narrow ? 2 : 4), h = sheet.h / (narrow ? 2 : 1);
      return there ? [() => knight.aim({ x: sheet.x + (narrow ? i % 2 : i) * w, y: sheet.y + (narrow && i > 1 ? h : 0) + (1 - there) * 24, w, h }, stage, { turn, wide: 1 })] : [];
    });
  });
  show.set(0);
}

/** The knight's sword, upright and in the pieces its program draws one by one. */
async function sword() {
  const a = await new Actor(false).load(model("knight")), bone = a.figure.root!.getObjectByName("weapon")!, scene = new THREE.Scene(), group = new THREE.Group(), camera = a.figure.camera, pieces: THREE.Object3D[] = [];
  const sun = new THREE.DirectionalLight("#fff4e4", 3);
  sun.position.set(-.8, 1.6, 1.6);
  scene.add(new THREE.HemisphereLight("#ffffff", "#8d95a3", 1.9), sun, group);
  const meshes: THREE.Mesh[] = [];
  bone.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    const at = m.geometry.getAttribute("position"), uv = m.geometry.getAttribute("uv"), numbers = shapes(at.array);
    for (const n of new Set(numbers)) {
      const keep = numbers.flatMap((x, t) => x === n ? [t * 3, t * 3 + 1, t * 3 + 2] : []), g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(keep.flatMap((i) => [at.getX(i), at.getY(i), at.getZ(i)]), 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(keep.flatMap((i) => [uv.getX(i), uv.getY(i)]), 2));
      g.computeVertexNormals();
      const was = m.material as THREE.MeshStandardMaterial;
      pieces.push(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: was.map, metalness: was.metalness, roughness: was.roughness, flatShading: true })));
    }
  }
  // the program draws the grip first, then the knob, the guard and the blade
  const middle = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  group.add(...pieces);
  const whole = new THREE.Box3().setFromObject(group), size = whole.getSize(new THREE.Vector3()), long = size.x > size.y && size.x > size.z ? "x" : size.y > size.z ? "y" : "z", center = whole.getCenter(new THREE.Vector3());
  for (const p of pieces) (p as THREE.Mesh).geometry.translate(-center.x, -center.y, -center.z);
  const heft = (o: THREE.Object3D) => middle(o)[long], tip = Math.max(...pieces.map((p) => Math.abs(heft(p)))), flip = pieces.some((p) => heft(p) === tip) ? -1 : 1;                 // the knob is the farthest from the middle, and it is at the bottom
  const up = [...pieces].sort((p, q) => heft(p) * flip - heft(q) * flip), order = up.length === 4 ? [up[1]!, up[0]!, up[2]!, up[3]!] : up;
  const stand = new THREE.Group(); scene.add(stand); stand.add(group);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(long === "x" ? flip : 0, long === "y" ? flip : 0, long === "z" ? flip : 0), new THREE.Vector3(0, 1, 0));
  return { draw(box: Box, stage: Stage, at: number, t: number) {
    a.figure.aim(box, stage, new THREE.Vector3(0, 0, 0), size[long] * 1.3, .5);
    stand.rotation.set(0, .5 + t * .7, 0); scene.rotation.z = -.32;
    order.forEach((p, i) => { const there = smooth((at - i - .3) / .7); p.visible = there > 0; p.scale.setScalar(.3 + .7 * there); p.position.set(0, 0, 0); p.position[long] = flip * (1 - there) * (i === 1 ? -.35 : .35); });
    return { scene, camera };
  } };
}

/** Six characters cross the page, each at the speed its own steps need, so no foot slides. */
async function parade() {
  const at = $<HTMLElement>(".parade"), spot = $(".line", at), pace = .62;
  const actors = await Promise.all(["monk", "goblin", "captain", "innkeeper", "squire", "knight"].map((m) => new Actor(false).load(model(m))));
  for (const [i, a] of actors.entries()) { const own = a.speed(); a.figure.shadow = false; a.pose("walk", (i * .37) % 1); if (calm.matches) a.pose("idle"); else a.play("walk", 0, pace / own); }
  let gone = 0;
  const tall = 2.2, stage: Stage = new Stage(at, (by) => {
    const box = stage.box(spot), meter = box.h / tall, apart = Math.max(meter * 1.55, stage.w / 5.4), whole = apart * actors.length;
    if (!stage.still) gone += by * pace * meter;
    return actors.flatMap((a, i) => {
      a.step(stage.still ? 0 : by);
      const x = ((i + .5) * apart + gone) % whole - apart * .5 - (whole - stage.w) / 2 * (calm.matches ? 1 : 0);
      if (x < -apart || x > stage.w + apart) return [];
      return [a.aim({ x: x - box.h / 2, y: box.y, w: box.h, h: box.h }, stage, { tall, wide: 1, middle: tall / 2 - .02, turn: calm.matches ? .4 : 1.15 })];
    });
  });
  stage.wake();
}

/** The same figure from few triangles to many. It runs through them once by itself, then the slider is yours. */
function counter() {
  const at = $<HTMLElement>(".counter"), spot = $(".spot", at), amount = $<HTMLInputElement>("#amount"), number = $(".number span", at), kinds = all<HTMLButtonElement>("[data-kind]", at), slider = $<HTMLElement>(".slider", at), loaded = new Map<string, Promise<Actor>>();
  let kind = "humanoid", actor: Actor | undefined, turn = 0, sway = 0, ticket = 0, tour = calm.matches ? -1 : 0, wait = 0;
  const get = (k: string, level: number) => { const key = `${k}-${level}`; let a = loaded.get(key); if (!a) { a = Promise.all([new Actor().load(`demos/${key}.glb`), known()]).then(([x, f]) => { x.figure.recolor(matchColors(f.palette)); x.edges(true); return x; }); a.catch(() => loaded.delete(key)); loaded.set(key, a); } return a; };
  const track = () => { const b = stage.box(slider); return Array.from({ length: 700 }, (_, i): Point => [b.x + (i + .5) / 700 * b.w, b.y + ((i * .618) % 1) * 38]); };
  const set = async (fresh = false) => {
    const mine = ++ticket, l = counts(kind)[Number(amount.value)]!, text = readable(l.triangles);
    number.textContent = text; amount.setAttribute("aria-valuetext", `${text} triangles`); slider.style.setProperty("--at", String(Number(amount.value) / 7));
    const a = await get(kind, l.level);
    if (mine !== ticket) return;
    actor = a;
    if (fresh && !stage.still) { a.from(track(), "#17191e", 3); a.whole = 0; } else a.whole = 1;
    stage.wake();
  };
  const stage: Stage = new Stage($(".stage", at), (by) => {
    if (!actor) return [];
    if (!stage.still) { sway += by; actor.whole = Math.min(1, actor.whole + by / 1.3); }
    if (tour >= 0 && stage.seen && actor.whole === 1) { wait += by; if (wait > .55) { wait = 0; amount.value = String([0, 1, 2, 3, 4, 5, 6, 7, 5, 3][++tour]); void set(); if (tour >= 9) tour = -1; } }
    return [actor.aim(stage.box(spot), stage, { turn: actor.figure.turn + turn + Math.sin(sway * .5) * .6, tall: actor.figure.size.height * 1.12 })];
  });
  turnable(stage, (by) => { turn += by; });
  amount.addEventListener("input", () => { tour = -1; void set(); });
  for (const b of kinds) b.addEventListener("click", () => { tour = -1; kind = b.dataset.kind!; press(kinds, b); $("canvas", at).setAttribute("aria-label", `Demo ${b.textContent!.trim().toLowerCase()} with its triangles drawn. Drag or use the arrow keys to turn it.`); void set(true); });
  if (tour >= 0) amount.value = "0";
  void set(true);
}

/** What comes in the file: bones, clips and gear that comes off. */
async function engine() {
  const at = $<HTMLElement>(".engine"), spot = $(".spot", at), a = await new Actor().load(model("captain")), bones = skeleton(a), root = a.figure.root!, clips = ["walk", "run", "attack_one_handed", "attack_unarmed"];
  const gear = (["weapon", "shield"] as const).map((n) => ({ bone: root.getObjectByName(n)!, way: new THREE.Vector3(n === "weapon" ? -.34 : .34, .1, .1) }));
  let step = 0, t = 0, clip = -1, ghost = 0;
  const show = turns(at, [6, 9, 6], (n) => { step = n; t = 0; clip = -1; a.play(n === 0 ? "walk" : "idle", .3); stage.wake(); });
  const stage: Stage = new Stage($(".stage", at), (by) => {
    if (stage.still) t = 2.2; else { t += by; show.step(by); }
    if (step === 1 && !stage.still) { const n = Math.min(clips.length - 1, Math.floor(t / 2.2)); if (n !== clip) { clip = n; a.play(clips[n]!, .25); } }
    a.step(stage.still ? 0 : by);
    const want = step === 0 ? 1 : 0; ghost = stage.still ? want : clamp(ghost + Math.sign(want - ghost) * by * 2.5);
    a.fade(1 - ghost * .72); bones.show(smooth(ghost));
    const off = step === 2 ? smooth((t - .4) / .9) * (1 - smooth((t - 4.4) / .7)) : 0;
    root.rotation.y = .5; root.updateMatrixWorld(true);
    for (const g of gear) for (const o of g.bone.children) { const turn = g.bone.getWorldQuaternion(new THREE.Quaternion()).invert(); o.position.copy(g.way).multiplyScalar(off).applyAxisAngle(new THREE.Vector3(0, 1, 0), .5).applyQuaternion(turn); }
    return [a.aim(stage.box(spot), stage, { turn: .5, wide: a.figure.size.width * 1.35 })];
  });
  show.set(0);
}

/** Bones drawn the way Blender draws them, as long four-sided stones. */
function skeleton(a: Actor) {
  const root = a.figure.root!, stone = new THREE.OctahedronGeometry(1, 0), look = new THREE.MeshStandardMaterial({ color: "#ff7d57", flatShading: true, depthTest: false, transparent: true, roughness: .9 }), made: THREE.Mesh[] = [], ends: Record<string, number> = { head: .34, footL: .2, footR: .2, handL: .12, handR: .12 };
  const joints: THREE.Object3D[] = [];
  root.traverse((o) => { if ((o as THREE.Bone).isBone && !["root", "weapon", "shield"].includes(o.name)) joints.push(o); });
  for (const b of joints) {
    const child = b.children.find((c) => joints.includes(c) && c.position.length() > .02 && Math.abs(c.position.x) < .05) , to = child ? child.position.clone() : new THREE.Vector3(0, ends[b.name] ?? .15, 0), long = to.length();
    const m = new THREE.Mesh(stone, look);
    m.scale.set(long * .13, long / 2, long * .13); m.position.copy(to).multiplyScalar(.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().normalize());
    m.renderOrder = 5; m.frustumCulled = false;
    b.add(m); made.push(m);
  }
  return { show(share: number) { look.opacity = share; for (const m of made) m.visible = share > 0; } };
}

async function run() {
  const at = $<HTMLElement>(".run"), a = await new Actor().load(model("goblin"));
  if (calm.matches) a.pose("idle"); else a.play("run", 0);
  const stage: Stage = new Stage(at, (by) => { if (!stage.still) a.step(by); return [a.aim(stage.box($(".spot", at)), stage, { turn: -.75 })]; });
  stage.wake();
}
