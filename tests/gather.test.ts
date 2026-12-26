import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import { Gather, makeGather, modeOf } from "../web/gather.ts";

afterEach(() => vi.unstubAllGlobals());
const motion = (less: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: less }));
/** A box of 12 triangles, 2 high, standing on the floor. */
const box = () => { const p = new THREE.BoxGeometry(1, 2, 1).translate(0, 1, 0).toNonIndexed().getAttribute("position"); return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i)); };
const make = () => new Gather(box(), { height: 2, width: 1.2, share: 1 }), points = (g: Gather) => [...g.mesh.geometry.getAttribute("position").array];
const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
const run = (g: Gather, seconds: number) => { for (let i = 0; i < seconds * 30; i++) g.step(1 / 30); };

test("the triangles behave as the phase says, and lie down when nothing goes on", () => {
  expect((["reading", "thinking", "writing", "building"] as const).map((p) => modeOf(p, true))).toEqual(["scatter", "gather", "assemble", "snap"]);
  expect(modeOf(undefined, true)).toBe("scatter");
  expect(modeOf("writing", false)).toBe("rest");
});

test("loose triangles fold into exactly the figure, and none is left when the model has taken its place", () => {
  motion(false);
  const g = make(), figure = box().flatMap((v) => v.toArray());
  run(g, 2);
  expect(far(points(g), figure)).toBeGreaterThan(.3);
  g.set("whole"); run(g, 6);
  expect(far(points(g), figure)).toBeLessThan(.01);
  g.gone = 3; run(g, 2);
  const p = points(g);
  expect(Math.max(...[0, 1, 2].map((n) => Math.abs(p[n]! - p[n + 3]!)))).toBeLessThan(.001);
});

test("a figure that is being shaped is never complete, however long it takes", () => {
  motion(false);
  const g = make(), figure = box().flatMap((v) => v.toArray());
  g.set("assemble"); run(g, 20);
  for (let i = 0; i < 20; i++) { run(g, 2); expect(far(points(g), figure)).toBeGreaterThan(.05); }
});

test("with less motion every phase is a still picture of its own", () => {
  motion(true);
  const g = make();
  g.step(1 / 60);
  const scattered = points(g);
  run(g, 3);
  expect(points(g)).toEqual(scattered);
  g.set("whole"); g.step(1 / 60);
  expect(far(points(g), box().flatMap((v) => v.toArray()))).toBeLessThan(.001);
});

test("a kind without a demo gets a shape of its own, not a person", async () => {
  motion(false);
  expect((await makeGather("lighthouse")).size).toMatchObject({ height: 1, width: 1 });
});
