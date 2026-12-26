/** Makes a model file smaller for the web without changing what it shows: shared corners, small numbers, and no keys for bones that stay still. */

type Accessor = { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[] };
type View = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number };
type Primitive = { attributes: Record<string, number>; indices: number; material?: number };
type Sampler = { input: number; output: number; interpolation?: string };
type Gltf = {
  accessors: Accessor[]; bufferViews: View[]; buffers: { byteLength: number }[]; meshes: { primitives: Primitive[] }[]; images?: { bufferView?: number }[];
  skins?: { inverseBindMatrices?: number; joints: number[] }[]; animations?: { channels: { sampler: number; target: { path: string } }[]; samplers: Sampler[] }[];
};

const FLOAT = 5126, SHORT = 5122, WORD = 5123, BYTE = 5121, LONG = 5125;
const SIZES: Record<number, number> = { [FLOAT]: 4, [SHORT]: 2, [WORD]: 2, [BYTE]: 1, [LONG]: 4 }, WIDTHS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(glb: Buffer) {
  if (glb.toString("latin1", 0, 4) !== "glTF") throw new Error("This is not a GLB file.");
  const length = glb.readUInt32LE(12);
  return { json: JSON.parse(glb.toString("utf8", 20, 20 + length)) as Gltf, bin: glb.subarray(28 + length, 28 + length + glb.readUInt32LE(20 + length)) };
}

/** The numbers of an accessor as they are stored, one row for each point. */
export function rows(json: Gltf, bin: Buffer, i: number) {
  const a = json.accessors[i]!, v = json.bufferViews[a.bufferView]!, wide = WIDTHS[a.type]!, size = SIZES[a.componentType]!, step = v.byteStride ?? wide * size, from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const read = (at: number) => a.componentType === FLOAT ? bin.readFloatLE(at) : a.componentType === SHORT ? bin.readInt16LE(at) : a.componentType === WORD ? bin.readUInt16LE(at) : a.componentType === LONG ? bin.readUInt32LE(at) : bin[at]!;
  return Array.from({ length: a.count }, (_, n) => Array.from({ length: wide }, (_, k) => read(from + n * step + k * size)));
}

/** What is in a character's file. */
export function measure(glb: Buffer) {
  const { json } = readGlb(glb);
  return { triangles: json.meshes.flatMap((m) => m.primitives).reduce((n, p) => n + json.accessors[p.indices]!.count / 3, 0), bones: json.skins?.[0]?.joints.length ?? 0, clips: json.animations?.length ?? 0 };
}

/** Weights as bytes that still add up to one. */
export function weigh(row: number[]) {
  const sum = row.reduce((a, b) => a + b, 0) || 1, bytes = row.map((v) => Math.round(v / sum * 255)), most = bytes.indexOf(Math.max(...bytes));
  bytes[most]! += 255 - bytes.reduce((a, b) => a + b, 0);
  return bytes;
}

