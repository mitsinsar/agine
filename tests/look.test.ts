import { expect, test } from "vitest";
import { contrast, DEMO_ROOM, FIRST_ROOM, ink, MAKING, PRESET_ROOM, ROOMS, roomColors, tones } from "../web/rooms.ts";
import { parseCount, strip } from "../web/strip.ts";

const made = (...ids: string[]) => ids.map((id, i) => ({ id, created: `2026-01-${String(i + 1).padStart(2, "0")}` }));

test("no two models share a room color until all colors are used", () => {
  const many = made(...Array.from({ length: ROOMS.length }, (_, i) => `model-${i}`));
  expect(new Set(roomColors(many).values()).size).toBe(ROOMS.length);
  expect(roomColors([...many, ...made("one-more")]).get("one-more")).toBeDefined();
});
test("a model keeps its color when newer ones arrive or the order changes", () => {
  const old = made("a", "b", "c"), first = roomColors(old);
  const later = roomColors([{ id: "d", created: "2026-02-01" }, ...old.toReversed()]);
  for (const m of old) expect(later.get(m.id)).toBe(first.get(m.id));
});
test("text can be read on every room", () => {
  // names stand on the left wall, the switches on the right side of the floor
  for (const c of [...ROOMS, MAKING, DEMO_ROOM, PRESET_ROOM, FIRST_ROOM]) for (const t of [tones(c)[0], tones(c)[3]]) expect(contrast(t, ink(c)), `${c} ${t}`).toBeGreaterThanOrEqual(4.5);
  expect(tones("#808080")).toEqual(["#808080", "#8b8b8b", "#616161", "#6f6f6f"]);
});

test("the strip fills its width with triangles that get finer", () => {
  const all = strip(760, 38), widths = all.map((t) => t.width);
  expect(all[0]!.x).toBe(0);
  expect(Math.max(...all.map((t) => t.x + t.width))).toBeLessThanOrEqual(760);
  expect(Math.max(...all.map((t) => t.x + t.width))).toBeGreaterThan(745);
  expect(widths[0]!).toBeGreaterThan(widths.at(-2)! * 3);
  expect(all[0]!.d).toBe("M0 38L60 38L30 0Z");
});
test("numbers are read the way people type them", () => {
  for (const s of ["3500", "3,500", "3.500", "3 500", " 3500 "]) expect(parseCount(s)).toBe(3500);
  expect(parseCount("12,000")).toBe(12_000);
  for (const s of ["", " ", "abc", "3500.5", "3,50", "-5", "1e3"]) expect(parseCount(s)).toBeUndefined();
});
