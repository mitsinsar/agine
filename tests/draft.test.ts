import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { draftReader, readUnfinished, type StreamEvent } from "../src/draft.ts";
import { ROOT } from "../src/paths.ts";

const nasty = 'x = "a\\\\n"\n# yaşlı 🔨 \u2028 \t "quoted" \\ud83d \\\\\ny = \'}{,:\'\n';
const escaped = (v: unknown) => JSON.stringify(v).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

test.each([["plain", JSON.stringify], ["everything escaped", escaped]])("an unfinished text can be read wherever it is cut, %s", (_, write) => {
  const json = write({ file_path: "/a/b.py", content: nasty });
  let before = "";
  for (let i = 0; i <= json.length; i++) {
    const { file_path, content } = readUnfinished(json.slice(0, i)), text = content?.text ?? "";
    expect(nasty.startsWith(text)).toBe(true);
    expect(text.length).toBeGreaterThanOrEqual(before.length);
    expect(text).not.toMatch(/[\uD800-\uDBFF]$/);
    if (text) expect(file_path).toEqual({ text: "/a/b.py", whole: true });
    before = text;
  }
  expect(readUnfinished(json).content).toEqual({ text: nasty, whole: true });
});

test("other values, spaces and broken text do no harm", () => {
  expect(readUnfinished(' { "a" : 12 , "b":true,"content" : "x')).toEqual({ content: { text: "x", whole: false } });
  expect(readUnfinished('{"__proto__": "x", "c": "y"}').c!.text).toBe("y");
  for (const bad of ["", "{", "[1", "nonsense", '{"a"', '{"content": "\n', '{"a": {"b": "c"}}']) expect(() => readUnfinished(bad)).not.toThrow();
  const long = "m.block()\n".repeat(100_000);
  expect(readUnfinished(JSON.stringify({ content: long }).slice(0, -5)).content!.text.length).toBeGreaterThan(900_000);
});

const start = (name: string, index = 1): StreamEvent => ({ type: "content_block_start", index, content_block: { type: "tool_use", name } });
const piece = (partial_json: string, index = 1): StreamEvent => ({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } });

test("only a Write is followed, from its start to its end", () => {
  const seen: unknown[][] = [], on = draftReader((...a) => seen.push(a));
  on(undefined); on({}); on(piece('{"file_path": "a.py", "content": "x"}'));
  for (const e of [start("Edit"), piece('{"file_path": "a.py", "new_string": "x", "content": "x"}'), { type: "content_block_stop", index: 1 }]) on(e);
  expect(seen).toEqual([]);
  for (const e of [start("Write"), piece('{"file_path": "a.py", "content": "x'), piece("zzz", 2), piece('y"}'), { type: "content_block_stop", index: 1 }, piece("late")]) on(e);
  expect(seen).toEqual([["a.py", "x", false], ["a.py", "xy", false], ["a.py", "xy", true]]);
  seen.length = 0;
  for (const e of [start("Write"), piece('{"file_path": "a.py", "content": "x'), { type: "message_start" }, { type: "content_block_stop", index: 1 }]) on(e);
  expect(seen).toEqual([["a.py", "x", false]]);                                             // broke off, so it was never finished
});

test("the content may come before the name of the file", () => {
  const seen: unknown[][] = [], on = draftReader((...a) => seen.push(a));
  for (const e of [start("Write"), piece('{"content": "x"'), piece(', "file_path": "a.py"}'), { type: "content_block_stop", index: 1 }]) on(e);
  expect(seen).toEqual([["a.py", "x", false], ["a.py", "x", true]]);
});

test("a whole script arrives as it was written", () => {
  const script = readFileSync(join(ROOT, "presets/xyz/example.py"), "utf8"), json = JSON.stringify({ file_path: "a.py", content: script });
  let last: [string, string, boolean] | undefined;
  const on = draftReader((...a) => { last = a; });
  on(start("Write"));
  for (let i = 0; i < json.length; i += 11) on(piece(json.slice(i, i + 11)));
  on({ type: "content_block_stop", index: 1 });
  expect(last).toEqual(["a.py", script, true]);
});
