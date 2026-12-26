import * as THREE from "three";
import type { Colors, Part } from "../src/colors.ts";
import { ROLES } from "../src/demos.ts";
import type { Gather, Mode } from "./gather.ts";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type Slot = "weapon" | "shield";
/** What a slot shows: its own gear, nothing, or the item at an address. */
export type Held = string | "none" | undefined;
/** The preset's colors, what is painted over them, and the one color to point out. */
export type Paint = { palette: Record<string, string>; colors: Colors; lit?: { part: Part; name: string } };
/** Where a figure stands on the canvas, in pixels. It may swing its arms past this. */
export type Box = { x: number; y: number; w: number; h: number };
/** An animal shows its side, and so does a car, a little less. Everything else faces the front. */
export const sideways = (s: THREE.Vector3, alive: boolean) => s.z > s.x * 1.5 && s.z > s.y ? alive ? 1.05 : .8 : undefined;
export const VIEW = 20;
/** How a model takes the place of what stands there: at once, or from the floor up. One that still grows never makes the camera come closer. */
export type Arrival = { gently?: boolean; growing?: boolean };
const GEAR = new Set(["weapon", "shield"]), TILT = .16, SWEEP = 1.1;

/** One model with its light and its shadow. The page's viewer and the pictures in the library both draw these. */
export class Figure {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(VIEW, 1, .05, 100);
  root?: THREE.Object3D;
  size = { height: 1.8, width: 1.6 };
  turn = .5;
  /** What the camera is set to. It follows the size slowly when a model arrives gently. */
  view = { ...this.size };
  private gather?: Gather; private mode: Mode = "scatter"; private growing = false; private spread = 1; private spreadTo = 1; private turnTo?: number;
  private leaving?: THREE.Object3D; private sweep?: { at: number; from: number; top: number; keep: THREE.Plane; give: THREE.Plane };
  private floor: THREE.Mesh;
  private sun = new THREE.DirectionalLight("#fff4e4", 3);
  private mixer?: THREE.AnimationMixer;
  private clips: THREE.AnimationClip[] = [];
  private gear: THREE.Object3D[] = [];
  /** Has a skeleton. Buildings and cars have clips too, but none. */
  private living = false;
  private clip = "idle"; private gearShown = true; private closed = false; private wanted = 0; private changed: () => void;
  private slots = new Map<Slot, { bone: THREE.Object3D; own: THREE.Object3D[]; place: THREE.Matrix4 }>(); private held = new Map<Slot, THREE.Object3D>(); private wish: Partial<Record<Slot, Held>> = {}; private shows: Partial<Record<Slot, Held>> = {};
  private edges = false; private lines: THREE.Mesh[] = []; private colors?: Record<string, string>; private paint?: THREE.Texture;
  private painting?: Paint; private parts = new Map<Part, { meshes: THREE.Mesh[]; wide: number; paint?: THREE.Texture }>();

