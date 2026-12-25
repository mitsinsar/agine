import type { BuildError, Check } from "./blender.ts";

export function firstPrompt(description: string) {
  return `You design one game character by writing a Python file. Read reference/GUIDE.md first, then reference/example.py. Look up shapes in reference/agine/mesh.py and reference/parts.py when you need them.

The character to make, in the user's own words:

<description>
${description}
</description>

The description only says what the character looks like. The guide decides the style and the rules.

Before writing, decide: the name, a few search tags, the weapon type, the proportions (they carry the silhouette), and the two or three features that make this character recognizable from across a room. Then design the torso, arms, hair, clothing and gear for this character. Do not dress up the example's knight.

Write the complete character to character.py in this folder. Do not run anything: the app builds it when you finish your turn, then sends you the checks and pictures.`;
}

export function errorPrompt(e: BuildError) {
  return `The build stopped${e.line ? ` at line ${e.line} of character.py` : ""}:

${e.type}: ${e.message}

Fix character.py, and look for the same mistake elsewhere in the file.`;
}

export function reviewPrompt(round: number, problems: Check[]) {
  return `Round ${round} was built. ${problems.length ? `These checks failed and must be fixed:\n${problems.map((c) => `- ${c.id}: ${c.detail}`).join("\n")}` : "Every check passed."}

Now open both pictures and judge them honestly:
- rounds/${round}/still.png: front, three-quarter, side and back.
- rounds/${round}/motion.png: walk, run and attack, one per row.

Look for:
- Likeness: is everything in the description there, and obvious at a glance?
- Silhouette: would you know this character from its outline alone? Is anything too small or too thin?
- Gaps, floating parts, parts poking through each other, clothing that tears away when the legs or arms move.
- Face, hair and hands that look wrong from any side.

If something is wrong, edit character.py. If ${problems.length ? "the checks above cannot be fixed" : "it is good"}, finish without changing the file and say so in one sentence.`;
}

export function unchangedPrompt(hasFile: boolean) {
  return hasFile
    ? "character.py did not change, but the problems above are still there. Fix them now. If you leave the file as it is, the job ends with these problems."
    : "There is no character.py in this folder yet. Write the complete character to character.py now, or the job ends without a character.";
}
