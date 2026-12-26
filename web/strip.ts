/** The track of the triangle slider: triangles that get finer to the right. */
export function strip(width: number, height: number) {
  const all: { x: number; width: number; d: string }[] = [], gap = 4;
  for (let x = 0, up = true; x < width - 9; up = !up) {
    const w = Math.min(60 * .2 ** (x / width), width - x), n = (v: number) => Number(v.toFixed(1)), a = up ? height : 0;
    all.push({ x, width: w, d: `M${n(x)} ${a}L${n(x + w)} ${a}L${n(x + w / 2)} ${height - a}Z` });
    x += w / 2 + gap;
  }
  return all;
}

/** A whole number as people type it: 3500, 3,500, 3.500 or 3 500. */
export function parseCount(text: string) {
  const t = text.trim();
  return /^\d+$/.test(t) || /^\d{1,3}([,. ]\d{3})+$/.test(t) ? Number(t.replace(/\D/g, "")) : undefined;
}
