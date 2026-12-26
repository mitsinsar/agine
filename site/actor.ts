import * as THREE from "three";
import { Figure, type Box, type Paint } from "../web/viewer.ts";
import { Blend } from "./blend.ts";
import { assign, clamp, ranks, smooth, walkingSpeed, type Point } from "./flight.ts";

/** How much of a flight the triangles take turns in. The rest of the time each one is in the air. */
const TURNS = .62;

/** One model from the app's own viewer, whose triangles can also come out of something on the page and go back into it. */
export class Actor {
  readonly figure = new Figure();
  /** 1 is a whole figure, 0 is all its triangles lying where they came from. */
  whole = 1;
  offset = 0;
  private mixer?: THREE.AnimationMixer; private now?: THREE.AnimationAction; private blend = new Blend<THREE.AnimationAction>(); private meshes: THREE.Mesh[] = []; private patched = new WeakSet<THREE.Material>();
  private rank: number[] = [];
  private uniforms = { uWhole: { value: 1 }, uStage: { value: new THREE.Vector2(1, 1) }, uDepth: { value: 10 }, uGrain: { value: 1.6 }, uReach: { value: .4 }, uInk: { value: new THREE.Color("#17191e") } };
  private sun: THREE.DirectionalLight; private disc: THREE.MeshBasicMaterial;

