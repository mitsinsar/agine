/** What a job is doing, in a few fixed words. Used by the server, the command line and the page, so nothing from Node here. */
export type Work = "reading" | "thinking" | "writing";
export type Phase = Work | "building" | "checking" | "improving" | "painting";
export const PHASE_WORDS: Record<Phase, string> = { reading: "Reading", thinking: "Thinking", writing: "Shaping", building: "Building", checking: "Checking", improving: "Improving", painting: "Painting" };

const FIRST: Phase[] = ["reading", "thinking", "writing", "building", "checking"], AGAIN: Phase[] = ["checking", "improving", "building"];

/** Claude reads, thinks and writes in turns, many times. Up to the first build a phase only goes forward, so the page does not jump back and forth. After it, everything before the next change is part of checking. */
export function nextPhase(now: Phase, work: Work, built: boolean): Phase {
  if (built) return work === "writing" ? "improving" : now;
  return FIRST.indexOf(work) > FIRST.indexOf(now) ? work : now;
}

/** The way to the first build, and after it the circle that is repeated until the result is good. */
export function phaseList(now: Phase | undefined, builds: number) {
  const all = builds ? AGAIN : FIRST, at = now ? all.indexOf(now) : -1;
  return all.map((phase, i) => ({ phase, state: i < at ? "done" as const : i === at ? "now" as const : "next" as const }));
}
