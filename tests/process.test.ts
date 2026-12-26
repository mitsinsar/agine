import { expect, test } from "vitest";
import { runProcess } from "../src/process.ts";

test("keeps the end of very long output, and still reports every line", async () => {
  let lines = 0;
  const r = await runProcess(process.execPath, ["-e", `process.stdout.write(("x".repeat(1000) + "\\n").repeat(20000) + "last\\n")`], { onLine: () => { lines++; } });
  expect(lines).toBe(20001);
  expect(r.stdout.length).toBeLessThan(2_000_000);
  expect(r.stdout.endsWith("last\n")).toBe(true);
});

test("a timeout ends the wait even when an escaped child keeps the output open", async () => {
  const start = Date.now();
  const r = await runProcess(process.execPath, ["-e", `require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], { detached: true, stdio: "inherit" }); setTimeout(() => {}, 60000)`], { timeoutMs: 1500 });
  expect(r.timedOut).toBe(true);
  expect(Date.now() - start).toBeLessThan(4500);
});
