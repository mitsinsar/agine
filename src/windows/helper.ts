import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { move, remove } from "../files.ts";
import { ROOT } from "../paths.ts";

export const WINDOWS_FOLDER = process.env.SystemRoot ?? "C:\\Windows";
let ready: string | undefined;

/** The program made from Sandbox.cs. It is compiled the first time, and again when the source changes. */
export function helper(): string {
  if (ready && existsSync(ready)) return ready;
  const source = join(ROOT, "src/windows/Sandbox.cs"), folder = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Agine");
  const file = join(folder, `sandbox-${createHash("sha256").update(readFileSync(source)).digest("hex").slice(0, 16)}.exe`);
  if (!existsSync(file)) {
    const compiler = ["Framework64", "Framework"].map((f) => join(WINDOWS_FOLDER, "Microsoft.NET", f, "v4.0.30319", "csc.exe")).find((f) => existsSync(f));
    if (!compiler) throw new Error("Agine needs the .NET Framework 4 that comes with Windows, to run Blender safely. Turn it on under Windows Features, then try again.");
    mkdirSync(folder, { recursive: true });
    const part = join(folder, `sandbox-${process.pid}-${Date.now()}.exe`);
    try {
      execFileSync(compiler, ["/nologo", "/target:exe", "/platform:anycpu", "/optimize+", `/out:${part}`, source], { windowsHide: true, stdio: "pipe", timeout: 60_000 });
      if (!existsSync(file)) move(part, file);
    } catch (e) {
      if (!existsSync(file)) {                                   // another Agine may have been faster
        const said = String((e as { stdout?: Buffer }).stdout ?? "").trim();
        throw new Error(`Agine could not make the program that runs Blender safely on Windows. ${said || (e as Error).message}`);
      }
    } finally { remove(part); }
  }
  return ready = file;
}

/** Everything after this runs in an AppContainer that sees only these folders of the user's. */
export const sandboxArgs = (read: string[], write: string, command: string[]) =>
  ["run", "--parent", String(process.pid), ...read.flatMap((f) => ["--read", f]), "--write", write, "--", ...command];
