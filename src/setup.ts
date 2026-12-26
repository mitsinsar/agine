import { requireBlender } from "./blender.ts";
import { claudeCommand } from "./find-claude.ts";
import { runProcess } from "./process.ts";

/** What has to be fixed before a job can start, in words that say how. */
export async function setupProblems(): Promise<string[]> {
  const problems: string[] = [];
  try { requireBlender(); } catch (e) { problems.push((e as Error).message); }
  try {
    const [program, first] = claudeCommand(), r = await runProcess(program, [...first, "auth", "status"], { timeoutMs: 15_000 });
    let signedIn = r.code === 0;
    try { signedIn = JSON.parse(r.stdout).loggedIn !== false; } catch { /* an older version answers in words */ }
    if (!signedIn && !r.timedOut) problems.push("Claude Code is not signed in. Run `claude` in a terminal, sign in, then try again.");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    problems.push("Claude Code is not installed, or not on your PATH. Install it, then try again.");
  }
  return problems;
}
