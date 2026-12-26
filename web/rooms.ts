/** Every model stands in a small room of one flat color. Nothing from the page here, so it can be tested. */
export const ROOMS = ["#2f7f86", "#6e9cc6", "#d9803f", "#ddaf45", "#4f7a66", "#8fb59c", "#b14f3e", "#e39b8e", "#3e5c8a", "#76b3a8", "#6c5c90"];
export const MAKING = "#4a515e", DEMO_ROOM = "#d9a93f", STYLE_ROOM = "#6e9cc6", PRESET_ROOM = "#8fb59c", FIRST_ROOM = "#76b3a8";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const mix = (hex: string, by: number) => `#${channels(hex).map((v) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by)).toString(16).padStart(2, "0")).join("")}`;
/** Left wall, right wall, left floor, right floor. */
export const tones = (hex: string) => [hex, mix(hex, .09), mix(hex, -.24), mix(hex, -.13)] as const;

const light = (hex: string) => { const [r, g, b] = channels(hex).map((v) => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }) as [number, number, number]; return .2126 * r + .7152 * g + .0722 * b; };
export function contrast(a: string, b: string) { const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number]; return (high + .05) / (low + .05); }
export const ink = (hex: string) => contrast(hex, "#ffffff") >= 4.5 ? "#ffffff" : "#17191e";

const start = (id: string) => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % ROOMS.length; };
/** Oldest first, each takes the next free color after its own. So newer models never change older ones. */
export function roomColors(models: { id: string; created: string }[]) {
  const found = new Map<string, string>(), used = new Set<number>();
  for (const m of [...models].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))) {
    if (used.size === ROOMS.length) used.clear();
    let i = start(m.id);
    while (used.has(i)) i = (i + 1) % ROOMS.length;
    used.add(i);
    found.set(m.id, ROOMS[i]!);
  }
  return found;
}
/** A preset keeps one color for as long as it has its address. The built-in one is blue. */
export const presetRoom = (slug: string) => slug === "xyz" ? STYLE_ROOM : ROOMS[start(slug)]!;
