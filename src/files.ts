import { renameSync, rmSync } from "node:fs";
import { WINDOWS } from "./paths.ts";

const BUSY = new Set(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"]);

/** Deletes a file or folder, if it is there. On Windows a virus scanner or a program that is just ending can hold on to it for a moment. */
export function remove(path: string) { rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }

/** Renames, and tries again for up to about a second on Windows, for the same reason. */
export function move(from: string, to: string, rename = renameSync, windows = WINDOWS) {
  for (let n = 1; ; n++) {
    try { return rename(from, to); } catch (e) {
      if (!windows || n > 10 || !BUSY.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * n);
    }
  }
}
