import { spawn } from "node:child_process";

export type Finished = { code: number | null; stdout: string; stderr: string; timedOut: boolean };
export type RunOptions = {
  cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number; signal?: AbortSignal; onLine?: (line: string) => void;
};

/** Runs a program in its own process group, so a timeout or abort stops everything it started. */
export function runProcess(command: string, args: string[], o: RunOptions = {}): Promise<Finished> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(aborted());
    const child = spawn(command, args, { cwd: o.cwd, env: o.env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "", partial = "", timedOut = false;
    const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already gone */ } };
    const timer = o.timeoutMs ? setTimeout(() => { timedOut = true; kill(); }, o.timeoutMs) : undefined;
    const onExit = () => kill();
    o.signal?.addEventListener("abort", kill);
    process.once("exit", onExit);
    const cleanUp = () => { clearTimeout(timer); o.signal?.removeEventListener("abort", kill); process.off("exit", onExit); };
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      stdout += d;
      const lines = (partial + d).split("\n");
      partial = lines.pop()!;
      for (const line of lines) o.onLine?.(line);
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => { stderr += d; });
    child.on("error", (e) => { cleanUp(); reject(e); });
    child.on("close", (code) => {
      cleanUp();
      if (partial) o.onLine?.(partial);
      if (o.signal?.aborted) reject(aborted());
      else resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.on("error", () => { /* the program closed its input early */ });
    child.stdin.end(o.input ?? "");
  });
}

function aborted() { return new DOMException("The job was aborted", "AbortError"); }
