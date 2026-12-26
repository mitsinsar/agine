import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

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
    this.mixer = new THREE.AnimationMixer(this.root);
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone && GEAR.has(o.name)) this.gear.push(...o.children);
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (map) { map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
    });
    const box = new THREE.Box3().setFromObject(this.root), s = box.getSize(new THREE.Vector3());
    this.size = { height: Math.max(.6, box.max.y), width: Math.max(1.2, s.x, s.z) };
    this.floor.scale.setScalar(Math.max(.6, this.size.width * .5));
    this.scene.add(this.root);
    this.showGear(this.gearShown);
    this.play(this.clip);
    return this.clips.map((c) => c.name);
  }

  play(name: string) {
    this.clip = name;
    this.mixer?.stopAllAction();
    const found = this.clips.find((c) => c.name === name);
    if (found) this.mixer?.clipAction(found).play();
  }

  get hasGear() { return this.gear.length > 0; }
  showGear(shown: boolean) { this.gearShown = shown; for (const g of this.gear) g.visible = shown; }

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
    this.renderer.dispose();
  }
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
