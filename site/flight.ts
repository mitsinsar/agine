/** The numbers behind triangles that fly between words and a figure. No page and no 3D here, so it can be tested. */
export type Point = [number, number];

/** Points inside drawn letters, in reading order: line by line, then from left to right. `ink` says how covered a pixel is, 0 to 255. */
export function inside(ink: Uint8ClampedArray, w: number, h: number, step: number, tall: number): Point[] {
  const found: Point[] = [];
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) if (ink[(Math.floor(y) * w + Math.floor(x)) * 4 + 3]! > 100) found.push([x, y]);
  const line = (p: Point) => Math.floor(p[1] / tall);
  return found.sort((a, b) => line(a) - line(b) || a[0] - b[0]);
}

/** Where each of `many` triangles starts. The first ones take the first letters, and neighbors stay close. */
export function assign(many: number, points: Point[], random = Math.random): Point[] {
  if (!points.length) return Array.from({ length: many }, () => [0, 0]);
  const near = points.length * .06;
  return Array.from({ length: many }, (_, i) => points[Math.min(points.length - 1, Math.max(0, Math.round((i + random()) / many * points.length + (random() - .5) * near)))]!);
}

/** The place of each value when they are sorted, from 0 to 1. */
export function ranks(values: number[]) {
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!), out = new Array<number>(values.length);
  order.forEach((i, n) => { out[i] = values.length > 1 ? n / (values.length - 1) : 0; });
  return out;
}

/** Which corners belong to one shape, by the corners that triangles share. Gives the number of its shape for each triangle, in the order they are drawn. */
export function shapes(corners: ArrayLike<number>): number[] {
  const parent: number[] = [], at = new Map<string, number>(), many = corners.length / 9;
  const root = (i: number): number => parent[i] === i ? i : parent[i] = root(parent[i]!);
  const id = (i: number) => { const k = [0, 1, 2].map((o) => Math.round(corners[i * 3 + o]! * 1e4)).join(); let n = at.get(k); if (n === undefined) { n = parent.length; at.set(k, n); parent.push(n); } return n; };
  const first = Array.from({ length: many }, (_, t) => { const [a, b, c] = [id(t * 3), id(t * 3 + 1), id(t * 3 + 2)] as const; parent[root(b)] = root(a); parent[root(c)] = root(a); return a; });
  const numbers = new Map<number, number>();
  return first.map((i) => { const r = root(i); if (!numbers.has(r)) numbers.set(r, numbers.size); return numbers.get(r)!; });
}

export const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const smooth = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x); };

/** How fast a foot moves backward while it stands, which is how fast the figure has to move forward. */
export function walkingSpeed(samples: { y: number; z: number }[], seconds: number) {
  const by = seconds / samples.length, low = Math.min(...samples.map((s) => s.y)), steps: number[] = [];
  samples.forEach((s, i) => { const next = samples[(i + 1) % samples.length]!; if (s.y < low + .012 && next.y < low + .012) steps.push((s.z - next.z) / by); });
  return steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 0;
}
