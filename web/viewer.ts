import * as THREE from "three";
import { ROLES } from "../src/demos.ts";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type Slot = "weapon" | "shield";
/** What a slot shows: its own gear, nothing, or the item at an address. */
export type Held = string | "none" | undefined;
const VIEW = 20, GEAR = new Set(["weapon", "shield"]);

/** Shows one character. Drag turns it, pinch or ctrl-scroll zooms. */
export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(VIEW, 1, .05, 100);
  private floor: THREE.Mesh;
  private root?: THREE.Object3D;
  private mixer?: THREE.AnimationMixer;
  private clips: THREE.AnimationClip[] = [];
  private gear: THREE.Object3D[] = [];
  private canvas: HTMLCanvasElement;
  private clock = new THREE.Timer();
  private turn = .5; private zoom = 1; private size = { height: 1.8, width: 1.6 };
  private clip = "idle"; private gearShown = true; private stopped = false; private wanted = 0; private dragging?: number;
  private slots = new Map<Slot, { bone: THREE.Object3D; own: THREE.Object3D[]; place: THREE.Matrix4 }>(); private held = new Map<Slot, THREE.Object3D>(); private wish: Partial<Record<Slot, Held>> = {}; private shows: Partial<Record<Slot, Held>> = {};
  private edges = false; private lines: THREE.Mesh[] = []; private colors?: Record<string, string>; private paint?: THREE.Texture;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#9aa3ad", 2));
    const sun = new THREE.DirectionalLight("#ffffff", 2.4);
    sun.position.set(-3, 5, 5);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: .1 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -.004;
    this.scene.add(sun, this.floor);
    canvas.onpointerdown = (e) => { this.dragging = e.clientX; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => { if (this.dragging !== undefined) { this.turn += (e.clientX - this.dragging) * .01; this.dragging = e.clientX; } };
    canvas.onpointerup = canvas.onpointercancel = () => { this.dragging = undefined; };
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    canvas.onkeydown = (e) => { const by = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (by) { this.turn += by; e.preventDefault(); } };
    requestAnimationFrame(this.frame);
  }

  private wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoom = Math.min(1.6, Math.max(.35, this.zoom * Math.exp(e.deltaY * .004))); } };

  /** Returns the clips it found. A newer call wins over one that is still loading. */
  async load(url: string) {
    const ticket = ++this.wanted, gltf = await new GLTFLoader().loadAsync(url);
    if (ticket !== this.wanted || this.stopped) { drop(gltf.scene); return; }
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
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      sharp(mesh);
    });
    const box = new THREE.Box3().setFromObject(this.root), s = box.getSize(new THREE.Vector3()), across = Math.hypot(s.x, s.z);
    // characters swing their arms and weapons, so they get room; an item fills the view
    this.size = this.clips.length ? { height: Math.max(.6, box.max.y), width: Math.max(1.2, s.x, s.z) } : { height: Math.max(.05, box.max.y), width: Math.max(.05, across) };
    this.floor.scale.setScalar(this.clips.length ? Math.max(.6, this.size.width * .5) : this.size.width * .75);
    this.floor.position.y = -.004 * Math.min(1, this.size.height);
    this.scene.add(this.root);
    this.recolor(this.colors);
    this.showEdges(this.edges);
    this.showGear(this.gearShown);
    this.play(this.clip);
    void this.hold(this.wish).catch(() => {});             // the stage tells about it when the choice is made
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
      if (this.shows[slot] !== want || this.slots.get(slot)?.bone !== bone || this.stopped) { if (made) drop(made.scene); return; }
      const old = this.held.get(slot);
      if (old) { bone.remove(old); this.lines = this.lines.filter((l) => l.parent !== old); drop(old); this.held.delete(slot); }
      if (made) {
        const group = new THREE.Group();
        made.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { sharp(mesh); group.add(new THREE.Mesh(mesh.geometry, mesh.material)); } });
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

  /** Shows a demo in the colors of a preset: one color per role. */
  recolor(colors?: Record<string, string>) {
    this.colors = colors;
    if (!colors || !this.root) return;
    this.paint?.dispose();
    this.paint = paletteOf(Object.keys(ROLES).map((r) => colors[r] ?? ROLES[r]!));
    this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.map) { if (m.map !== this.paint) m.map.dispose(); m.map = this.paint!; m.needsUpdate = true; } });
  }

  /** Draws the edges of every triangle over the model. They follow the animation. */
  showEdges(on: boolean) {
    this.edges = on;
    if (!on || this.lines.length || !this.root) { this.showGear(this.gearShown); return; }
    const meshes: THREE.Mesh[] = [];
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const mesh of meshes) {
      const line = mesh.clone(false) as THREE.Mesh;                  // a skinned clone keeps following the same skeleton
      line.material = new THREE.MeshBasicMaterial({ color: "#0b0f14", wireframe: true, transparent: true, opacity: .45, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      line.userData = { of: mesh };
      line.renderOrder = 1;
      line.frustumCulled = false;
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

  private frame = (time: number) => {
    if (this.stopped) return;
    this.clock.update(time);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) {
      const ratio = this.renderer.getPixelRatio();
      if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      const tall = this.size.height * 1.45, wide = this.size.width * 1.15, middle = this.size.height * .54;
      const distance = Math.max(tall, wide / this.camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(VIEW / 2)) * this.zoom;
      this.camera.position.set(0, middle + distance * .16, distance);
      this.camera.lookAt(0, middle, 0);
      this.camera.updateProjectionMatrix();
      if (this.root) this.root.rotation.y = this.turn;
      this.mixer?.update(Math.min(this.clock.getDelta(), .1));
      this.renderer.render(this.scene, this.camera);
    }
    requestAnimationFrame(this.frame);
  };

  close() {
    this.stopped = true;
    this.canvas.removeEventListener("wheel", this.wheel);
    if (this.root) drop(this.root);
    this.paint?.dispose();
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

/** Palette colors must not mix with their neighbors, and moving parts must not disappear at the edge of the picture. */
function sharp(mesh: THREE.Mesh) {
  mesh.frustumCulled = false;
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