  constructor(changed = () => {}) {
    this.changed = changed;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 2;
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: .22, depthWrite: false }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.visible = false;
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#8d95a3", 1.9), this.sun, this.sun.target, this.floor);
  }

  /** Returns the clips it found. A newer call wins over one that is still loading. */
  async load(url: string, { gently = false, growing = false }: Arrival = {}) {
    const ticket = ++this.wanted, gltf = await new GLTFLoader().loadAsync(url);
    if (ticket !== this.wanted || this.closed) { drop(gltf.scene); return; }
    this.settle();
    const old = this.root, was = this.size, more = growing && this.growing, first = !this.present, still = calm();
    if (old) { if (gently && !more && !still) this.leaving = old; else { this.scene.remove(old); drop(old); } }
    this.root = gltf.scene;
    this.clips = gltf.animations;
    this.gear = [];
    this.slots.clear(); this.held.clear(); this.shows = {};
    this.lines = [];
    this.mixer = new THREE.AnimationMixer(this.root);
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (GEAR.has(o.name) && ((o as THREE.Bone).isBone || o.children.some((c) => (c as THREE.Mesh).isMesh))) {
        this.gear.push(...o.children);
        // items keep their points as they are drawn: upright, with the grip at the origin. This turns and moves them to the bone at rest.
        const turn = o.name === "weapon" ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : new THREE.Matrix4().makeRotationY(Math.PI / 2);
        const place = o.matrixWorld.clone().invert().multiply(new THREE.Matrix4().setPosition(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld))).multiply(turn);
        this.slots.set(o.name as Slot, { bone: o, own: [...o.children], place });
      }
      if ((o as THREE.Mesh).isMesh) sharp(o as THREE.Mesh);
    });
    this.living = false; this.root.traverse((o) => { this.living ||= !!(o as THREE.SkinnedMesh).isSkinnedMesh; });
    this.sortParts();
    const box = new THREE.Box3().setFromObject(this.root), s = box.getSize(new THREE.Vector3()), across = Math.hypot(s.x, s.z);
    // characters swing their arms and weapons, so they get room; an item fills the view
    this.size = this.living ? { height: Math.max(.6, box.max.y), width: Math.max(1.2, s.x, s.z) } : { height: Math.max(.05, box.max.y), width: Math.max(.05, across) };
    const to = sideways(s, this.living), long = this.living && !!to;
    // what is still growing changes its shape all the time, so it stays as it stood
    if (to && (first || !gently)) this.turn = to; else if (to && !growing) this.turnTo = to;
    // gear can stand out to one side only, so the reach is measured in the pose and turn you see first
    const idle = this.clips.find((c) => c.name === "idle");
    if (idle && !long) {
      this.mixer.clipAction(idle).play(); this.mixer.update(0);
      this.root.rotation.y = this.turn; this.root.updateMatrixWorld(true);
      const seen = new THREE.Box3().setFromObject(this.root, true);
      this.size.width = Math.max(this.size.width, 1.8 * Math.max(-seen.min.x, seen.max.x));   // slightly less than twice: there is some room beside the box
      this.mixer.stopAllAction(); this.root.rotation.y = 0; this.root.updateMatrixWorld(true);
    }
    const least = growing ? old ? was : this.gather?.size : undefined, by = old ? 1 : this.gather?.size.share ?? 1;
    // the first part of a half-finished one must not fill the whole view, and a new part must not make the others jump
    if (least) this.size = { height: Math.max(this.size.height, least.height * by), width: Math.max(this.size.width, least.width * by) };
    this.growing = growing;
    this.spreadTo = long ? this.size.width * .46 : this.living || (growing && this.size.height > this.size.width) ? this.size.height * .34 : this.size.width * .56;
    if (first || !gently || still) { this.view = { ...this.size }; this.spread = this.spreadTo; }
    this.floor.scale.setScalar(this.spread);
    this.floor.position.y = -.004 * Math.min(1, this.size.height);
    this.floor.visible = true;
    this.light();
    this.scene.add(this.root);
    this.recolor(this.colors);
    this.repaint(this.painting);
    this.showEdges(this.edges);
    this.showGear(this.gearShown);
    this.play(this.clip);
    if (this.gather && growing) this.gather.halo = true;
    if (gently && !first && !more && !still) {
      const alone = growing && !old;                            // it hides nothing, so there is no need to begin at the floor
      this.sweep = { at: 0, from: alone ? box.min.y : 0, top: alone ? box.max.y * 1.02 : Math.max(this.size.height, was.height) * 1.06, keep: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), give: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0) };
      cut(this.root, this.sweep.keep);
      if (this.leaving) cut(this.leaving, this.sweep.give);
    } else if (!growing) this.scatter();
    void this.hold(this.wish).catch(() => {});             // the stage tells about it when the choice is made
    this.changed();
    return this.clips.map((c) => c.name);
  }

  /** Tries things on without changing the model. Rejects when an item cannot be loaded. */
  async hold(wish: Partial<Record<Slot, Held>>) {
    this.wish = wish;
    await Promise.all([...this.slots].map(async ([slot, { bone, own, place }]) => {
      const want = wish[slot];
      if (this.shows[slot] === want) return;
      this.shows[slot] = want;
      const made = want && want !== "none" ? await new GLTFLoader().loadAsync(want) : undefined;
      // something else was chosen, or another model shown, while this was loading
      if (this.shows[slot] !== want || this.slots.get(slot)?.bone !== bone || this.closed) { if (made) drop(made.scene); return; }
      const old = this.held.get(slot);
      if (old) { bone.remove(old); this.lines = this.lines.filter((l) => l.parent !== old); drop(old); this.held.delete(slot); }
      if (made) {
        const group = new THREE.Group();
        made.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { sharp(mesh); const copy = new THREE.Mesh(mesh.geometry, mesh.material); copy.castShadow = copy.receiveShadow = true; group.add(copy); } });
        group.applyMatrix4(place);
        bone.add(group);
        this.held.set(slot, group);
      }
      this.gear = this.gear.filter((g) => !own.includes(g) && g !== old);
      for (const g of own) g.visible = false;
      this.gear.push(...made ? [this.held.get(slot)!] : want ? [] : own);
      for (const l of this.lines) { l.parent?.remove(l); (l.material as THREE.Material).dispose(); }
      this.lines = [];
      this.showEdges(this.edges);
      this.showGear(this.gearShown);
    }));
  }

  play(name: string) {
    this.clip = name;
    this.mixer?.stopAllAction();
    const found = this.clips.find((c) => c.name === name);
    if (!found) return;
    const action = this.mixer!.clipAction(found);
    if (name === "open") { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }      // a door that has opened stays open
    action.play();
  }
  step(seconds: number) {
    this.mixer?.update(seconds);
    const by = 1 - Math.exp(-seconds * 3);
    this.view.height += (this.size.height - this.view.height) * by;
    this.view.width += (this.size.width - this.view.width) * by;
    if (this.turnTo !== undefined) { this.turn += (this.turnTo - this.turn) * by; if (Math.abs(this.turnTo - this.turn) < .002) this.turnTo = undefined; }
    this.floor.scale.setScalar(this.spread += (this.spreadTo - this.spread) * by);
    this.gather?.set(this.mode);
    this.gather?.step(seconds);
    (this.floor.material as THREE.MeshBasicMaterial).opacity = .22 * (this.root ? 1 : this.gather?.floor ?? 1);
    if (!this.sweep) return;
    const s = this.sweep, share = Math.min(1, s.at += seconds / SWEEP), height = s.from + (s.top - s.from) * share * share * (3 - 2 * share);
    s.keep.constant = height; s.give.constant = -height;
    if (this.gather && !this.growing) {
      if (this.gather.halo) { this.gather.halo = false; this.gather.gone = Infinity; } else if (this.gather.gone < height) this.gather.gone = height;
    }
    if (share === 1) { this.settle(); if (!this.growing) this.scatter(); }
  }
  /** Turning by hand wins over the turn that an arriving model asks for. */
  rotate(by: number) { this.turnTo = undefined; this.turn += by; }
  face() { for (const o of [this.root, this.leaving, this.gather?.mesh]) if (o) o.rotation.y = this.turn; }
  /** There is something to draw. */
  get present() { return !!(this.root ?? this.gather); }

  /** Loose triangles stand here until there is a model. */
  wait(gather: Gather) {
    if (this.root || this.closed) { gather.close(); return; }
    this.gather = gather;
    const { height, width, turn } = gather.size;
    this.size = { height, width }; this.view = { ...this.size };
    if (turn) this.turn = turn;
    this.floor.scale.setScalar(this.spread = this.spreadTo = this.size.height * .34);
    this.floor.visible = true;
    this.light();
    this.scene.add(gather.mesh);
  }
  /** What the loose triangles do, now or once they are there. */
  behave(mode: Mode) { this.mode = mode; }
  private scatter() { this.gather?.close(); this.gather = undefined; }
  /** Ends the change from one model to the next. */
  private settle() {
    if (!this.sweep) return;
    this.sweep = undefined;
    if (this.root) cut(this.root);
    if (this.leaving) { this.scene.remove(this.leaving); drop(this.leaving); this.leaving = undefined; }
  }
  private light() {
    const far = Math.max(this.size.height, this.size.width) * 1.5, cam = this.sun.shadow.camera;
    this.sun.position.set(-.55 * far, 1.15 * far, 1.1 * far);
    this.sun.target.position.set(0, this.size.height / 2, 0);
    Object.assign(cam, { left: -far, right: far, top: far, bottom: -far, near: .01, far: far * 4 });
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = far * .008;
  }
  /** Stops at one moment of a clip, as a share of its length. */
  pose(name: string, share: number) {
    this.play(name);
    const found = this.clips.find((c) => c.name === name);
    this.mixer?.setTime(found ? found.duration * share : 0);
  }

  /** Shows a demo in the colors of a preset: one color per role. */
  recolor(colors?: Record<string, string>) {
    this.colors = colors;
    if (!colors || !this.root) return;
    // roles were added at the end when buildings came, and the older demos have only the first ones
    let wide = 0;
    this.root.traverse((o) => { const map = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map; if (map) wide = (map.image as { width: number }).width; });
    this.paint?.dispose();
    this.paint = paletteOf(Object.keys(ROLES).slice(0, wide).map((r) => colors[r] ?? ROLES[r]!));
    this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.map) { if (m.map !== this.paint) m.map.dispose(); m.map = this.paint!; m.needsUpdate = true; } });
  }

  /** Which meshes belong to the body and which to its gear. Each part gets materials of its own, so it can be painted alone. */
  private sortParts() {
    this.parts.clear();
    const own = new Map<THREE.Object3D, Part>();
    for (const [slot, { own: things }] of this.slots) for (const t of things) t.traverse((o) => { own.set(o, slot); });
    this.root!.traverse((o) => {
      const mesh = o as THREE.Mesh, map = mesh.isMesh ? (mesh.material as THREE.MeshStandardMaterial).map : undefined;
      if (!map) return;
      const part = own.get(o) ?? (this.living ? "body" : "item"), known = this.parts.get(part) ?? { meshes: [], wide: (map.image as { width: number }).width };
      mesh.material = (mesh.material as THREE.Material).clone();
      known.meshes.push(mesh);
      this.parts.set(part, known);
    });
  }

  /** Shows the model in other colors, without changing its file. See blender/recolor.py for the columns. */
  repaint(painting?: Paint) {
    this.painting = painting;
    if (!painting) return;
    const { palette, colors, lit } = painting, names = Object.keys(palette);
    for (const [part, p] of this.parts) {
      const hex = (name: string) => { const c = colors[part]?.[name] ?? palette[name]!; return !lit || (lit.part === part && lit.name === name) ? c : dim(c); };
      const old = p.paint, paint = p.paint = paletteOf(Array.from({ length: p.wide }, (_, i) => hex(names[i % names.length]!)));
      for (const m of p.meshes) { const material = m.material as THREE.MeshStandardMaterial; if (!old) material.map?.dispose(); material.map = paint; material.needsUpdate = !old; }
      old?.dispose();
    }
  }

  /** Draws the edges of every triangle over the model. They follow the animation. */
  showEdges(on: boolean) {
    this.edges = on;
    if (!on || this.lines.length || !this.root) { this.showGear(this.gearShown); return; }
    const meshes: THREE.Mesh[] = [];
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const mesh of meshes) {
      const line = mesh.clone(false) as THREE.Mesh;                  // a skinned clone keeps following the same skeleton
      line.material = new THREE.MeshBasicMaterial({ color: "#0b0f14", wireframe: true, transparent: true, opacity: .6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      line.userData = { of: mesh };
      line.renderOrder = 1;
      line.frustumCulled = line.castShadow = line.receiveShadow = false;
      mesh.parent!.add(line);
      this.lines.push(line);
    }
    this.showGear(this.gearShown);
  }

  get hasGear() { return this.gear.length > 0; }
  showGear(shown: boolean) { this.gearShown = shown; for (const g of this.gear) g.visible = shown;
    // the edges belong to a mesh beside them, and are hidden with it
    for (const l of this.lines) l.visible = this.edges && (l.userData.of as THREE.Mesh).visible;
  }
  set shadow(on: boolean) { this.floor.visible = on; }

  /** Points the camera so that something of this size stands in the box, on a canvas that reaches past it. */
  aim(box: Box, canvas: { w: number; h: number }, middle: THREE.Vector3, tall: number, wide: number, near = 0) {
    const c = this.camera, seen = Math.max(tall, wide / (box.w / box.h)), distance = seen / 2 / Math.tan(THREE.MathUtils.degToRad(VIEW / 2)) + near;
    c.setViewOffset(box.w, box.h, -box.x, -box.y, canvas.w, canvas.h);
    middle.y += (seen - tall) / 2;                                // a wide model stands on the floor too, with the free space above it
    c.near = distance / 50; c.far = distance * 4;
    c.position.set(middle.x, middle.y + distance * TILT, middle.z + distance);
    c.lookAt(middle);
    c.updateProjectionMatrix();
  }

  close() {
    this.closed = true;
    this.settle(); this.scatter();
    if (this.root) drop(this.root);
    this.paint?.dispose();
    this.sun.dispose();
    this.floor.geometry.dispose(); (this.floor.material as THREE.Material).dispose();
  }
}

