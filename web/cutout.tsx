import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Figure, makeRenderer, wipe } from "./viewer.ts";

/** A still picture of a model with nothing behind it, so that it can stand in a room of any color. */
export type Shot = { src: string; clip?: string; /** Moment of the clip, from 0 to 1. */ at?: number; edges?: boolean; colors?: Record<string, string>; shadow?: boolean; w: number; h: number };

let renderer: THREE.WebGLRenderer | undefined, last: { src: string; figure: Figure } | undefined, line: Promise<unknown> = Promise.resolve();
const done = new Map<string, Promise<string>>(), KEEP = 400;

/** One at a time, because they share a drawing surface. The same picture is made only once. */
export function cutout(shot: Shot): Promise<string> {
  const key = JSON.stringify(shot), known = done.get(key);
  if (known) return known;
  const made = line.then(() => draw(shot));
  line = made.catch(() => {});
  done.set(key, made);
  made.catch(() => done.delete(key));
  if (done.size > KEEP) { const [old, url] = done.entries().next().value!; done.delete(old); void url.then(URL.revokeObjectURL, () => {}); }
  return made;
}

async function draw({ src, clip = "idle", at = 0, edges = false, colors, shadow = true, w, h }: Shot) {
  renderer ??= makeRenderer();
  if (last?.src !== src) {
    last?.figure.close();
    last = undefined;
    const figure = new Figure();
    try { await figure.load(src); } catch (e) { figure.close(); throw e; }
    last = { src, figure };
  }
  const f = last.figure, root = f.root!;
  f.recolor(colors);
  f.showEdges(edges);
  f.shadow = shadow;
  root.rotation.y = f.turn;
  f.pose(clip, at);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
  renderer.setPixelRatio(2);
  renderer.setSize(w, h, false);
  wipe(renderer);
  const place = shadow ? { x: w * .05, y: h * .05, w: w * .9, h: h * .85 } : { x: w * .03, y: h * .03, w: w * .94, h: h * .94 };
  f.aim(place, { w, h }, middle, size.y * .98, size.x, size.z * .25);
  renderer.render(f.scene, f.camera);
  const blob = await new Promise<Blob | null>((ok) => renderer!.domElement.toBlob(ok, "image/webp", .92));
  if (!blob) throw new Error("The picture could not be made.");
  return URL.createObjectURL(blob);
}

/** Shows a cutout once it is on the screen, or the plain picture if this browser cannot draw it. */
export function Cutout({ alt = "", instead, ...shot }: Shot & { alt?: string; instead?: string }) {
  const [url, setUrl] = useState<{ src: string; plain?: boolean }>(), [near, setNear] = useState(false), at = useRef<HTMLSpanElement>(null), key = JSON.stringify(shot);
  useEffect(() => {
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); o.disconnect(); } }, { rootMargin: "400px" });
    o.observe(at.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let here = true;
    cutout(JSON.parse(key)).then((src) => { if (here) setUrl({ src }); }, () => { if (here) setUrl(instead ? { src: instead, plain: true } : undefined); });
    return () => { here = false; };
  }, [key, near]);
  return <span className="cutout" ref={at}>{url && <img src={url.src} alt={alt} className={url.plain ? "plain" : undefined} />}</span>;
}
