import { draftReader, type OnDraft, type StreamEvent } from "./draft.ts";
import { claudeCommand, signInCommand } from "./find.ts";
import type { Work } from "./phases.ts";
import { runProcess, type Finished } from "./process.ts";
import { CLAUDE_MISSING } from "./setup.ts";

export type ClaudeProblem = "missing" | "signed_out" | "usage_limit" | "no_session" | "failed";
export class ClaudeError extends Error {
  problem: ClaudeProblem;
  constructor(problem: ClaudeProblem, message: string) { super(message); this.problem = problem; }
}
export type ClaudeOptions = { cwd: string; prompt: string; sessionId?: string; signal?: AbortSignal; quietMs?: number;
  /** How much it thinks. Normally what the owner has set in Claude Code. */
  effort?: "low";
  /** What kind of work goes on, told when it changes. Never Claude's own words. */
  onWork?: (work: Work) => void; thoughtMs?: number;
  /** Called before a turn is started again, to put half-made edits back. */
  onRestart?: () => void;
  /** Hears about a file while it is being written. */
  onDraft?: OnDraft;
};
/** costUsd covers the whole conversation so far, including the turns before a resume. */
export type ClaudeAnswer = { sessionId: string; text: string; costUsd: number };

type Event = {
  type?: string; error?: string; is_error?: boolean; result?: string; session_id?: string; total_cost_usd?: number;
  event?: StreamEvent;
};

const QUIET_MS = 4 * 60_000;             // it reports every few seconds, also while it thinks
const THOUGHT_MS = 3000;                 // before it reads, it often thinks for a moment, which is not worth telling
const WORK: Record<string, Work> = { Read: "reading", Write: "writing", Edit: "writing" };

/** One turn of Claude Code. It can only read and write files inside cwd. A turn whose connection dies is started again once. */
export async function runClaude(o: ClaudeOptions): Promise<ClaudeAnswer> {
  let answer = await turn(o);
  if (!answer) {
    o.onRestart?.();
    answer = await turn({ ...o, prompt: `The connection was lost while you worked on the message below. The files that existed before it are back as they were, and files you had newly written are still there. Read them again, then do what the message asks, from the start.\n\n${o.prompt}` });
  }
  if (!answer) throw new ClaudeError("failed", "Claude Code stopped answering. Check your internet connection, then try again.");
  return answer;
}

/** Nothing when it went silent. */
async function turn(o: ClaudeOptions): Promise<ClaudeAnswer | undefined> {
  const args = ["-p", "--restricted", "--strict-mcp-config", "--tools", "Read,Write,Edit", "--permission-mode", "acceptEdits",
    "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", process.env.AGINE_MODEL ?? "opus"];
  if (o.effort) args.push("--effort", o.effort);
  if (o.sessionId) args.push("--resume", o.sessionId);
  let result: Event | undefined, error: string | undefined, told: Work | undefined, thinks: number | undefined;
  const tell = (work?: Work) => { if (work && work !== told) o.onWork?.(told = work); };
  const follow = ({ type, content_block: block }: NonNullable<Event["event"]>) => {
    if (type === "content_block_start") { thinks = block?.type === "thinking" ? Date.now() : undefined; if (block?.type === "tool_use") tell(WORK[block.name ?? ""]); }
    if (type === "content_block_stop") thinks = undefined;
  };
  const draft = o.onDraft && draftReader(o.onDraft);
  const onLine = (line: string) => {
    let e: Event;
    try { e = JSON.parse(line); } catch { return; }
    if (e.type === "stream_event") draft?.(e.event);
    if (e.type === "result") result = e;                    // other events may still follow
    if (e.type === "assistant") error = e.error ?? error;
    if (thinks !== undefined && Date.now() - thinks >= (o.thoughtMs ?? THOUGHT_MS)) tell("thinking");
    if (e.type === "stream_event" && e.event) follow(e.event);
  };
  let done: Finished;
  try {
    const [program, first] = claudeCommand();
    done = await runProcess(program, [...first, ...args], { cwd: o.cwd, input: o.prompt, signal: o.signal, quietMs: o.quietMs ?? QUIET_MS, onLine });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ClaudeError("missing", CLAUDE_MISSING);
    }
    throw e;
  }
  if (result && !result.is_error) return { sessionId: result.session_id ?? "", text: result.result ?? "", costUsd: result.total_cost_usd ?? 0 };
  if (done.quiet) return;
  throw explain(error, result?.result || done.stderr.trim());
}

// Markers from code.claude.com/docs/en/errors.md and the SDK's assistant message errors.
function explain(error: string | undefined, text: string) {
  if (error === "authentication_failed" || /run \/login|failed to authenticate/i.test(text)) {
    return new ClaudeError("signed_out", `Claude Code is not signed in. Run \`${signInCommand()}\` in a terminal, then try again.`);
  }
  if (error === "rate_limit" || /hit your .*limit|usage limit/i.test(text)) {
    return new ClaudeError("usage_limit", `Your Claude usage limit is reached. ${text}`.trim());
  }
  if (/no conversation found/i.test(text)) return new ClaudeError("no_session", "The earlier conversation is no longer available.");
  return new ClaudeError("failed", text ? `Claude Code stopped: ${text.slice(0, 500)}` : "Claude Code stopped without an answer.");
}