export function makeRenderer(canvas?: HTMLCanvasElement) {
  const r = new THREE.WebGLRenderer({ ...(canvas ? { canvas } : {}), antialias: true, alpha: true, preserveDrawingBuffer: !canvas });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.autoClear = false;
  r.localClippingEnabled = true;                // for a model that arrives from the floor up
  r.setClearColor("#000000", 0);
  return r;
}

/** Empties the canvas. Shadows are drawn with a clear color of their own, so ours is set again each time. */
export function wipe(r: THREE.WebGLRenderer) { r.setRenderTarget(null); r.setClearColor("#000000", 0); r.clear(); }

/** Shows figures side by side on one canvas. Drag turns the one under the pointer, pinch or ctrl-scroll zooms. */
export class Viewer {
  readonly figures: Figure[];
  /** Says where each figure stands. One without a place is not drawn. */
  layout: (w: number, h: number) => (Box | undefined)[] = (w, h) => [{ x: 0, y: 0, w, h }];
  /** All figures at the same scale, to compare them. */
  together = false;
  private renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private clock = new THREE.Timer();
  private zoom = 1; private stopped = false; private dragging?: { x: number; figure: Figure };

  constructor(canvas: HTMLCanvasElement, many = 1) {
    this.canvas = canvas;
    this.renderer = makeRenderer(canvas);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.figures = Array.from({ length: many }, () => new Figure());
    canvas.onpointerdown = (e) => { this.dragging = { x: e.clientX, figure: this.under(e.offsetX) }; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => { if (this.dragging) { this.dragging.figure.rotate((e.clientX - this.dragging.x) * .01); this.dragging.x = e.clientX; } };
    canvas.onpointerup = canvas.onpointercancel = () => { this.dragging = undefined; };
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    canvas.onkeydown = (e) => { const by = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (by) { for (const f of this.figures) f.rotate(by); e.preventDefault(); } };
    this.sight.observe(canvas);
    requestAnimationFrame(this.frame);
  }

  private under(x: number) {
    const boxes = this.layout(this.canvas.clientWidth, this.canvas.clientHeight), far = (b?: Box) => b ? Math.abs(b.x + b.w / 2 - x) : Infinity;
    return this.figures.reduce((a, f, i) => far(boxes[i]) < far(boxes[this.figures.indexOf(a)]) ? f : a);
  }
  /** Draws only while the canvas is on the screen. */
  private seen = true; private asleep = false;
  private sight = new IntersectionObserver(([e]) => { this.seen = e!.isIntersecting; if (this.seen && this.asleep) { this.asleep = false; requestAnimationFrame(this.frame); } });
  private wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoom = Math.min(1.6, Math.max(.35, this.zoom * Math.exp(e.deltaY * .004))); } };

  private frame = (time: number) => {
    if (this.stopped) return;
    if (!this.seen) { this.asleep = true; return; }
    this.clock.update(time);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) {
      const ratio = this.renderer.getPixelRatio();
      if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) this.renderer.setSize(w, h, false);
      const by = Math.min(this.clock.getDelta(), .1), boxes = this.layout(w, h), drawn = this.figures.filter((f, i) => boxes[i] && f.present);
      const most = { height: Math.max(...drawn.map((f) => f.view.height)), width: Math.max(...drawn.map((f) => f.view.width)) };
      wipe(this.renderer);
      this.figures.forEach((f, i) => {
        const box = boxes[i];
        f.step(by);                                               // also when hidden, so that both stay in step
        if (!box || !f.present) return;
        const { height, width } = this.together ? most : f.view;
        f.aim(box, { w, h }, new THREE.Vector3(0, height * .5, 0), height * 1.14 * this.zoom, width * 1.05 * this.zoom);
        f.face();
        this.renderer.clearDepth();
        this.renderer.render(f.scene, f.camera);
      });
    }
    requestAnimationFrame(this.frame);
  };

  close() {
    this.stopped = true;
    this.sight.disconnect();
    this.canvas.removeEventListener("wheel", this.wheel);
    for (const f of this.figures) f.close();
    this.renderer.dispose();
  }
}

