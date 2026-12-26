#!/usr/bin/env node
// Stands in for the Claude Code CLI. FAKE_CLAUDE picks what happens; every call is appended to FAKE_LOG.
import { appendFileSync, readFileSync } from "node:fs";
if (process.argv[2] === "auth") {
  const loggedIn = process.env.FAKE_CLAUDE !== "signed_out";
  console.log(JSON.stringify({ loggedIn }));
  process.exit(loggedIn ? 0 : 1);
}
let input = "";
for await (const d of process.stdin) input += d;
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd(), pid: process.pid }) + "\n");
const say = (o) => console.log(JSON.stringify(o));
const result = (o) => say({ type: "result", subtype: "success", is_error: false, session_id: "s-1", total_cost_usd: 0.25, result: "Done.", ...o });
const problem = (error, text) => {
  say({ type: "assistant", error, message: { content: [{ type: "text", text }] }, session_id: "s-1" });
  result({ is_error: true, result: text, total_cost_usd: 0 });
};
say({ type: "system", subtype: "init", session_id: "s-1", tools: ["Read", "Write", "Edit"] });
switch (process.env.FAKE_CLAUDE) {
  case "signed_out": problem("authentication_failed", "Not logged in · Please run /login"); break;
  case "expired": result({ is_error: true, result: "Failed to authenticate: OAuth session expired and could not be refreshed" }); break;
  case "limit": problem("rate_limit", "You've hit your session limit · resets 3pm"); process.exit(1); break;
  case "weekly": result({ is_error: true, result: "You've hit your weekly limit" }); break;
  case "error": result({ subtype: "error_during_execution", is_error: true, result: "Something broke" }); break;
  case "gone": console.error("No conversation found with session ID: s-1"); result({ subtype: "error_during_execution", is_error: true, result: undefined, total_cost_usd: 0 }); process.exit(1); break;
  case "silent": process.exit(1); break;
  case "stall_once": if (readFileSync(process.env.FAKE_LOG, "utf8").trim().split("\n").length === 1) await new Promise((r) => setTimeout(r, 60_000)); result({}); break;
  case "slow": for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 200)); say({ type: "system", subtype: "thinking_tokens" }); } result({}); break;
  case "work": {
    // what the real CLI sends: a short thought, reading, a long thought, words, the file, a change to it
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), event = (event) => say({ type: "stream_event", event, session_id: "s-1" });
    const start = (content_block) => event({ type: "content_block_start", index: 0, content_block });
    const think = async (ms) => { start({ type: "thinking", thinking: "" }); for (let i = 0; i < ms / 50; i++) { await wait(50); say({ type: "system", subtype: "thinking_tokens", estimated_tokens: 50 * i }); } event({ type: "content_block_stop", index: 0 }); };
    await think(50);
    start({ type: "text", text: "" }); event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "I will read the guide first." } });
    start({ type: "tool_use", name: "Read", input: {} }); start({ type: "tool_use", name: "Read", input: {} });
    await think(500);
    say({ type: "assistant", message: { content: [{ type: "text", text: "Writing the character now." }] } });
    start({ type: "tool_use", name: "Write", input: {} }); start({ type: "tool_use", name: "Edit", input: {} });
    result({}); break;
  }
  case "hang": await new Promise((r) => setTimeout(r, 60_000)); break;
  case "writes": {                                         // the shapes of the real events, with the input cut in awkward places
    const event = (e) => say({ type: "stream_event", event: e, session_id: "s-1", parent_tool_use_id: null }), json = JSON.stringify({ file_path: "/job/character.py", content: 'a = "\\n"\nb = "🔨"\n' });
    event({ type: "message_start", message: {} });
    event({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }); event({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" } }); event({ type: "content_block_stop", index: 0 });
    event({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t", name: "Write", input: {} } });
    for (let i = 0; i < json.length; i += 3) event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: json.slice(i, i + 3) } });
    event({ type: "content_block_stop", index: 1 }); event({ type: "message_stop" });
    result({}); break;
  }
  default:
    say({ type: "assistant", message: { content: [{ type: "text", text: "Designing the beard." }, { type: "tool_use", name: "Write", input: {} }] } });
    console.log("not json");
    result({});
    say({ type: "system", subtype: "task_summary" });      // the real CLI can send events after the result
}
