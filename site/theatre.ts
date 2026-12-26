import * as THREE from "three";
import { makeRenderer, wipe, type Figure } from "../web/viewer.ts";

type Scene = { scene: THREE.Scene; camera: THREE.Camera } | Figure;
/** A scene, or what gets one ready just before it is drawn, so that one figure can be drawn several times. */
export type Drawn = Scene | (() => Scene);
export const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** One drawing surface for the whole page, because browsers only give out a few. Each stage gets its picture copied from it, and only while it is on the screen. */
let renderer: THREE.WebGLRenderer | undefined, looping = false, last = 0, size = { w: 0, h: 0 };
let paused = false;
const stages = new Set<Stage>(), ratio = () => Math.min(devicePixelRatio, 2);

/** Throws when this browser cannot draw in 3D. */
export function open() {
  renderer ??= makeRenderer(document.createElement("canvas"));
  renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); document.documentElement.classList.add("flat"); });
  renderer.domElement.addEventListener("webglcontextrestored", () => { document.documentElement.classList.remove("flat"); for (const s of stages) s.wake(); });
}

/** Stops or starts everything that moves on the page. */
export function pauseAll(on: boolean) { paused = on; for (const s of stages) { s.still = on; s.wake(); } }

const loop = (time: number) => {
  const by = Math.min(Math.max(time - last, 0) / 1000, .1), seen = [...stages].filter((s) => s.seen);
  last = time;
  looping = seen.map((s) => s.draw(by) || !s.still).includes(true);
  if (looping) requestAnimationFrame(loop);
};
function start() { if (!looping) { looping = true; last = performance.now(); requestAnimationFrame(loop); } }

/** A canvas in the page. `frame` moves everything on by some seconds and says what to draw, from back to front. */
export class Stage {
  seen = false; still = calm.matches || paused; w = 0; h = 0;
  private asked = true; private canvas: HTMLCanvasElement; private pen: CanvasRenderingContext2D; private frame: (seconds: number, stage: Stage) => Drawn[]; readonly at: HTMLElement;
  onSeen?: (seen: boolean) => void;

  constructor(at: HTMLElement, frame: (seconds: number, stage: Stage) => Drawn[]) {
    this.at = at; this.frame = frame;
    this.canvas = at.querySelector("canvas")!;
    this.pen = this.canvas.getContext("2d")!;
    stages.add(this);
    new ResizeObserver(() => this.wake()).observe(this.canvas);
    new IntersectionObserver((all) => { this.seen = all.at(-1)!.isIntersecting; this.onSeen?.(this.seen); if (this.seen) this.wake(); }).observe(this.canvas);
  }
  /** Draws once more, also when nothing moves. */
  wake() { this.asked = true; if (this.seen) start(); }

  /** The place of something on this stage, in its own pixels. */
  box(of: Element) { const a = this.canvas.getBoundingClientRect(), b = of.getBoundingClientRect(); return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height }; }

  draw(by: number) {
    if (this.still && !this.asked) return false;
    this.asked = false;
    const w = this.w = this.canvas.clientWidth, h = this.h = this.canvas.clientHeight, r = ratio(), all = this.frame(by, this), R = renderer!;
    if (!w || !h) return this.asked;
    if (size.w < w || size.h < h || R.getPixelRatio() !== r) { size = { w: Math.max(size.w, w), h: Math.max(size.h, h) }; R.setPixelRatio(r); R.setSize(size.w, size.h, false); }
    const wide = Math.round(w * r), high = Math.round(h * r);
    if (this.canvas.width !== wide || this.canvas.height !== high) { this.canvas.width = wide; this.canvas.height = high; }
    R.setViewport(0, 0, w, h); R.setScissor(0, 0, w, h); R.setScissorTest(true);
    wipe(R);
    for (const d of all) { const { scene, camera } = typeof d === "function" ? d() : d; R.clearDepth(); R.render(scene, camera); }
    this.pen.clearRect(0, 0, wide, high);
    if (all.length) { this.pen.drawImage(R.domElement, 0, R.domElement.height - high, wide, high, 0, 0, wide, high); this.at.classList.add("live"); }
    return this.asked;
  }
}

/** Dragging sideways or the arrow keys turn what stands on a stage. */
export function turnable(stage: Stage, turn: (by: number) => void) {
  const c = stage.at.querySelector("canvas")!;
  let x: number | undefined;
  const go = (by: number) => { turn(by); stage.wake(); };
  c.addEventListener("pointerdown", (e) => { x = e.clientX; c.setPointerCapture(e.pointerId); });
  c.addEventListener("pointermove", (e) => { if (x !== undefined) { go((e.clientX - x) * .01); x = e.clientX; } });
  for (const end of ["pointerup", "pointercancel"]) c.addEventListener(end, () => { x = undefined; });
  c.addEventListener("keydown", (e) => { const by = { ArrowLeft: -.2, ArrowRight: .2 }[e.key]; if (by) { go(by); e.preventDefault(); } });
}
