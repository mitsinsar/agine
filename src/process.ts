import { spawn } from "node:child_process";

export type Finished = { code: number | null; stdout: string; stderr: string; timedOut: boolean; quiet: boolean };
export type RunOptions = {
  cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number; /** Stop it when it has written nothing for this long. */ quietMs?: number; signal?: AbortSignal; onLine?: (line: string) => void;
};

const KEEP = 1_000_000;           // characters of output kept, from the end
const LONGEST_LINE = 64_000_000;

/** Runs a program in its own process group, so a timeout or abort stops everything it started. */
export function runProcess(command: string, args: string[], o: RunOptions = {}): Promise<Finished> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(aborted());
    const child = spawn(command, args, { cwd: o.cwd, env: o.env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "", partial = "", timedOut = false, quiet = false, grace: NodeJS.Timeout | undefined;
    const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already gone */ } };
    const timer = o.timeoutMs ? setTimeout(() => { timedOut = true; kill(); }, o.timeoutMs) : undefined;
    const silence = o.quietMs ? setTimeout(() => { quiet = true; kill(); }, o.quietMs) : undefined;
    const onExit = () => kill();
    o.signal?.addEventListener("abort", kill);
    process.once("exit", onExit);
    const cleanUp = () => { clearTimeout(timer); clearTimeout(silence); clearTimeout(grace); o.signal?.removeEventListener("abort", kill); process.off("exit", onExit); };
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      if (!quiet) silence?.refresh();
      stdout = tail(stdout + d);
      const lines = (partial + d).split("\n");
      partial = lines.pop()!;
      if (partial.length > LONGEST_LINE) partial = "";
      for (const line of lines) o.onLine?.(line);
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => { stderr = tail(stderr + d); });
    child.on("error", (e) => { cleanUp(); reject(e); });
    // A stray child can hold the output open after the program itself is gone.
    child.on("exit", () => {
      grace = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); }, timedOut || quiet || o.signal?.aborted ? 500 : 5000);
    });
    child.on("close", (code) => {
      cleanUp();
      if (partial) o.onLine?.(partial);
      if (o.signal?.aborted) reject(aborted());
      else resolve({ code, stdout, stderr, timedOut, quiet });
    });
    child.stdin.on("error", () => { /* the program closed its input early */ });
    child.stdin.end(o.input ?? "");
  });
}

function tail(text: string) { return text.length > 2 * KEEP ? text.slice(-KEEP) : text; }

function aborted() { return new DOMException("The job was aborted", "AbortError"); }
