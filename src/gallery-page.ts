import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Entry } from "./gallery.ts";

const entries = (window as unknown as { CHARACTERS: Entry[] }).CHARACTERS;
const CLIPS: [string, string][] = [
  ["still", "Still"], ["idle", "Idle"], ["walk", "Walk"], ["run", "Run"], ["own", "Own attack"],
  ["attack_one_handed", "One-handed"], ["attack_heavy", "Heavy"], ["attack_bow", "Bow"], ["attack_unarmed", "Unarmed"],
];
const SPACING = 1.75, VIEW = 18;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = document.querySelector("canvas")!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color("#cfd4da");
scene.add(new THREE.HemisphereLight("#ffffff", "#9aa3ad", 2));
const sun = new THREE.DirectionalLight("#ffffff", 2.4);
sun.position.set(-3, 5, 5);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(VIEW, 1, .1, 200);

type Character = { entry: Entry; root: THREE.Object3D; floor: THREE.Object3D; mixer: THREE.AnimationMixer; clips: THREE.AnimationClip[]; bones: Record<string, THREE.Object3D | undefined>; gear: Record<string, THREE.Object3D[]> };
const characters: Character[] = [];
let turn = .5, zoom = 1, focus = -1, clip = "idle", swap = 0;

async function load(entry: Entry, i: number) {
  const bytes = Uint8Array.from(atob(entry.glb), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, "");
  const root = gltf.scene, bones: Character["bones"] = {}, gear: Character["gear"] = {};
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone && (o.name === "weapon" || o.name === "shield")) bones[o.name] = o;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const map = (mesh.material as THREE.MeshStandardMaterial).map;
    if (map) { map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
  });
  for (const name of ["weapon", "shield"]) gear[name] = [...(bones[name]?.children ?? [])];
  root.position.x = (i - (entries.length - 1) / 2) * SPACING;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(.75, 40), new THREE.MeshBasicMaterial({ color: "#bcc3cb" }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(root.position.x, -.004, 0);
  scene.add(root, floor);
  characters[i] = { entry, root, floor, mixer: new THREE.AnimationMixer(root), clips: gltf.animations, bones, gear };
}

function play(name: string) {
  clip = name;
  for (const c of characters) {
    c.mixer.stopAllAction();
    const wanted = name === "own" ? `attack_${c.entry.weapon}` : name;
    const found = c.clips.find((a) => a.name === wanted);
    if (found) c.mixer.clipAction(found).play();
  }
  for (const b of $("clips").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.clip === name));
}

/** Everyone gets the gear of the character `by` places further on. The gear keeps its own offset, so it only fits if grips agree. */
function giveGear(by: number) {
  swap = by % characters.length;
  characters.forEach((c, i) => {
    const from = characters[(i + swap) % characters.length]!;
    for (const name of ["weapon", "shield"]) for (const part of from.gear[name]!) c.bones[name]?.add(part);
  });
  $("swap").textContent = swap ? `Swap gear (${swap} along)` : "Swap gear";
}

function setFocus(i: number) {
  focus = i;
  zoom = 1;
  characters.forEach((c, n) => { c.root.visible = c.floor.visible = i < 0 || n === i; });
  $("all").setAttribute("aria-pressed", String(i < 0));
  document.querySelectorAll("#cards button").forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
}

function cards() {
  entries.forEach((e, i) => {
    const card = document.createElement("section");
    const add = (tag: string, text: string, cls = "") => { const x = document.createElement(tag); x.textContent = text; x.className = cls; card.append(x); return x; };
    add("h2", e.name);
    add("p", e.description);
    if (e.problems.length) for (const p of e.problems) add("p", p, "problem");
    else add("p", "Every check passed");
    add("p", `${e.rounds} ${e.rounds === 1 ? "round" : "rounds"}, ${e.minutes} min, $${e.cost.toFixed(2)}. ${e.triangles} triangles, ${e.height.toFixed(2)} m tall.`, "facts");
    add("button", "Look closer").onclick = () => setFocus(focus === i ? -1 : i);
    $("cards").append(card);
  });
}

function controls() {
  for (const [name, text] of CLIPS) {
    const b = document.createElement("button");
    b.textContent = text;
    b.dataset.clip = name;
    b.onclick = () => play(name);
    $("clips").append(b);
  }
  $<HTMLInputElement>("speed").oninput = (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    $("speedText").textContent = `${v}x`;
    for (const c of characters) c.mixer.timeScale = v;
  };
  $("gear").onclick = () => {
    const hide = $("gear").getAttribute("aria-pressed") !== "true";
    $("gear").setAttribute("aria-pressed", String(hide));
    for (const c of characters) for (const parts of Object.values(c.gear)) for (const p of parts) p.visible = !hide;
  };
  $("swap").onclick = () => giveGear(swap + 1);
  $("all").onclick = () => setFocus(-1);
  let x: number | undefined;
  canvas.onpointerdown = (e) => { x = e.clientX; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => { if (x !== undefined) { turn += (e.clientX - x) * .01; x = e.clientX; } };
  canvas.onpointerup = canvas.onpointercancel = () => { x = undefined; };
  canvas.onwheel = (e) => { if (focus >= 0 || e.ctrlKey) { e.preventDefault(); zoom = Math.min(2, Math.max(.4, zoom * Math.exp(e.deltaY * .001))); } };
}

const clock = new THREE.Timer();
function frame(time: number) {
  clock.update(time);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const wide = focus < 0 ? characters.length * SPACING + .4 : 2.2, tall = 2.9;
  const distance = Math.max(tall, wide / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(VIEW / 2)) * zoom;
  camera.position.set(focus < 0 ? 0 : characters[focus]!.root.position.x, 1.1 + distance * .14, distance);
  camera.lookAt(camera.position.x, 1.1, 0);
  camera.updateProjectionMatrix();
  for (const c of characters) { c.root.rotation.y = turn; c.mixer.update(Math.min(clock.getDelta(), .1)); }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

async function start() {
  await Promise.all(entries.map(load));
  cards();
  controls();
  setFocus(-1);
  play(clip);
  requestAnimationFrame(frame);
}
start().catch((e) => { $("error").textContent = `The characters could not be shown: ${e.message}`; });
