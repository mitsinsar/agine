import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const WINDOWS = process.platform === "win32";
export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const KIT = join(ROOT, "blender");
export const home = () => process.env.AGINE_HOME ?? join(homedir(), "Agine");
