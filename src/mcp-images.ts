import { closeSync, fstatSync, openSync, readFileSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, parse, sep } from "node:path";
import { AppError } from "./mcp-app.ts";

const MAX = 10_000_000, MAX_ALL = 60_000_000;               // the app refuses larger ones; this is only so that they are not read for nothing

/** The folders pictures may come from: the project the client works in, and what the owner names in AGINE_IMAGES. */
export function imageFolders() {
  const real = (p: string) => { try { return realpathSync.native(p); } catch { return; } };
  const project = real(process.env.CLAUDE_PROJECT_DIR ?? process.cwd()), home = real(homedir());
  // Claude Desktop starts servers in / and a terminal often in the home folder. Neither is a project
  const open = project && project !== parse(project).root && !`${home}${sep}`.startsWith(project + sep) ? [project] : [];
  return [...open, ...(process.env.AGINE_IMAGES ?? "").split(delimiter).filter(isAbsolute).map(real).filter((p) => p !== undefined)];
}

/** Reads reference pictures. Only real pictures from the allowed folders, so a wrong path cannot carry some other file into a job. */
export function readImages(paths: string[]): string[] {
  const folders = imageFolders();
  let all = 0;
  return paths.map((path) => {
    if (!isAbsolute(path)) throw new AppError(`Give the full path of the image, not "${path}".`);
    let at: string;
    try { at = realpathSync.native(path); } catch { throw new AppError(`There is no file at ${path}.`); }           // follows links, so what counts is where the file really is
    if (!folders.some((f) => at.startsWith(f.endsWith(sep) ? f : f + sep))) throw new AppError(folders.length ? `${path} is outside the folders pictures may come from: ${folders.join(", ")}. Copy it into one of them, or ask the user to add its folder to AGINE_IMAGES for this MCP server.` : "No folder is open for pictures. Ask the user to set AGINE_IMAGES for this MCP server to the folder with the reference pictures.");
    const file = openSync(at, "r");
    try {
      const s = fstatSync(file), head = Buffer.alloc(12);
      if (!s.isFile()) throw new AppError(`${path} is not a file.`);
      if (s.size > MAX || (all += s.size) > MAX_ALL) throw new AppError(`${path} is too large. Use pictures of at most 10 MB, 60 MB together.`);
      readSync(file, head, 0, 12, 0);
      if (!isPicture(head.toString("latin1"))) throw new AppError(`${path} is not a PNG, JPEG, WebP or GIF image.`);
      return readFileSync(file).toString("base64");
    } finally { closeSync(file); }
  });
}

/** By the first bytes, as in server.ts, which checks again. */
const isPicture = (head: string) => head.startsWith("\x89PNG\r\n\x1a\n") || head.startsWith("\xff\xd8\xff") || head.startsWith("GIF8") || (head.startsWith("RIFF") && head.endsWith("WEBP"));
