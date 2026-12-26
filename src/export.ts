import { existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { exportFiles } from "./blender.ts";
import { runProcess } from "./process.ts";

/** What the export menu offers. `tested` is only true after a real import, see docs/engine-tests.md. */
export const ENGINES = [
  { id: "unity", name: "Unity", tested: false }, { id: "unreal", name: "Unreal", tested: false },
  { id: "godot", name: "Godot", tested: true }, { id: "generic", name: "Generic GLB", tested: true },
] as const;
export type Engine = (typeof ENGINES)[number]["id"];
export type Exported = { folder: string; zip: string };

const busy = new Map<string, Promise<Exported>>();

/** Makes the files for one engine from a finished version. Asking twice at the same time gives the same export. */
export function exportVersion(versionDir: string, engine: Engine, name: string): Promise<Exported> {
  const key = `${versionDir}|${engine}`;
  const running = busy.get(key) ?? make(versionDir, engine, name).finally(() => busy.delete(key));
  busy.set(key, running);
  return running;
}

async function make(versionDir: string, engine: Engine, name: string): Promise<Exported> {
  const root = join(versionDir, "exports", engine), part = `${root}.part`, title = fileName(name, engine);
  rmSync(part, { recursive: true, force: true });
  mkdirSync(join(part, title), { recursive: true });
  try {
    const error = await exportFiles(realpathSync(versionDir), realpathSync(join(part, title)), engine);
    if (error) throw new Error(`The export did not work: ${error.message}`);
    const zipped = await runProcess("/usr/bin/ditto", ["-c", "-k", "--norsrc", "--keepParent", title, `${title}.zip`], { cwd: part, timeoutMs: 60_000 });
    if (zipped.code !== 0 || !existsSync(join(part, `${title}.zip`))) throw new Error("The export could not be packed into a zip file.");
    rmSync(root, { recursive: true, force: true });
    renameSync(part, root);
  } finally { rmSync(part, { recursive: true, force: true }); }
  return { folder: join(root, title), zip: join(root, `${title}.zip`) };
}

export function fileName(name: string, engine: string) {
  const plain = name.replaceAll("ı", "i").normalize("NFKD").replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "model";
  return `${plain}-${engine}`;
}
