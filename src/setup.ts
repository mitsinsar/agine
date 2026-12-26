import { claudeCommand, findBlender, OLDEST, signInCommand } from "./find.ts";
import { WINDOWS } from "./paths.ts";
import { runProcess } from "./process.ts";
import { helper } from "./windows/helper.ts";

export type Trouble = {
  what: "blender" | "claude"; state: "missing" | "old" | "signed_out" | "broken";
  /** Says what is wrong and how to fix it. */ message: string;
  /** What to type in a terminal to fix it. */ command?: string;
};

export const CLAUDE_MISSING = "Claude Code was not found. Install it from code.claude.com, then try again.";
export const CLAUDE_INSTALL = WINDOWS ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";

/** What has to be fixed before a job can start, in words that say how. Some work needs only Blender. */
export async function setupProblems(only?: "blender"): Promise<Trouble[]> {
  const found = await Promise.all([blenderTrouble(), ...(only ? [] : [claudeTrouble()])]);
  return found.filter((t) => t !== undefined);
}

export async function blenderTrouble(): Promise<Trouble | undefined> {
  const chosen = process.env.AGINE_BLENDER, trouble = (state: Trouble["state"], message: string): Trouble => ({ what: "blender", state, message });
  try {
    const { path, version, old } = await findBlender();
    if (!path) return trouble("missing", chosen ? `Blender was not found at ${chosen}, where AGINE_BLENDER points. Correct that, or leave it out and install Blender ${OLDEST} or newer from blender.org.` : `Blender was not found. Install Blender ${OLDEST} or newer from blender.org.`);
    if (old) return trouble("old", `Blender ${version} is too old. Install Blender ${OLDEST} or newer from blender.org.`);
  } catch (e) { return trouble("broken", `Agine could not look for Blender: ${(e as Error).message}`); }
  if (WINDOWS) try { helper(); } catch (e) { return trouble("broken", (e as Error).message); }          // what keeps Blender locked in
}

async function claudeTrouble(): Promise<Trouble | undefined> {
  try {
    const [program, first] = claudeCommand(), r = await runProcess(program, [...first, "auth", "status"], { timeoutMs: 15_000 });
    let signedIn = r.code === 0;
    try { signedIn = JSON.parse(r.stdout).loggedIn !== false; } catch { /* an older version answers in words */ }
    if (!signedIn && !r.timedOut) { const command = signInCommand(); return { what: "claude", state: "signed_out", message: `Claude Code is not signed in. Run \`${command}\` in a terminal, then try again.`, command }; }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { what: "claude", state: "missing", message: CLAUDE_MISSING, command: CLAUDE_INSTALL };
    return { what: "claude", state: "broken", message: `Claude Code does not start: ${(e as Error).message}` };
  }
}
