import list from "../web/demos/list.json" with { type: "json" };

/** The demo models beside the triangle slider, made by blender/demos.py. Used by the server and the page, so nothing from Node here. */
type Demo = { level: number; triangles: number };
const { roles, ...kinds } = list;
const DEMOS: Record<string, Demo[]> = kinds;
export const ROLES: Record<string, string> = roles;

export function nearestDemo(kind = "humanoid", triangles: number): Demo & { url: string } {
  const far = (d: Demo) => Math.abs(Math.log(d.level / triangles)), known = Object.hasOwn(DEMOS, kind) ? kind : "humanoid";
  const best = DEMOS[known]!.reduce((a, b) => far(b) < far(a) ? b : a);
  return { ...best, url: `/files/demos/${known}-${best.level}.glb` };
}

const FILES = new Set(Object.entries(DEMOS).flatMap(([k, all]) => all.map((d) => `${k}-${d.level}.glb`)));
/** Where a demo is, seen from the project folder. */
export const demoFile = (name: string) => FILES.has(name) ? `web/demos/${name}` : undefined;

/** The closest color of a preset for each part of the demo. */
export function matchColors(palette: Record<string, string>): Record<string, string> {
  const all = Object.values(palette).map((hex) => ({ hex, at: lab(hex) }));
  if (!all.length) return ROLES;
  return Object.fromEntries(Object.entries(ROLES).map(([role, hex]) => {
    const want = lab(hex), far = (c: { at: number[] }) => c.at.reduce((sum, v, i) => sum + (v - want[i]!) ** 2, 0);
    return [role, all.reduce((a, b) => far(b) < far(a) ? b : a).hex];
  }));
}

/** Oklab, where equal distances look about equally different. */
function lab(hex: string) {
  const [r, g, b] = [0, 2, 4].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }) as [number, number, number];
  const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
  return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s];
}
