import * as THREE from "three";
import type { Colors, Part } from "../src/colors.ts";
import { ROLES } from "../src/demos.ts";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type Slot = "weapon" | "shield";
/** What a slot shows: its own gear, nothing, or the item at an address. */
export type Held = string | "none" | undefined;
/** The preset's colors, what is painted over them, and the one color to point out. */
export type Paint = { palette: Record<string, string>; colors: Colors; lit?: { part: Part; name: string } };
/** Where a figure stands on the canvas, in pixels. It may swing its arms past this. */
export type Box = { x: number; y: number; w: number; h: number };
export const VIEW = 20;
const GEAR = new Set(["weapon", "shield"]), TILT = .16;

/** One model with its light and its shadow. The page's viewer and the pictures in the library both draw these. */
export class Figure {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(VIEW, 1, .05, 100);
  root?: THREE.Object3D;
  size = { height: 1.8, width: 1.6 };
  turn = .5;
  private floor: THREE.Mesh;
  private sun = new THREE.DirectionalLight("#fff4e4", 3);
  private mixer?: THREE.AnimationMixer;
  private clips: THREE.AnimationClip[] = [];
  private gear: THREE.Object3D[] = [];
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
  async load(url: string) {
    const ticket = ++this.wanted, gltf = await new GLTFLoader().loadAsync(url);
    if (ticket !== this.wanted || this.closed) { drop(gltf.scene); return; }
    if (this.root) { this.scene.remove(this.root); drop(this.root); }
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
    this.sortParts();
    const box = new THREE.Box3().setFromObject(this.root), s = box.getSize(new THREE.Vector3()), across = Math.hypot(s.x, s.z);
    // characters swing their arms and weapons, so they get room; an item fills the view
    this.size = this.clips.length ? { height: Math.max(.6, box.max.y), width: Math.max(1.2, s.x, s.z) } : { height: Math.max(.05, box.max.y), width: Math.max(.05, across) };
    const long = this.clips.length > 0 && s.z > s.x * 1.5 && s.z > s.y;
    if (long) this.turn = 1.05;                                                             // an animal shows its side
    // gear can stand out to one side only, so the reach is measured in the pose and turn you see first
    const idle = this.clips.find((c) => c.name === "idle");
    if (idle && !long) {
      this.mixer.clipAction(idle).play(); this.mixer.update(0);
      this.root.rotation.y = this.turn; this.root.updateMatrixWorld(true);
      const seen = new THREE.Box3().setFromObject(this.root, true);
      this.size.width = Math.max(this.size.width, 1.8 * Math.max(-seen.min.x, seen.max.x));   // slightly less than twice: there is some room beside the box
      this.mixer.stopAllAction(); this.root.rotation.y = 0; this.root.updateMatrixWorld(true);
    }
    this.floor.scale.setScalar(long ? this.size.width * .46 : this.clips.length ? this.size.height * .34 : this.size.width * .56);
    this.floor.position.y = -.004 * Math.min(1, this.size.height);
    this.floor.visible = true;
    const far = Math.max(this.size.height, this.size.width) * 1.5, cam = this.sun.shadow.camera;
    this.sun.position.set(-.55 * far, 1.15 * far, 1.1 * far);
    this.sun.target.position.set(0, this.size.height / 2, 0);
    Object.assign(cam, { left: -far, right: far, top: far, bottom: -far, near: .01, far: far * 4 });
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = far * .008;
    this.scene.add(this.root);
    this.recolor(this.colors);
    this.repaint(this.painting);
    this.showEdges(this.edges);
    this.showGear(this.gearShown);
    this.play(this.clip);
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
    if (found) this.mixer?.clipAction(found).play();
  }
  step(seconds: number) { this.mixer?.update(seconds); }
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
    this.paint?.dispose();
    this.paint = paletteOf(Object.keys(ROLES).map((r) => colors[r] ?? ROLES[r]!));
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
      const part = own.get(o) ?? (this.clips.length ? "body" : "item"), known = this.parts.get(part) ?? { meshes: [], wide: (map.image as { width: number }).width };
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
    canvas.onpointermove = (e) => { if (this.dragging) { this.dragging.figure.turn += (e.clientX - this.dragging.x) * .01; this.dragging.x = e.clientX; } };
    canvas.onpointerup = canvas.onpointercancel = () => { this.dragging = undefined; };
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    canvas.onkeydown = (e) => { const by = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (by) { for (const f of this.figures) f.turn += by; e.preventDefault(); } };
    requestAnimationFrame(this.frame);
  }

  private under(x: number) {
    const boxes = this.layout(this.canvas.clientWidth, this.canvas.clientHeight), far = (b?: Box) => b ? Math.abs(b.x + b.w / 2 - x) : Infinity;
    return this.figures.reduce((a, f, i) => far(boxes[i]) < far(boxes[this.figures.indexOf(a)]) ? f : a);
  }
  private wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoom = Math.min(1.6, Math.max(.35, this.zoom * Math.exp(e.deltaY * .004))); } };

  private frame = (time: number) => {
    if (this.stopped) return;
    this.clock.update(time);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) {
      const ratio = this.renderer.getPixelRatio();
      if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) this.renderer.setSize(w, h, false);
      const by = Math.min(this.clock.getDelta(), .1), boxes = this.layout(w, h), drawn = this.figures.filter((f, i) => boxes[i] && f.root);
      const most = { height: Math.max(...drawn.map((f) => f.size.height)), width: Math.max(...drawn.map((f) => f.size.width)) };
      wipe(this.renderer);
      this.figures.forEach((f, i) => {
        const box = boxes[i];
        f.step(by);                                               // also when hidden, so that both stay in step
        if (!box || !f.root) return;
        const { height, width } = this.together ? most : f.size;
        f.aim(box, { w, h }, new THREE.Vector3(0, height * .5, 0), height * 1.14 * this.zoom, width * 1.05 * this.zoom);
        f.root.rotation.y = f.turn;
        this.renderer.clearDepth();
        this.renderer.render(f.scene, f.camera);
      });
    }
    requestAnimationFrame(this.frame);
  };

  close() {
    this.stopped = true;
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
