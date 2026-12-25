import { expect, test } from "vitest";
import { runProcess } from "../src/process.ts";

test("keeps the end of very long output, and still reports every line", async () => {
  let lines = 0;
  const r = await runProcess("/bin/sh", ["-c", `yes "$(printf 'x%.0s' $(seq 1000))" | head -n 20000; echo last`], { onLine: () => { lines++; } });
  expect(lines).toBe(20001);
  expect(r.stdout.length).toBeLessThan(2_000_000);
  expect(r.stdout.endsWith("last\n")).toBe(true);
});

test("a timeout ends the wait even when an escaped child keeps the output open", async () => {
  const start = Date.now();
  const r = await runProcess("/usr/bin/perl", ["-e", "use POSIX; if (fork() == 0) { POSIX::setsid(); sleep 8; exit } sleep 60"], { timeoutMs: 500 });
  expect(r.timedOut).toBe(true);
  expect(Date.now() - start).toBeLessThan(3000);
});
