/** Where Blender and Claude Code are on this computer. */
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, extname, join } from "node:path";
import { WINDOWS } from "./paths.ts";
import { runProcess } from "./process.ts";

/** The oldest Blender the kit works with. */
export const OLDEST = "5.2";
// the program itself, not the Homebrew wrapper script, so the sandbox can forbid starting anything else
const INSIDE = "Contents/MacOS/Blender";

export type FoundBlender = { path?: string; /** Only known for an app, or a folder that Blender's own installer named. */ version?: string; old?: boolean };
let last: string | undefined;

/** The first Blender that is new enough, else an old one, else nothing. */
export async function findBlender(windows = WINDOWS): Promise<FoundBlender> {
  const chosen = process.env.AGINE_BLENDER;
  if (chosen) return look(chosen.replace(/\/$/, "").endsWith(".app") ? join(chosen, INSIDE) : chosen);
  if (windows) return installed();
  let old: FoundBlender | undefined;
  const seen = new Set<string>();
  const first = async (apps: string[]) => {
    for (const app of apps) {
      if (seen.has(app)) continue;
      seen.add(app);
      const found = await look(join(app, INSIDE));
      if (found.path && !found.old) return found;
      if (found.path) old ??= found;
    }
  };
  const found = await first(["/Applications/Blender.app", join(homedir(), "Applications/Blender.app")]) ?? await first(await spotlight()) ?? old ?? {};
  last = found.path;
  return found;
}

/** The program to start. Looks again only when the last one is gone. */
export async function blenderPath(): Promise<string> {
  if (!process.env.AGINE_BLENDER && last && existsSync(last)) return last;
  const { path } = await findBlender();
  if (!path) throw new Error("Blender was not found.");
  return path;
}

async function look(path: string): Promise<FoundBlender> {
  if (!existsSync(path)) return {};
  const app = appOf(path);
  if (!app) return { path, ...known(basename(dirname(path))) };
  const r = await runProcess("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents/Info.plist")], { timeoutMs: 5000 });
  const version = r.code === 0 ? /^\d+\.\d+(\.\d+)?/.exec(r.stdout.trim())?.[0] : undefined;
  return { path, ...(version ? { version, old: older(version, OLDEST) } : {}) };
}

/** Windows has one folder for each version, such as "Blender 5.2". The newest is taken. */
function installed(): FoundBlender {
  const home = join(process.env.ProgramFiles ?? "C:\\Program Files", "Blender Foundation");
  const all = (existsSync(home) ? readdirSync(home) : []).map((f) => ({ path: join(home, f, "blender.exe"), ...known(f) })).filter((b) => b.version && existsSync(b.path));
  const found = all.sort((a, b) => older(a.version!, b.version!) ? 1 : -1)[0];
  last = found?.path;
  return found ?? {};
}

/** What a folder's name says: "Blender 5.2" from the installer, "blender-5.2.6-windows-x64" from the zip. */
function known(folder: string): { version?: string; old?: boolean } {
  const version = /^blender[ -](\d+\.\d+(\.\d+)?)/i.exec(folder)?.[1];
  return version ? { version, old: older(version, OLDEST) } : {};
}

/** The app a program is in, if it is in one. */
export const appOf = (path: string) => /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(path)?.[1];

export function older(a: string, b: string) {
  const [x = 0, y = 0] = a.split(".").map(Number), [major = 0, minor = 0] = b.split(".").map(Number);
  return x < major || (x === major && y < minor);
}

/** Finds a Blender that was renamed or put somewhere else. One in the Trash or on a disk image will soon be gone. */
async function spotlight() {
  const r = await runProcess("/usr/bin/mdfind", ["kMDItemCFBundleIdentifier == 'org.blenderfoundation.blender'"], { timeoutMs: 5000 });
  return r.stdout.split("\n").filter((p) => p.endsWith(".app") && !p.includes("/.Trash/") && !p.startsWith("/Volumes/")).sort();
}

/** The places the installers use, for when Claude Code was installed after this terminal was opened. */
const claudePlaces = (windows: boolean) => windows ? [join(homedir(), ".local", "bin"), join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "npm")]
  : [join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", dirname(process.execPath), join(homedir(), ".claude/local"), join(homedir(), ".npm-global/bin")];

/** The file that is Claude Code. When it is nowhere, starting it by this name fails with ENOENT. */
export function claudePath(windows = WINDOWS): string {
  if (process.env.AGINE_CLAUDE) return process.env.AGINE_CLAUDE;
  return claudeIn((process.env.PATH ?? "").split(delimiter).filter(Boolean), windows) ?? claudeIn(claudePlaces(windows), windows) ?? "claude";
}

function claudeIn(folders: string[], windows: boolean) {
  return folders.flatMap((f) => (windows ? ["claude.exe", "claude.cmd"] : ["claude"]).map((n) => join(f, n)))
    .find((p) => { try { accessSync(p, windows ? constants.R_OK : constants.X_OK); return statSync(p).isFile() && (!windows || !!runnable(p)); } catch { return false; } });
}

/** The program and its first arguments that start Claude Code. */
export function claudeCommand(windows = WINDOWS): [string, string[]] {
  const path = claudePath(windows);
  return (windows && path !== "claude" && runnable(path)) || [path, []];
}

/** Windows can only start an .exe itself. npm makes a .cmd, which would need a shell, so what it stands for is started instead. */
function runnable(file: string): [string, string[]] | undefined {
  const kind = extname(file).toLowerCase();
  if (/^\.[cm]?js$/.test(kind)) return existsSync(file) ? [process.execPath, [file]] : undefined;
  if (kind !== ".cmd") return [file, []];
  const home = join(dirname(file), "node_modules", "@anthropic-ai", "claude-code");
  try {
    const { bin } = JSON.parse(readFileSync(join(home, "package.json"), "utf8")), at = join(home, typeof bin === "string" ? bin : bin.claude);
    return existsSync(at) ? extname(at).toLowerCase() === ".exe" ? [at, []] : [process.execPath, [at]] : undefined;
  } catch { return; }
}

/** What to type in a terminal to sign in. On Windows that is PowerShell. */
export function signInCommand(windows = WINDOWS) {
  const path = claudePath(windows), known = path === "claude" || (process.env.PATH ?? "").split(delimiter).includes(dirname(path));
  const quoted = windows ? `& '${path.replaceAll("'", "''")}'` : /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
  return `${known ? "claude" : quoted} auth login`;
}
