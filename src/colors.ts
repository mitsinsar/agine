/** The colors of a finished model: which it uses, and which the owner changed. */

export const PARTS = ["body", "weapon", "shield", "item"] as const;
export type Part = (typeof PARTS)[number];
/** Only what differs from the preset: part -> palette name -> six hex digits. */
export type Colors = Partial<Record<Part, Record<string, string>>>;
export type Used = { part: Part; /** Palette names, the largest area first. */ colors: string[] };

/** Checks what the page sent, and leaves out what is not a change. */
export function readColors(value: unknown, palette: Record<string, string>): Colors {
  const object = (v: unknown) => { if (typeof v !== "object" || !v || Array.isArray(v)) throw new Error("The colors are not valid."); return Object.entries(v); };
  const found: Colors = {};
  for (const [part, own] of object(value)) {
    if (!PARTS.includes(part as Part)) throw new Error("The colors are not valid.");
    const kept = object(own).flatMap(([name, hex]) => {
      if (!Object.hasOwn(palette, name)) throw new Error(`The color "${name}" is not in this preset.`);
      if (typeof hex !== "string" || !/^[0-9A-Fa-f]{6}$/.test(hex)) throw new Error(`The color for ${name.replaceAll("_", " ")} is not valid.`);
      return hex.toUpperCase() === palette[name]!.toUpperCase() ? [] : [[name, hex.toUpperCase()] as const];
    });
    if (kept.length) found[part as Part] = Object.fromEntries(kept);
  }
  return found;
}

const list = (c: Colors = {}) => PARTS.flatMap((p) => Object.entries(c[p] ?? {}).map(([n, hex]) => `${p} ${n} ${hex}`)).sort();
export const sameColors = (a?: Colors, b?: Colors) => list(a).join() === list(b).join();

/** What changed between two versions, for the owner to read. */
export function describeColors(from: Colors | undefined, to: Colors) {
  if (!list(to).length) return "Original colors";
  const was = new Set(list(from)), is = new Set(list(to)), names = new Set([...was, ...is].filter((x) => was.has(x) !== is.has(x)).map((x) => x.split(" ")[1]!.replaceAll("_", " ")));
  return `New colors: ${[...names].join(", ")}`;
}

type Gltf = {
  nodes: { name?: string; mesh?: number; children?: number[] }[]; meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[]; bufferViews: { byteOffset?: number; byteStride?: number }[];
};
/** Reads from the model file which colors each object shows. A face points at a column of the palette image; see blender/recolor.py. */
export function usedColors(glb: Buffer, palette: Record<string, string>): Used[] {
  if (glb.toString("latin1", 0, 4) !== "glTF") throw new Error("The model file is damaged.");
  const length = glb.readUInt32LE(12), g: Gltf = JSON.parse(glb.toString("utf8", 20, 20 + length)), bin = glb.subarray(28 + length), names = Object.keys(palette);
  const wide = paletteWidth(glb, g), at = (i: number) => { const a = g.accessors[i]!, v = g.bufferViews[a.bufferView]!; return { ...a, from: (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: v.byteStride }; };
  return PARTS.flatMap((part) => {
    const node = g.nodes.find((n) => n.name === part && n.mesh !== undefined);
    if (!node) return [];
    // the doors and wheels of something in the world hang on it and have its colors
    const all = [node, ...(part === "item" ? node.children ?? [] : []).map((i) => g.nodes[i]!).filter((n) => n.mesh !== undefined)];
    const area = new Map<string, number>();
    for (const p of all.flatMap((n) => g.meshes[n.mesh!]!.primitives)) {
      const index = at(p.indices), uv = at(p.attributes.TEXCOORD_0!), pos = at(p.attributes.POSITION!), size = index.componentType === 5125 ? 4 : 2;
      const vertex = (i: number) => size === 4 ? bin.readUInt32LE(index.from + i * 4) : bin.readUInt16LE(index.from + i * 2);
      const point = (i: number) => [0, 4, 8].map((o) => bin.readFloatLE(pos.from + i * (pos.stride ?? 12) + o)) as [number, number, number];
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [point(vertex(i)), point(vertex(i + 1)), point(vertex(i + 2))] as const, u = b.map((v, k) => v - a[k]!), w = c.map((v, k) => v - a[k]!);
        const name = names[Math.floor(bin.readFloatLE(uv.from + vertex(i) * (uv.stride ?? 8)) * wide) % names.length]!;
        area.set(name, (area.get(name) ?? 0) + Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!));
      }
    }
    return [{ part, colors: [...area].sort((a, b) => b[1] - a[1]).map(([n]) => n) }];
  });
}

function paletteWidth(glb: Buffer, g: Gltf & { images?: { bufferView: number }[] }) {
  const view = g.bufferViews[g.images?.[0]?.bufferView ?? -1], start = 28 + glb.readUInt32LE(12) + (view?.byteOffset ?? 0);
  if (!view || glb.toString("latin1", start + 1, start + 4) !== "PNG") throw new Error("The model file has no palette.");
  return glb.readUInt32BE(start + 16);
}