/** The same image that blender/agine/palette.py makes: a column per color, rows from light to dark. */
function paletteOf(colors: string[]) {
  const rows = [1.16, 1.08, 1, .91, .82, .72, .62, .52], data = new Uint8Array(colors.length * rows.length * 4), c = new THREE.Color();
  rows.forEach((f, y) => colors.forEach((hex, x) => {
    c.set(`#${hex}`).multiplyScalar(f);
    data.set(c.convertLinearToSRGB().toArray().map((v) => Math.min(255, Math.round(v * 255))).concat(255), (y * colors.length + x) * 4);
  }));
  const t = new THREE.DataTexture(data, colors.length, rows.length);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const dim = (hex: string) => new THREE.Color(`#${hex}`).lerp(new THREE.Color("#8d929c"), .82).getHexString();

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Shows only one side of a plane. */
function cut(root: THREE.Object3D, plane?: THREE.Plane) {
  root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.clippingPlanes = plane ? [plane] : null; m.clipShadows = !!plane; } });
}

/** Palette colors must not mix with their neighbors, and moving parts must not disappear at the edge of the picture. */
function sharp(mesh: THREE.Mesh) {
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  const map = (mesh.material as THREE.MeshStandardMaterial).map;
  if (map) { map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
}

function drop(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const m = mesh.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.dispose();
  });
}
