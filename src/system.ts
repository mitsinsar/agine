import { join } from "node:path";
import { WINDOWS } from "./paths.ts";
import { runProcess } from "./process.ts";
import { helper, WINDOWS_FOLDER } from "./windows/helper.ts";

// What the app asks of the desktop. macOS and Windows each have their own way.

export async function openPage(url: string) {
  if (WINDOWS) await runProcess(join(WINDOWS_FOLDER, "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url], { window: true });
  else await runProcess("/usr/bin/open", [url]);
}

/** Shows a file or folder in Finder or Explorer. */
export async function reveal(path: string) {
  // Explorer takes its command line apart in its own way, so it gets the quotes exactly like this
  if (WINDOWS) await runProcess(join(WINDOWS_FOLDER, "explorer.exe"), [`/select,"${path}"`], { asIs: true, window: true });
  else await runProcess("/usr/bin/open", ["-R", path]);
}

export async function moveToTrash(path: string) {
  const r = WINDOWS ? await runProcess(helper(), ["trash", path]) : await runProcess("/usr/bin/trash", [path]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${path} could not be moved to the ${WINDOWS ? "Recycle Bin" : "Trash"}.`);
}

/** Packs <folder>/<name> into <folder>/<name>.zip. */
export async function zip(folder: string, name: string) {
  const [program, args] = WINDOWS ? [join(WINDOWS_FOLDER, "System32", "tar.exe"), ["-a", "-c", "-f", `${name}.zip`, name]] : ["/usr/bin/ditto", ["-c", "-k", "--norsrc", "--keepParent", name, `${name}.zip`]];
  return (await runProcess(program, args, { cwd: folder, timeoutMs: 60_000 })).code === 0;
}
