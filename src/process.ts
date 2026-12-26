import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { WINDOWS } from "./paths.ts";

export type Finished = { code: number | null; stdout: string; stderr: string; timedOut: boolean; quiet: boolean };
export type RunOptions = {
  cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number; /** Stop it when it has written nothing for this long. */ quietMs?: number; signal?: AbortSignal; onLine?: (line: string) => void;
  /** For Windows programs that read their command line in their own way: the arguments get no quotes. */ asIs?: boolean; /** On Windows, lets it open a window. */ window?: boolean;
};

const KEEP = 1_000_000;           // characters of output kept, from the end
const LONGEST_LINE = 64_000_000;

/** Runs a program so that a timeout or abort stops everything it started: with its process group, or on Windows with its tree. */
export function runProcess(command: string, args: string[], o: RunOptions = {}): Promise<Finished> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(aborted());
    const child = spawn(command, args, { cwd: o.cwd, env: o.env, detached: !WINDOWS, windowsHide: !o.window, windowsVerbatimArguments: o.asIs, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "", partial = "", timedOut = false, quiet = false, grace: NodeJS.Timeout | undefined;
    const kill = (now = false) => {
      if (child.pid === undefined) return;
      if (!WINDOWS) killGroup(child.pid);
      else if (child.exitCode === null) killTree(child.pid, () => child.kill(), now);
    };
    const timer = o.timeoutMs ? setTimeout(() => { timedOut = true; kill(); }, o.timeoutMs) : undefined;
    const silence = o.quietMs ? setTimeout(() => { quiet = true; kill(); }, o.quietMs) : undefined;
    const onExit = () => kill(true), onAbort = () => kill();
    o.signal?.addEventListener("abort", onAbort);
    process.once("exit", onExit);
    const cleanUp = () => { clearTimeout(timer); clearTimeout(silence); clearTimeout(grace); o.signal?.removeEventListener("abort", onAbort); process.off("exit", onExit); };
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

function killGroup(pid: number) { try { process.kill(-pid, "SIGKILL"); } catch { /* already gone */ } }

/** taskkill finds the children by their parent, so it has to come before the parent is gone. */
function killTree(pid: number, itself: () => void, now: boolean) {
  const program = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), args = ["/PID", String(pid), "/T", "/F"];
  if (now) { spawnSync(program, args, { windowsHide: true, stdio: "ignore", timeout: 5000 }); itself(); }
  else spawn(program, args, { windowsHide: true, stdio: "ignore" }).on("error", itself).on("exit", itself);
}

function tail(text: string) { return text.length > 2 * KEEP ? text.slice(-KEEP) : text; }

function aborted() { return new DOMException("The job was aborted", "AbortError"); }
