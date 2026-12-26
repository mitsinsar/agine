import { describe, expect, it } from "vitest";
import { Blend } from "../site/blend.ts";

const sum = (b: Blend<string>) => [...b.shares.values()].reduce((a, x) => a + x, 0);

describe("changing from one move to another", () => {
  it("starts at once without a fade", () => {
    const b = new Blend<string>();
    b.start("walk", 0);
    expect([...b.shares]).toEqual([["walk", 1]]);
  });
  it("goes over evenly and drops the old move at the end", () => {
    const b = new Blend<string>();
    b.start("walk", 0); b.start("run", .2);
    expect(b.shares.get("walk")).toBe(1);
    b.step(.1);
    expect(b.shares.get("walk")).toBeCloseTo(.5); expect(b.shares.get("run")).toBeCloseTo(.5);
    b.step(.2);
    expect([...b.shares]).toEqual([["run", 1]]);
  });
  it("never jumps, also when moves are chosen faster than they fade", () => {
    const b = new Blend<string>(), by = 1 / 60;
    b.start("walk", 0);
    let was = new Map(b.shares);
    for (let i = 0; i < 120; i++) {
      if (i % 5 === 0 && i < 60) b.start(["run", "attack", "walk", "idle"][(i / 5) % 4]!, .2);
      b.step(by);
      expect(sum(b)).toBeCloseTo(1);
      for (const m of new Set([...was.keys(), ...b.shares.keys()])) expect(Math.abs((b.shares.get(m) ?? 0) - (was.get(m) ?? 0))).toBeLessThanOrEqual(by / .2 + 1e-9);
      was = new Map(b.shares);
    }
    expect([...b.shares]).toEqual([["idle", 1]]);
  });
  it("fades to nothing when there is no such move", () => {
    const b = new Blend<string>();
    b.start("walk", 0); b.start(undefined, .2); b.step(.1);
    expect(b.shares.get("walk")).toBeCloseTo(.5);
    b.step(.1);
    expect(b.shares.size).toBe(0);
  });
});