  constructor(shadows = true) {
    this.sun = this.figure.scene.children.find((c) => (c as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight;
    this.disc = (this.figure.scene.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh).material as THREE.MeshBasicMaterial;
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(1024, 1024);
  }

  async load(url: string) {
    const f = this.figure;
    await f.load(url);
    if (!f.root) return this;
    f.play("");
    this.mixer = new THREE.AnimationMixer(f.root);
    this.now = undefined; this.blend.clear();
    this.meshes = [];
    f.root.updateMatrixWorld(true);
    f.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.meshes.push(o as THREE.Mesh); });
    const heights: number[] = [], p = new THREE.Vector3();
    for (const mesh of this.meshes) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, at = g.getAttribute("position"), many = at.count / 3, go = new Float32Array(at.count * 4);
      mesh.geometry = g;
      for (let t = 0; t < many; t++) {
        let y = 0;
        for (let k = 0; k < 3; k++) y += p.fromBufferAttribute(at, t * 3 + k).applyMatrix4(mesh.matrixWorld).y / 3;
        heights.push(y);
        const own = [0, Math.random(), Math.random() * 2 - 1, Math.random() * 2 - 1];
        for (let k = 0; k < 3; k++) go.set(own, (t * 3 + k) * 4);
      }
      g.setAttribute("aGo", new THREE.BufferAttribute(go, 4));
      g.setAttribute("aFrom", new THREE.BufferAttribute(new Float32Array(at.count * 2), 2));
      this.patch(mesh.material as THREE.Material);
    }
    this.rank = ranks(heights);
    this.each((mesh, start, many) => {
      const go = mesh.geometry.getAttribute("aGo");
      for (let t = 0; t < many; t++) { const late = clamp(this.rank[start + t]! * .9 + Math.random() * .1); for (let k = 0; k < 3; k++) go.setX(t * 3 + k, late); }
    });
    return this;
  }
  get ready() { return !!this.figure.root; }
  get clips() { return this.figure["clips"]; }

  private each(go: (mesh: THREE.Mesh, start: number, many: number) => void) { let start = 0; for (const m of this.meshes) { const many = m.geometry.getAttribute("position").count / 3; go(m, start, many); start += many; } }

  /** Says where on the stage the triangles come from, in pixels. Feet take the first points. */
  from(points: Point[], ink = "#17191e", grain = 1.6) {
    const starts = assign(this.rank.length, points);
    this.uniforms.uInk.value.set(ink); this.uniforms.uGrain.value = grain;
    this.each((mesh, start, many) => {
      const from = mesh.geometry.getAttribute("aFrom");
      for (let t = 0; t < many; t++) { const [x, y] = starts[Math.round(this.rank[start + t]! * (starts.length - 1))]!; for (let k = 0; k < 3; k++) from.setXY(t * 3 + k, x, y); }
      from.needsUpdate = true;
    });
  }

  play(name: string, fade = .25, speed = 1) {
    const clip = this.clips.find((c) => c.name === name), was = this.now;
    if (!this.mixer || !clip) { this.now = undefined; this.blend.start(undefined, fade); this.weigh(was ? [was] : []); return 0; }
    const next = this.mixer.clipAction(clip);
    next.timeScale = speed;
    if (next === was) return clip.duration / speed;
    const before = [...this.blend.shares.keys()];
    if (!before.includes(next)) next.reset().play();             // one that is still fading out goes on from where it is
    this.now = next;
    this.blend.start(next, was ? fade : 0);
    this.weigh(before);
    return clip.duration / speed;
  }
  private weigh(before: Iterable<THREE.AnimationAction>) {
    for (const a of before) if (!this.blend.shares.has(a)) a.stop();
    for (const [a, share] of this.blend.shares) a.setEffectiveWeight(share);
  }
  /** Stops at one moment of a clip, as a share of its length. */
  pose(name: string, share = 0) { this.mixer?.stopAllAction(); this.blend.clear(); this.now = undefined; const long = this.play(name, 0); this.mixer?.setTime(long * share); }
  step(seconds: number) { const before = [...this.blend.shares.keys()]; this.blend.step(seconds); this.weigh(before); this.mixer?.update(seconds); }

  edges(on: boolean) { this.figure.showEdges(on); this.figure.root?.traverse((o) => { if (o.userData.of) this.patch((o as THREE.Mesh).material as THREE.Material); }); }
  paint(paint: Paint) { this.figure.repaint(paint); }
  fade(share: number) { for (const m of this.meshes) { const x = m.material as THREE.Material; if (x.transparent !== share < 1) { x.transparent = share < 1; x.needsUpdate = true; } x.opacity = share; } }

  /** Meters for each second of the walk, measured on the foot that stands. */
  speed(clip = "walk") {
    const foot = this.figure.root?.getObjectByName("footL") ?? this.figure.root?.getObjectByName("foot.L"), long = this.clips.find((c) => c.name === clip)?.duration ?? 1, many = 64;
    if (!foot) return .6;
    const p = new THREE.Vector3(), samples = Array.from({ length: many }, (_, i) => { this.pose(clip, i / many); foot.updateWorldMatrix(true, false); p.setFromMatrixPosition(foot.matrixWorld); return { y: p.y, z: p.z }; });
    return walkingSpeed(samples, long) || .6;
  }

  /** Gets ready to be drawn into this box of a stage. */
  aim(box: Box, stage: { w: number; h: number }, { tall = this.figure.size.height * 1.14, wide = this.figure.size.width * 1.05, middle = this.figure.size.height / 2, turn = this.figure.turn } = {}) {
    const f = this.figure, u = this.uniforms, share = smooth((this.whole - .8) / .2);
    f.aim(box, stage, new THREE.Vector3(0, middle, 0), tall, wide);
    f.root!.rotation.y = turn;
    u.uWhole.value = this.whole;
    u.uStage.value.set(stage.w, stage.h);
    u.uDepth.value = f.camera.position.distanceTo(new THREE.Vector3(0, middle, 0));
    u.uReach.value = tall * .22;
    this.sun.shadow.intensity = share;
    this.disc.opacity = .22 * share;
    return f;
  }

  private patch(material: THREE.Material) {
    if (this.patched.has(material)) return;
    this.patched.add(material);
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace("void main() {", `attribute vec4 aGo; attribute vec2 aFrom; uniform float uWhole, uDepth, uGrain, uReach; uniform vec2 uStage; varying float vThere;\nvoid main() {`)
        .replace("#include <project_vertex>", `#include <project_vertex>
          vThere = 1.;
          if (uWhole < 1.) {
            float there = clamp((uWhole - aGo.x * ${TURNS}) / ${(1 - TURNS).toFixed(2)}, 0., 1.); there = there * there * (3. - 2. * there);
            vec2 at = vec2(aFrom.x / uStage.x * 2. - 1., 1. - aFrom.y / uStage.y * 2.), lens = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
            float turn = 6.2832 * (aGo.y + float(gl_VertexID % 3) / 3.) + there * 9. * aGo.z;
            vec3 start = vec3((at + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) * uDepth / lens, -uDepth);
            start.xy += vec2(cos(turn), sin(turn)) * uGrain * 2. * uDepth / (lens.y * uStage.y);
            float air = sin(3.14159 * there);
            mvPosition.xyz = mix(start, mvPosition.xyz, there) + vec3(aGo.z * .5, 1. + aGo.w * .6, .6 + aGo.w * .5) * uReach * air;
            vThere = smoothstep(.02, .45, there);
          }
          gl_Position = projectionMatrix * mvPosition;`);
      s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform vec3 uInk; varying float vThere;\nvoid main() {").replace("#include <opaque_fragment>", "outgoingLight = mix(uInk, outgoingLight, vThere);\n#include <opaque_fragment>");
    };
    material.customProgramCacheKey = () => "flight";
    material.needsUpdate = true;
  }

  close() { this.mixer?.stopAllAction(); this.figure.close(); }
}
