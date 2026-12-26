export const BODIES: Record<string, string> = { humanoid: "Human-shaped", quadruped: "Four-legged" };
export const WEAPONS: Record<string, string> = { one_handed: "One-handed", heavy: "Two-handed", bow: "Bow", unarmed: "Unarmed" };
export const CLIPS: Record<string, string> = {
  idle: "Idle", walk: "Walk", run: "Run", attack_one_handed: "One-handed attack", attack_heavy: "Two-handed attack", attack_bow: "Bow attack", attack_unarmed: "Unarmed attack", attack_bite: "Bite",
};
export const say = (words: Record<string, string>, id: string) => words[id] ?? id;
export function minutes(seconds: number) { return seconds < 90 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`; }
