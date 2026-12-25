import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { writeGallery } from "../src/gallery.ts";

let home: string;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), "agine-"))); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

function job(id: string, description: string, bestRound: number | undefined) {
  const dir = join(home, "jobs", id);
  mkdirSync(join(dir, "rounds/2"), { recursive: true });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ id, description, status: "done", bestRound, rounds: [{}, {}], costUsd: 1.5, seconds: 300 }));
  writeFileSync(join(dir, "rounds/2/character.glb"), `glb of ${id}`);
  writeFileSync(join(dir, "rounds/2/report.json"), JSON.stringify({ ok: true, checks: [], triangles: 3000, height: 1.9, meta: { name: `Name ${id}`, weapon_type: "heavy" } }));
}

test("one file holds the best round of every character and loads nothing else", async () => {
  job("one", "a </script><b>tricky</b> description", 2);
  job("two", "plain", 2);
  const file = await writeGallery(home, ["one", "two"], join(home, "gallery.html"));
  const html = readFileSync(file, "utf8");
  expect(html).toContain(Buffer.from("glb of one").toString("base64"));
  expect(html).toContain(Buffer.from("glb of two").toString("base64"));
  expect(html).toContain("Name two");
  expect(html).not.toContain("</script><b>tricky");
  expect(html.match(/<script/g)!.length).toBe(html.match(/<\/script>/g)!.length);
  expect(html).not.toMatch(/(src|href)\s*=\s*["']?(https?:)?\/\//i);
  expect(html).not.toMatch(/@import|url\(\s*["']?https?:/i);
});

test("a character that never built is refused with its id", async () => {
  job("one", "x", undefined);
  await expect(writeGallery(home, ["one"], join(home, "g.html"))).rejects.toThrow(/one/);
  await expect(writeGallery(home, [], join(home, "g.html"))).rejects.toThrow(/id/);
  await expect(writeGallery(home, ["../jobs/one"], join(home, "g.html"))).rejects.toThrow(/no job/i);
});
