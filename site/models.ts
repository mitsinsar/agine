/** The models on the page. Each sentence is the one its model was made from. The rooms are the app's, some a little lighter so that text on their floor stays easy to read. Used by the build and the page, so nothing from Node here. */
export type Entry = { id: string; name: string; sentence: string; room: string; attack: string; gear?: string; triangles: number };

export const MODELS: readonly Entry[] = [
  { id: "captain", name: "Old Guard Captain", sentence: "An elderly guard captain with sword and shield", room: "#7ab7ac", attack: "attack_one_handed", gear: "Sword and shield", triangles: 3300 },
  { id: "innkeeper", name: "Innkeeper", sentence: "A very wide, round innkeeper with a wooden club", room: "#ddaf45", attack: "attack_one_handed", gear: "Club", triangles: 3078 },
  { id: "goblin", name: "Goblin Scout", sentence: "A goblin scout with a short bow", room: "#e39b8e", attack: "attack_bow", gear: "Bow", triangles: 3820 },
  { id: "squire", name: "Young Squire", sentence: "A skinny young squire with a two-handed sword that is far too big", room: "#86b0d5", attack: "attack_heavy", gear: "Sword", triangles: 3372 },
  { id: "monk", name: "Wandering Monk", sentence: "A barefoot monk who fights with bare fists", room: "#8fb59c", attack: "attack_unarmed", triangles: 3404 },
];
/** The sample that comes with the built-in preset, and the script it was made from. */
export const KNIGHT = { id: "knight", from: "presets/xyz/samples/slim/character.glb", script: "presets/xyz/example.py" };
