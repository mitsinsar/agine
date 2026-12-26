export const BODIES: Record<string, string> = { humanoid: "Human-shaped", quadruped: "Four-legged" };
/** The kinds stand together by what a scene needs them for: who lives in it, what they hold, and where it happens. */
export const GROUPS = [{ id: "living", name: "Living" }, { id: "gear", name: "Gear" }, { id: "world", name: "World" }] as const;
/** What can be made. "Character" leaves two or four legs to Claude, so a described wolf is not forced onto two. */
export const KINDS = [
  { id: "character", group: "living", body: undefined, name: "Character", hint: "Walks, runs and attacks.", ask: "Describe the character", example: "An old blacksmith with a huge hammer" },
  { id: "animal", group: "living", body: "quadruped", name: "Animal", hint: "Four legs. Walks, runs and bites.", ask: "Describe the animal", example: "A grey wolf with a scar over one eye" },
  { id: "weapon", group: "gear", body: "weapon", name: "Weapon", hint: "Your characters can fight with it.", ask: "Describe the weapon", example: "A curved sword with a gold guard and a red gem" },
  { id: "shield", group: "gear", body: "shield", name: "Shield", hint: "Your characters can carry it on the arm.", ask: "Describe the shield", example: "A round wooden shield with an iron rim" },
  { id: "item", group: "gear", body: "item", name: "Item", hint: "Small enough to hold in one hand. For furniture and chests, choose Prop.", ask: "Describe the item", example: "A round bottle of red healing potion with a cork" },
  { id: "building", group: "world", body: "building", name: "Building", hint: "Houses, towers, shops, ruins, walls and bridges. Doors can open.", ask: "Describe the building", example: "A stone watchtower with a wooden roof and a bell" },
  { id: "nature", group: "world", body: "nature", name: "Nature", hint: "Trees, rocks, bushes, plants and crystals. Leaves can sway.", ask: "Describe the plant or rock", example: "A tall pine with snow on its branches" },
  { id: "vehicle", group: "world", body: "vehicle", name: "Vehicle", hint: "Cars, carts, boats and planes. Wheels turn.", ask: "Describe the vehicle", example: "A small yellow delivery van with a dented door" },
  { id: "prop", group: "world", body: "prop", name: "Prop", hint: "Stands on the floor: furniture, chests, lamps, signs and fences.", ask: "Describe the prop", example: "A wooden bench with iron armrests" },
] as const;
export const KIND_NAMES: Record<string, string> = { humanoid: "Character", quadruped: "Animal", weapon: "Weapon", shield: "Shield", item: "Item", building: "Building", nature: "Nature", vehicle: "Vehicle", prop: "Prop" };
export const OPTION_NAMES: Record<string, string> = { height: "Height", build: "Build", age: "Age", size: "Size", weapon: "Weapon", shield: "Shield", held: "Held in the hand", colors: "Main colors", motion: "Movement", head: "Heads", proportions: "Bodies", shapes: "Shapes", floors: "Floors", condition: "Condition", season: "Season", wheels: "Wheels", moves: "Moving parts" };
export const OPTION_WORDS: Record<string, string> = {
  short: "Short", average: "Average", tall: "Tall", slim: "Slim", stocky: "Stocky", child: "Child", young: "Young", adult: "Adult", old: "Old", small: "Small", normal: "Normal", large: "Large",
  natural: "Natural", angular: "Angular", mixed: "Mixed", round: "Round",
  none: "None", one: "One", two: "Two", three: "Three", four: "Four", six: "Six", tower: "Tower", new: "New", worn: "Worn", ruined: "Ruined", spring: "Spring", summer: "Summer", autumn: "Autumn", winter: "Winter",
};
export const WEAPONS: Record<string, string> = { one_handed: "One-handed", heavy: "Two-handed", bow: "Bow", unarmed: "Unarmed" };
/** The same, where there is little room. */
export const WEAPON_CHIPS: Record<string, string> = { one_handed: "One-hand", heavy: "Two-hand", bow: "Bow", unarmed: "Unarmed" };
export const CLIPS: Record<string, string> = {
  idle: "Idle", walk: "Walk", run: "Run", attack_one_handed: "One-handed attack", attack_heavy: "Two-handed attack", attack_bow: "Bow attack", attack_unarmed: "Unarmed attack", attack_bite: "Bite", drive: "Drive", spin: "Turn", sway: "Sway", aim: "Aim", open: "Open",
};
/** What someone might ask to change, as a hint in the empty field. */
export const CHANGES: Record<string, string> = {
  humanoid: "Longer beard, smaller hammer", quadruped: "Bushier tail, darker back", weapon: "Thicker, with a second gem", shield: "Thicker, with a second gem", item: "Thicker, with a second gem",
  building: "A second window, a crooked chimney", nature: "Fewer leaves, thicker trunk", vehicle: "Bigger wheels, a dented door", prop: "Older wood, a broken leg",
};
export const say = (words: Record<string, string>, id: string) => words[id] ?? id;
export function minutes(seconds: number) { return seconds < 90 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`; }
