# How to make a four-legged animal in the XYZ style

Write one file, `character.py`. The app runs it in Blender, checks the result and sends you a report and pictures.
`reference/animal.py` is a finished wolf. Read it first; it shows every technique below. It was made for the XYZ style, so take its techniques, not its colors or shapes.
Look up the shape tools in `reference/agine/mesh.py`. Only `math`, `random` (with a fixed seed) and `agine.mesh` may be imported.

## The file

```python
from agine.mesh import R, T

META  = {"name": "Old boar", "tags": ["boar", "animal", "tusks"], "body": "quadruped"}
BUILD = {"leg": .42, "length": .80, "hip_x": .16, "neck": .10, "neck_angle": 5, "head": .38, "tail": .18, "tail_angle": -50}
FIT   = {"neck_lift": 5}        # optional
def body(m, b): ...             # the whole animal
```

- Animals hold no gear and always bite, so there is no `weapon(m)`, no `shield(m)` and no `weapon_type`. Saddles, collars, armor, horns and tusks are part of the body.
- `BUILD`, in meters and degrees. This is the main tool for silhouette, so use the range:
  `leg` .30-.95 (floor to the top of the leg), `length` .35-1.6 (front legs to back legs, from .9 to 3.2 x leg), `hip_x` .05-.28 (half the distance between the legs),
  `neck` .05-.80, `neck_angle` -20 to 85 (0 points ahead, 85 almost straight up), `head` .14-.60 (back of the skull to the nose), `tail` .05-1.0, `tail_angle` -80 to 80 (0 points straight back, negative hangs).
  A wolf is about leg .55 and length .74, a boar .42 and .80, a horse .95 and 1.05, a bear .60 and .95.
- `FIT`: `stance_width` 0-.08, `neck_lift` -30 to 30 (carries the neck higher or lower in every animation).

## Space and measurements

The animal faces -Y. Its left is +X, up is +Z, the floor is z = 0. `b` holds everything in `BUILD` and:
- heights and depths: `spine_z` (the spine, just above the top of the legs), `front_y` and `back_y` (the front and back legs), `nose_y`.
- joints as `(y, z)`: `neck_at`, `head_at` (back of the skull), `jaw_at`, `shoulder`, `elbow`, `wrist`, `hip`, `knee`, `hock`, and `tail_at`, a list of four from the root to the tip.
- paws: `front_paw` and `back_paw` are the y of the wrist and hock above each paw. The sole runs from `toe` ahead of it to `heel` behind it.
Always place things from these, never from fixed positions. Legs stand at x = +/- `b["hip_x"]`.

Bones: `hips spine chest neck head jaw tail_1 tail_2 tail_3`, and with `.L` or `.R`: `upper_arm forearm hand` in front, `thigh shin foot` behind.
A shape moves with its bone. Where a shape crosses a joint, blend: `{"hips": .5, "spine": .5}`. The trunk, the legs and the tail bend a lot in the gallop, so give them a ring at every joint.

## Shapes

- `m.loft(rings, color, bone, sides=8, p=2.0, M=None)`: stacked rings. Ring: `(z, rx, ry)`, or `(z, rx, ry, cx, cy, bone_or_weights)`. `p` above 2 makes it boxier. `color` may be a list with one color per span.
  - Upright, for legs: rings from the paw up through every joint, `cy` following the joints.
  - Lengthwise, for the trunk and head: `M=R(90, "X")` turns it, and a ring is then `(-y, half width, half height, x, z)`.
  - Along the neck: `M=T(0, *b["neck_at"]) @ R(90 - b["neck_angle"], "X")`. Along the tail: `M=T(0, *b["tail_at"][0]) @ R(b["tail_angle"] - 90, "X")`. The ring's first number is then the distance from that joint.
- `m.block((x, y, z), color, bone, M, c=.02, top=(1, 1), bot=(1, 1))`: box with cut corners; `top` and `bot` taper it. Ears, paws, hooves, eyes, tusks.
- `m.prism([(x, z), ...], depth, color, bone, M, bulge=0)`: flat outline with thickness, facing -Y.
- `m.panel(rows, color, weight, trim=None)`: hanging cloth, rows from top to bottom: `(z, half_width, y_center, y_edge)`.
- `T(x, y, z)` moves and `R(degrees, "X")` turns. Combine with `@`.

## Making it a good animal

- The trunk makes the animal: a wolf has a deep chest and a narrow waist, a boar a hump, a bear is one heavy mass, a horse is level and long.
- Draw the lower jaw on the `jaw` bone, hinged at `jaw_at`, so the mouth opens in the bite. Give biters teeth, on the head or the jaw.
- Fur, manes and markings are separate shapes that sink into the body, large and few.
- Eyes must be visible from the front and the side.

## Style

- Chunky, friendly, slightly toy-like. Big head, hands and boots.
- Few large shapes, each readable from across a room. No thin spikes, wires or tiny details.
- Two or three main colors, plus skin and one small gold or red accent.
- Tell the character's story with silhouette first (belly, stoop, hat, hair, cape), then color, then props.
- Only these colors: skin, skin_dark, steel, steel_dark, gold, leather, leather_dark, cloth_blue, cloth_navy, cloth_red, cloth_cream, cloth_purple, wood, hair_grey, bone, goblin_green, ink.

Rules about people, clothes and hands apply to animals in spirit: the same roundness or sharpness, the same level of detail, the same use of color.

## What gets checked

- Every shape must overlap something connected to the body. Sink shapes about 1 cm into each other; gaps look broken.
- The soles of all four paws touch z = 0 and stay on the floor. Nothing goes below it, so watch long tails, manes and bellies in the run and the bite.
- Clips are complete and colors come from the palette.
- At most 5,000 triangles.

Then look at the pictures yourself. Passing the checks does not make it a good animal.