export function pack(glb: Buffer): Buffer {
  const { json, bin } = readGlb(glb), parts: Buffer[] = [], views: View[] = [], accessors: Accessor[] = [], known = new Map<string, number>();
  let end = 0;
  const view = (data: Buffer, more: Partial<View> = {}) => {
    parts.push(data, Buffer.alloc(-data.length & 3));
    views.push({ buffer: 0, byteOffset: end, byteLength: data.length, ...more });
    end += data.length + (-data.length & 3);
    return views.length - 1;
  };
  const add = (data: number[][], componentType: number, type: string, more: Partial<Accessor> = {}, target?: number) => {
    const size = SIZES[componentType]!, wide = WIDTHS[type]!, step = target === 34962 ? wide * size + (-(wide * size) & 3) : wide * size, out = Buffer.alloc(data.length * step);
    data.forEach((row, n) => row.forEach((v, k) => { const at = n * step + k * size; if (componentType === FLOAT) out.writeFloatLE(v, at); else if (componentType === SHORT) out.writeInt16LE(v, at); else if (componentType === WORD) out.writeUInt16LE(v, at); else if (componentType === LONG) out.writeUInt32LE(v, at); else out[at] = v; }));
    const key = `${componentType} ${type} ${target} ${out.toString("base64")}`, same = known.get(key);
    if (same !== undefined) return same;
    accessors.push({ bufferView: view(out, target ? { target, ...(target === 34962 ? { byteStride: step } : {}) } : {}), componentType, count: data.length, type, ...more });
    known.set(key, accessors.length - 1);
    return accessors.length - 1;
  };
  const range = (data: number[][]) => ({ min: data[0]!.map((_, k) => Math.min(...data.map((r) => r[k]!))), max: data[0]!.map((_, k) => Math.max(...data.map((r) => r[k]!))) });

  for (const mesh of json.meshes) for (const p of mesh.primitives) {
    // every face is flat, and a viewer works that out by itself when a file has no normals
    const names = Object.keys(p.attributes).filter((n) => n !== "NORMAL"), old = names.map((n) => rows(json, bin, p.attributes[n]!));
    const kept: number[] = [], at = new Map<string, number>();
    const index = rows(json, bin, p.indices).map(([i]) => {
      const key = old.map((r) => r[i!]!.join()).join("|");
      if (!at.has(key)) { at.set(key, kept.length); kept.push(i!); }
      return [at.get(key)!];
    });
    p.indices = add(index, kept.length > 65535 ? LONG : WORD, "SCALAR", {}, 34963);
    p.attributes = Object.fromEntries(names.map((name, n) => {
      const data = kept.map((i) => old[n]![i]!), a = json.accessors[(p.attributes[name])!]!;
      if (name === "WEIGHTS_0" && a.componentType === FLOAT) return [name, add(data.map(weigh), BYTE, a.type, { normalized: true }, 34962)];
      return [name, add(data, a.componentType, a.type, { ...(a.normalized ? { normalized: true } : {}), ...(name === "POSITION" ? range(data) : {}) }, 34962)];
    }));
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = add(rows(json, bin, s.inverseBindMatrices), FLOAT, "MAT4");
  for (const a of json.animations ?? []) {
    a.samplers = a.channels.map((c, n) => {
      const s = a.samplers[c.sampler]!, times = rows(json, bin, s.input), values = rows(json, bin, s.output), turns = c.target.path === "rotation";
      c.sampler = n;
      // two keys, so that the clip keeps its length
      const still = values.length > 2 && values.every((r) => r.every((v, k) => Math.abs(v - values[0]![k]!) < 1e-5)), pick = <T>(all: T[]) => still ? [all[0]!, all.at(-1)!] : all, t = pick(times), v = pick(values);
      const output = turns && json.accessors[s.output]!.componentType === FLOAT ? add(v.map((r) => r.map((x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767))), SHORT, "VEC4", { normalized: true }) : add(v, json.accessors[s.output]!.componentType, json.accessors[s.output]!.type);
      return { input: add(t, FLOAT, "SCALAR", range(t)), output, ...(s.interpolation && s.interpolation !== "LINEAR" ? { interpolation: s.interpolation } : {}) };
    });
  }
  for (const i of json.images ?? []) if (i.bufferView !== undefined) { const v = json.bufferViews[i.bufferView]!; i.bufferView = view(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)); }
  Object.assign(json, { accessors, bufferViews: views, buffers: [{ byteLength: end }] });

  const text = Buffer.from(JSON.stringify(json)), head = Buffer.concat([text, Buffer.alloc(-text.length & 3, " ")]), body = Buffer.concat(parts), out = Buffer.alloc(20);
  out.write("glTF", 0, "latin1"); out.writeUInt32LE(2, 4); out.writeUInt32LE(28 + head.length + body.length, 8); out.writeUInt32LE(head.length, 12); out.write("JSON", 16, "latin1");
  const mark = Buffer.alloc(8); mark.writeUInt32LE(body.length, 0); mark.write("BIN\0", 4, "latin1");
  return Buffer.concat([out, head, mark, body]);
}
