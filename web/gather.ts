import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { nearestDemo } from "../src/demos.ts";
import type { Phase } from "../src/phases.ts";
import { calm, sideways } from "./viewer.ts";

/** How the loose triangles behave. */
export type Mode = "rest" | "scatter" | "gather" | "assemble" | "snap" | "whole";
const MODES: Record<Phase, Mode> = { reading: "scatter", thinking: "gather", writing: "assemble", building: "snap", checking: "whole", improving: "assemble", painting: "whole" };
/** A job that waits or has stopped leaves its triangles lying on the floor. */
export const modeOf = (phase: Phase | undefined, running: boolean): Mode => running ? phase ? MODES[phase] : "scatter" : "rest";

/** How fast a triangle follows its place, which share of the loose ones can be seen, and how dark the shadow under all of them is. Few and large is calmer than all at once. */
const FEEL: Record<Mode, { pull: number; seen: number; floor: number }> = {
  rest: { pull: 2.2, seen: .12, floor: 0 }, scatter: { pull: .9, seen: .1, floor: 0 }, gather: { pull: 1.1, seen: .22, floor: .35 }, assemble: { pull: 2.6, seen: .16, floor: .9 }, snap: { pull: 9, seen: 1, floor: 1 }, whole: { pull: 4, seen: 1, floor: 1 },
};
const TONES = ["#d3d8e1", "#b5bdca", "#969fb0", "#7b8598"], ACCENT = "#f2603a", GAP = .3, FILL = 16, ROUND = 26, TURN = Math.PI * 2;
/** The size of the figure, the share of it that the real model will have at least, and how far it is turned when its side says more than its front. */
export type Rough = { height: number; width: number; share: number; turn?: number };
/** The moment shown to people who asked for less motion. */
const STILL = { time: 7, since: FILL + ROUND * .5 };

/** Loose triangles that drift, gather and fold into a rough figure, while there is no model yet. They never claim how far the work is: a figure that is being shaped keeps a gap that travels through it. */
export class Gather {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly size: Rough;
  /** From 0 to 1: how much of a shadow they throw together. */
  floor = 0;
  /** Everything up to this height gives way to the real model. */
  gone = -1;
  /** Only a few stay, and circle a model that is still growing. */
  halo = false;
  private mode: Mode = "scatter"; private time = 0; private since = 0; private started = false;
  private readonly still = calm();
  /** Each corner twice: where the figure needs it, and in the plain triangle that drifts about. */
  private readonly many: number; private readonly corners: Float32Array; private readonly plain: Float32Array; private readonly fold: Float32Array; private readonly home: THREE.Vector3[] = []; private readonly out: THREE.Vector3[] = []; private readonly flat: THREE.Quaternion[] = []; private readonly axis: THREE.Vector3[] = [];
  /** Four numbers by chance for each triangle, and its place in the order from the floor up. */
  private readonly luck: number[][] = []; private readonly order: number[] = [];
  private readonly at: THREE.Vector3[] = []; private readonly turn: THREE.Quaternion[] = []; private readonly scale: Float32Array;

