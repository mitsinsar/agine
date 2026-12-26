export const BODIES: Record<string, string> = { humanoid: "Human-shaped", quadruped: "Four-legged" };
/** What can be made. "Character" leaves two or four legs to Claude, so a described wolf is not forced onto two. */
export const KINDS = [
  { id: "character", body: undefined, name: "Character", ask: "Describe the character", example: "An old blacksmith with a huge hammer" },
  { id: "animal", body: "quadruped", name: "Animal", ask: "Describe the animal", example: "A grey wolf with a scar over one eye" },
  { id: "weapon", body: "weapon", name: "Weapon", ask: "Describe the weapon", example: "A curved sword with a gold guard and a red gem" },
  { id: "shield", body: "shield", name: "Shield", ask: "Describe the shield", example: "A round wooden shield with an iron rim" },
  { id: "item", body: "item", name: "Item", ask: "Describe the item", example: "A round bottle of red healing potion with a cork" },
] as const;
export const KIND_NAMES: Record<string, string> = { humanoid: "Character", quadruped: "Animal", weapon: "Weapon", shield: "Shield", item: "Item" };
export const OPTION_NAMES: Record<string, string> = { height: "Height", build: "Build", age: "Age", size: "Size", weapon: "Weapon", shield: "Shield", held: "Held in the hand", colors: "Main colors", motion: "Movement", head: "Heads", proportions: "Bodies", shapes: "Shapes" };
export const OPTION_WORDS: Record<string, string> = {
  short: "Short", average: "Average", tall: "Tall", slim: "Slim", stocky: "Stocky", child: "Child", young: "Young", adult: "Adult", old: "Old", small: "Small", normal: "Normal", large: "Large",
  natural: "Natural", angular: "Angular", mixed: "Mixed", round: "Round",
};
export const WEAPONS: Record<string, string> = { one_handed: "One-handed", heavy: "Two-handed", bow: "Bow", unarmed: "Unarmed" };
/** The same, where there is little room. */
export const WEAPON_CHIPS: Record<string, string> = { one_handed: "One-hand", heavy: "Two-hand", bow: "Bow", unarmed: "Unarmed" };
export const CLIPS: Record<string, string> = {
  idle: "Idle", walk: "Walk", run: "Run", attack_one_handed: "One-handed attack", attack_heavy: "Two-handed attack", attack_bow: "Bow attack", attack_unarmed: "Unarmed attack", attack_bite: "Bite",
};
export const say = (words: Record<string, string>, id: string) => words[id] ?? id;
export function minutes(seconds: number) { return seconds < 90 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`; }
