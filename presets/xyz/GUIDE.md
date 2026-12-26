# How to make a character in the XYZ style

Write one file, `character.py`. The app runs it in Blender, checks the result and sends you a report and pictures.
`reference/example.py` is a finished character. Read it first; it shows every technique below.
`reference/parts.py` holds the shared parts and `reference/agine/` the shape tools. They are copies to read: editing them does nothing.
Only `math`, `random` (with a fixed seed), `agine.mesh` and `parts` may be imported.

## The file

```python
from agine.mesh import R, T
import parts

META  = {"name": "Old blacksmith", "tags": ["craftsman", "old", "beard"], "weapon_type": "heavy"}
BUILD = {"leg": .52, "shoulder_x": .325, "torso": .42, "arm": .54, "hip_x": .135}
FIT   = {"arm_spread": 11}      # optional
def body(m, b): ...             # the character, without gear
def weapon(m): ...              # required unless weapon_type is "unarmed"
def shield(m): ...              # optional
```

- `weapon_type`: `one_handed`, `heavy` (two hands), `bow` or `unarmed`. Pick the nearest for anything else, such as `heavy` for a spear or `one_handed` for a wand, and tell the user in one short sentence: `"weapon_note": "The spear uses the two-handed attack."`
- `BUILD`, in meters. This is the main tool for silhouette, so use the range:
  `leg` .35-.85, `shoulder_x` .18-.42 (half the shoulder width, at most .75 x arm), `torso` .32-.60, `arm` .42-.70, `hip_x` .08-.19 (half the distance between the legs).
- `FIT` adjusts the shared animations. Use it to fix collisions before shrinking what was asked for:
  `arm_spread` 0-25 degrees (default 8; raise for wide bodies), `grip_angle` -30 to 30 (tilts the weapon in attacks; positive tips it up and back),
  `carry_angle` -40 to 40 (same, for idle, walk and run), `stance_width` 0-.08.

## Space and measurements

The character faces -Y. Its left is +X, up is +Z, the floor is z = 0. `b` gives heights: `ankle`, `knee_z`, `hip_z`, `hips_z` (belt), `spine_z`, `chest_z`, `neck_z`, `elbow_z`, `wrist_z`, plus `leg`, `arm`, `hip_x` and `shoulder` as `(x, z)`.
Always place things from these, never from fixed heights. Arms hang straight down at x = +/- `b["shoulder"][0]`; legs at x = +/- `b["hip_x"]`.

Bones: `hips spine chest neck head`, and with `.L` or `.R`: `upper_arm forearm hand thigh shin foot`. Gear uses `weapon` or `shield`.
A shape moves with its bone. Where a shape crosses a joint, blend: `{"thigh.L": .5, "shin.L": .5}`.

## Shapes

- `m.loft(rings, color, bone, sides=8, p=2.0, M=None)`: stacked rings, bottom to top. Ring: `(z, rx, ry)`, or `(z, rx, ry, cx, cy, bone_or_weights)`. `p` above 2 makes it boxier. `color` may be a list with one color per span. Torso, limbs, heads, hats, beards.
- `m.block((x, y, z), color, bone, M, c=.02, top=(1, 1), bot=(1, 1))`: box with cut corners; `top` and `bot` taper it. Hands, hair, plates, buckles.
- `m.prism([(x, z), ...], depth, color, bone, M, bulge=0)`: flat outline with thickness, facing -Y. Emblems, shields, axe blades.
- `m.panel(rows, color, weight, trim=None)`: hanging cloth, rows from top to bottom: `(z, half_width, y_center, y_edge)`. `weight(u, row)` returns a bone or weights, `u` from -1 (right) to 1 (left). Aprons, tabards, capes. Let the lower rows follow the thighs, as in the example.
- `T(x, y, z)` moves and `R(degrees, "X")` turns. Combine with `@`: `T(...) @ R(...)`.

## Shared parts

`parts.head(m, b, skin, brow, face)`, `parts.hand(m, b, side, color)`, `parts.leg(m, b, side, cloth, width)`, `parts.boot(m, b, side, color, cuff, height)`; `side` is `"L"` or `"R"`.
Use them unless the description calls for something else. A goblin may need its own head; keep the same size, eyes and chunkiness. A bare foot is a boot in skin color without a cuff, or your own shape: its flat sole must run from y = -.215 to y = .11 at z = 0.
There is no shared torso, arm, hair or clothing: those make the character, so design them.

## Gear

Gear has its own space with the grip at the origin. Draw it upright, grip at z = 0, business end up, and lay it down with `M=G` where `G = R(90, "X")`, as in the example. Color and bone rules are the same.
- One-handed: handle about .1 below the grip. Total length .5 to 1.0.
- Heavy: the left hand holds .18 below the grip, so the handle must reach .24 below it, and no further: the end swings close to the belly. Keep the front of the torso and anything worn on it within .22 of the center (y > -.22) from the hips to the chest. Handle radius .02 to .03.
- Bow: limbs up and down, .9 to 1.1 long in total. Drawn upright, the string side is +Y, about .15 from the grip. No arrow.
- Shield: center of the left forearm is the origin and it faces outward, +X. Keep its back at least .12 out, with a strap reaching in to touch the arm.

## Style

- Chunky, friendly, slightly toy-like. Big head, hands and boots.
- Few large shapes, each readable from across a room. No thin spikes, wires or tiny details.
- Two or three main colors, plus skin and one small gold or red accent.
- Tell the character's story with silhouette first (belly, stoop, hat, hair, cape), then color, then props.
- Only these colors: skin, skin_dark, steel, steel_dark, gold, leather, leather_dark, cloth_blue, cloth_navy, cloth_red, cloth_cream, cloth_purple, wood, hair_grey, bone, goblin_green, ink.

## What gets checked

- Every shape must overlap something connected to the body. Sink shapes about 1 cm into each other; gaps look broken.
- Gear must not pass through the body in idle, walk, run or its attack. Hands that hold it are exempt.
  The report says which point of the weapon touches, and where on the body in rest pose. If the point is below the grip, the handle end is the problem: shorten it or flatten the body there. Tilting or shrinking the business end does not help. If the point is above the grip, tilt the weapon or make that end smaller.
- Gear stays above the floor in the same clips. Two-handed weapons stop at the ground by themselves when they strike; for the rest, use `carry_angle` or shorten the weapon.
- Both soles touch z = 0 and stay on the floor, clips are complete, colors come from the palette.
- At most 5,000 triangles with gear.

Then look at the pictures yourself. Passing the checks does not make it a good character.