  constructor(points: THREE.Vector3[], size: Rough) {
    const many = this.many = Math.floor(points.length / 3), chance = dice(7), up = new THREE.Vector3(0, 1, 0), tone = new THREE.Color(), colors = new Float32Array(many * 9);
    this.size = size;
    this.corners = new Float32Array(many * 9); this.plain = new Float32Array(many * 9); this.fold = new Float32Array(many); this.scale = new Float32Array(many);
    for (let i = 0; i < many; i++) {
      const p = points.slice(i * 3, i * 3 + 3) as [THREE.Vector3, THREE.Vector3, THREE.Vector3], middle = new THREE.Vector3().add(p[0]).add(p[1]).add(p[2]).divideScalar(3), luck = [chance(), chance(), chance(), chance()];
      const out = new THREE.Triangle(...p).getNormal(new THREE.Vector3());
      const side = p[0].clone().sub(middle).normalize(), wide = size.height * (.045 + .035 * luck[3]!);
      p.forEach((v, n) => { v.clone().sub(middle).toArray(this.corners, i * 9 + n * 3); side.clone().applyAxisAngle(out, n * TURN / 3).multiplyScalar(wide).toArray(this.plain, i * 9 + n * 3); });
      this.home.push(middle); this.out.push(out); this.luck.push(luck);
      this.flat.push(new THREE.Quaternion().setFromAxisAngle(up, luck[2]! * TURN).multiply(new THREE.Quaternion().setFromUnitVectors(out, up)));
      this.axis.push(new THREE.Vector3(chance() - .5, chance() - .5, chance() - .5).normalize());
      this.order.push(Math.min(1, Math.max(0, middle.y / size.height * .92 + luck[3]! * .08)));
      this.at.push(new THREE.Vector3()); this.turn.push(new THREE.Quaternion());
      tone.set(chance() < .07 ? ACCENT : TONES[Math.floor(chance() * TONES.length)]!);
      for (let n = 0; n < 3; n++) tone.toArray(colors, i * 9 + n * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(many * 9), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: 1 }));
    this.mesh.frustumCulled = false;                       // they are never where the first ones were
  }

  set(mode: Mode) { if (mode !== this.mode) { this.mode = mode; this.since = 0; } }

  step(seconds: number) {
    this.time = this.still ? STILL.time : this.time + seconds;
    this.since = this.still ? STILL.since : this.since + seconds;
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), corner = new THREE.Vector3(), plain = new THREE.Vector3(), feel = FEEL[this.mode], place = this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, points = place.array as Float32Array;
    const share = Math.max(feel.seen, 26 / this.many), few = Math.max(.05, 10 / this.many);         // a simple figure has few triangles, so more of them are seen
    const jump = this.still || !this.started, pull = (by: number) => jump ? 1 : 1 - Math.exp(-seconds * by);
    this.floor += (feel.floor - this.floor) * pull(1.5);
    for (let i = 0; i < this.many; i++) {
      const home = this.want(i, at, turn), rank = i * .618 % 1, seen = this.halo ? rank < few : this.home[i]!.y > this.gone && (home || rank < share);
      const by = pull(feel.pull * (.6 + .8 * this.luck[i]![3]!));
      this.at[i]!.lerp(at, by); this.turn[i]!.slerp(turn, by);
      this.scale[i]! += ((seen ? 1 : 0) - this.scale[i]!) * pull(this.gone > 0 ? 14 : 2.5);
      this.fold[i]! += ((home ? 1 : 0) - this.fold[i]!) * by;
      for (let n = 0; n < 3; n++) corner.fromArray(this.corners, i * 9 + n * 3).lerp(plain.fromArray(this.plain, i * 9 + n * 3), 1 - this.fold[i]!).multiplyScalar(this.scale[i]!).applyQuaternion(this.turn[i]!).add(this.at[i]!).toArray(points, i * 9 + n * 3);
    }
    place.needsUpdate = true;
    this.started = true;
  }

  /** Where one triangle wants to be right now, and whether that is its place in the figure. */
  private want(i: number, at: THREE.Vector3, turn: THREE.Quaternion) {
    const { height } = this.size, wide = Math.min(this.size.width * .5, height * .8), t = this.time, home = this.home[i]!, [a, b, c, d] = this.luck[i] as [number, number, number, number], order = this.order[i]!;
    const around = (angle: number, far: number, y: number) => at.set(Math.cos(angle) * far, y, Math.sin(angle) * far * .8);
    const tumble = (speed: number) => turn.setFromAxisAngle(this.axis[i]!, d * TURN + t * speed);
    if (this.halo) { around(a * TURN + t * .16, wide * (1.15 + .3 * b), height * (.1 + .85 * c) + Math.sin(t * .5 + d * TURN) * height * .03); tumble(.4); return false; }
    if (this.mode === "rest") { around(a * TURN, Math.sqrt(b) * wide * 1.25, height * (.004 + .004 * c)); turn.copy(this.flat[i]!); return false; }
    if (this.mode === "scatter") { around(a * TURN + t * .07, wide * (.15 + .85 * Math.sqrt(b)), height * (.05 + 1.02 * c) + Math.sin(t * .45 + d * TURN) * height * .035); tumble(.3); return false; }
    if (this.mode === "gather") {
      // a slow whirl that already leans towards the figure, and lets go again
      const near = .34 + .2 * Math.sin(t * .55 + order * 5);
      around(a * TURN + t * (.42 - .22 * b), wide * (.2 + .6 * b), height * (.12 + .8 * (c * .5 + order * .5)));
      at.lerp(home, near);
      tumble(.5);
      return false;
    }
    at.copy(home); turn.identity();
    if (this.mode === "assemble") {
      const front = this.since < FILL ? this.since / FILL : (this.since - FILL) / ROUND % 1, away = this.since < FILL ? order > front : (order - front + 1) % 1 < GAP && this.since - FILL > ROUND * .02;
      if (away) { const angle = a * TURN + t * .3, far = wide * (.55 + .5 * b); at.set(Math.cos(angle) * far, height * (.25 + .65 * (order * .6 + c * .4)) + Math.sin(t * .6 + d * TURN) * height * .03, Math.sin(angle) * far * .8); tumble(.6); return false; }
    }
    if (this.mode === "snap" && !this.still) { const wave = t % 3.4 / 2.2 * 1.3 - .15, near = (order - wave) / .07; at.addScaledVector(this.out[i]!, height * .05 * Math.exp(-near * near)); }
    return true;
  }

  close() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** The triangles of a simple demo of the right kind, standing as it stands. A kind without a demo gets a plain cut stone, which looks like nothing in particular. */
export async function makeGather(kind = "humanoid") {
  const alive = kind === "humanoid" || kind === "quadruped", { url } = nearestDemo(kind, alive ? 500 : 100);
  if (!url.includes(`/${kind}-`)) {
    const stone = new THREE.IcosahedronGeometry(.5, 1).translate(0, .5, 0), p = stone.getAttribute("position"), corners = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
    stone.dispose();
    return new Gather(corners, { height: 1, width: 1, share: .3 });
  }
  const { scene, animations } = await new GLTFLoader().loadAsync(url), idle = animations.find((c) => c.name === "idle"), points: THREE.Vector3[] = [];
  if (idle) { const m = new THREE.AnimationMixer(scene); m.clipAction(idle).play(); m.update(0); }
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry, many = index?.count ?? attributes.position!.count;
    for (let i = 0; i < many; i++) points.push(mesh.getVertexPosition(index ? index.getX(i) : i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
    const material = mesh.material as THREE.MeshStandardMaterial;
    mesh.geometry.dispose(); material.map?.dispose(); material.dispose();
  });
  const box = new THREE.Box3().setFromPoints(points), s = box.getSize(new THREE.Vector3());
  return new Gather(points, { height: box.max.y, width: Math.max(alive ? 1.2 : box.max.y * .9, s.x, s.z), share: kind === "humanoid" ? 1 : alive ? .7 : .5, turn: sideways(s, alive) });
}

/** The same chances every time, so a page that is opened again looks the same. */
function dice(seed: number) { return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
