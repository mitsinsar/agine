import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, extname, join } from "node:path";
import { WINDOWS } from "./paths.ts";

/** The program and its first arguments that start Claude Code. */
export function claudeCommand(windows = WINDOWS): [string, string[]] {
  const wanted = process.env.AGINE_CLAUDE || "claude";
  if (!windows) return [wanted, []];
  if (wanted !== "claude") return runnable(wanted) ?? [wanted, []];
  for (const folder of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const name of ["claude.exe", "claude.cmd"]) {
      const found = existsSync(join(folder, name)) && runnable(join(folder, name));
      if (found) return found;
    }
  }
  const own = join(homedir(), ".local", "bin", "claude.exe");              // where its installer puts it, also when PATH does not have it yet
  return [existsSync(own) ? own : wanted, []];
}

/** Windows can only start an .exe itself. npm makes a .cmd, which would need a shell, so what it stands for is started instead. */
function runnable(file: string): [string, string[]] | undefined {
  const kind = extname(file).toLowerCase();
  if (/^\.[cm]?js$/.test(kind)) return [process.execPath, [file]];
  if (kind !== ".cmd") return [file, []];
  const home = join(dirname(file), "node_modules", "@anthropic-ai", "claude-code");
  try {
    const { bin } = JSON.parse(readFileSync(join(home, "package.json"), "utf8")), at = join(home, typeof bin === "string" ? bin : bin.claude);
    return existsSync(at) ? extname(at).toLowerCase() === ".exe" ? [at, []] : [process.execPath, [at]] : undefined;
  } catch { return; }
}
