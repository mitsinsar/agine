/** Told while Claude writes a file: all of the text so far, and whether it is complete. */
export type OnDraft = (file: string, text: string, done: boolean) => void;

/** The part of `stream-json --include-partial-messages` that this needs. */
export type StreamEvent = { type?: string; index?: number; content_block?: { type?: string; name?: string }; delta?: { type?: string; partial_json?: string } };

/** Follows a Write tool call whose input arrives in small pieces of JSON, cut anywhere. */
export function draftReader(onDraft: OnDraft) {
  let at: number | undefined, json = "";
  const tell = (done: boolean) => {
    const { file_path, content } = readUnfinished(json);
    if (file_path?.whole && content) onDraft(file_path.text, content.text, done && content.whole);
  };
  return (e: StreamEvent | undefined) => {
    if (e?.type === "message_start") at = undefined;                                        // an answer that broke off never said that it ended
    if (e?.type === "content_block_start") { at = e.content_block?.type === "tool_use" && e.content_block.name === "Write" ? e.index : undefined; json = ""; }
    if (at === undefined || e?.index !== at) return;
    if (e.type === "content_block_delta" && typeof e.delta?.partial_json === "string" && e.delta.partial_json) { json += e.delta.partial_json; tell(false); }
    if (e.type === "content_block_stop") { at = undefined; tell(true); }
  };
}

/** Only whole escapes match, so one that is cut in the middle stays out until the rest of it is there. */
const STRING = /"((?:[^"\\]+|\\u[0-9a-fA-F]{4}|\\[^u])*)("?)/y;

/** The strings of a flat JSON object that may end anywhere. */
export function readUnfinished(json: string): Record<string, { text: string; whole: boolean }> {
  const found: Record<string, { text: string; whole: boolean }> = Object.create(null);
  let i = 0;
  const skip = (what: RegExp) => { while (i < json.length && what.test(json[i]!)) i++; };
  const string = () => {
    STRING.lastIndex = i;
    const m = STRING.exec(json);
    if (!m) return;
    i = STRING.lastIndex;
    try {
      const text: string = JSON.parse(`"${m[1]}"`);
      return { text: m[2] ? text : text.replace(/[\uD800-\uDBFF]$/, ""), whole: m[2] === '"' };             // half of an emoji waits for its other half
    } catch { return; }
  };
  for (;;) {
    skip(/[\s{,]/);
    const key = string();
    if (!key?.whole) return found;
    skip(/[\s:]/);
    if (json[i] === '"') { const value = string(); if (!value) return found; found[key.text] = value; if (!value.whole) return found; }
    else skip(/[^,}]/);                                                                     // a number, true, false or null
  }
}
