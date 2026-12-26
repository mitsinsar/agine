# How to make a weapon, a shield or an item in the {{NAME}} style

Write one file, `item.py`. The app runs it in Blender, checks the result and sends you a report and pictures.
`reference/item.py` is a finished sword. Read it first. It was made for the XYZ style, so take its techniques, not its colors or shapes.
Look up the shape tools in `reference/agine/mesh.py`. They are copies to read: editing them does nothing.
Only `math`, `random` (with a fixed seed) and `agine.mesh` may be imported. Import names one by one, never `import *`, and do not use `global`.

## The file

```python
from agine.mesh import R, T

META = {"name": "Oak shield", "tags": ["shield", "wood", "round"], "kind": "shield"}
def item(m): ...                # the whole thing
```

- `kind`: `weapon`, `shield` or `item`.
- A weapon needs `"weapon_type"`: `one_handed`, `heavy` (two hands) or `bow`. It decides the attack animation. Pick the nearest for anything else, such as `heavy` for a spear or `one_handed` for a wand, and tell the user in one short sentence: `"weapon_note": "The spear uses the two-handed attack."`
- An item needs `"held"`: `True` for something a character carries in one hand (potion, torch, key, book), `False` for something that stands on the floor (chest, barrel, crate, campfire).

## Space

In meters. Draw it upright: up is +Z, the front faces -Y. The app lays it into the hand or on the arm itself. Do not turn it for that.
A person here is about 1.8 to 2 m tall, and a closed hand is about .09 wide.

- One-handed weapon: the middle of the hand is the origin. The handle runs along Z, about .1 below and .08 above it, radius .02 to .03, and the business end points up. Total length .5 to 1.0.
- Heavy weapon: the same, and the second hand holds .18 below the origin, so the handle must reach .24 below it, and no further: the end swings close to the belly. Total length .9 to 1.6.
- The side that strikes first faces -Y: a sword's cutting edge, the blade of an axe, the point of a pick. So a sword is wide along Y and thin along X.
- Bow: held at the origin, limbs up and down, .9 to 1.1 long in total. The string side is +Y, about .15 from the grip. No arrow.
- Shield: the origin is the middle of the left forearm behind it. The face looks to -Y. Everything stays at y <= -.12, except for a strap at the origin's height that reaches in to y = -.05 to touch the arm. .4 to .9 across.
- Held item: the hand closes around the origin, where the item is at most .05 from middle to surface. The fist hides everything from z = -.05 to .05, so put what makes it recognizable above that: hold a bottle at its narrow foot, a torch at its handle, a key at its ring. Draw small things two or three times larger than life, .25 to .45 long in total. Real sizes vanish in the hand and cannot be read in a game.
- Item that stands: on z = 0, with its middle at x = 0, y = 0.

## Shapes

Use `"item"` wherever a shape asks for a bone. Nothing bends here.

- `m.loft(rings, color, "item", sides=8, p=2.0, M=None)`: stacked rings, bottom to top. Ring: `(z, rx, ry)`, or `(z, rx, ry, cx, cy)`. `p` above 2 makes it boxier, `p=1` with 4 sides makes a diamond. `color` may be a list with one color per span. Handles, blades, bottles, barrels.
- `m.block((x, y, z), color, "item", M, c=.02, top=(1, 1), bot=(1, 1))`: box with cut corners; `top` and `bot` taper it. Guards, chests, fittings.
- `m.prism([(x, z), ...], depth, color, "item", M, bulge=0)`: flat outline with thickness, facing -Y. `bulge` pushes the front out. Shields, emblems. For an axe blade, turn it with `R(90, "Z")` so that its thickness is along X.
- `T(x, y, z)` moves and `R(degrees, "X")` turns. Combine with `@`: `T(...) @ R(...)`.

{{STYLE}}
- Only these colors: {{COLORS}}.

The style was written with characters in mind. Take from it the shapes, the thickness, the amount of detail and the use of color. This has to look as if it belongs to those characters. When it is seen alone, it also needs what makes one thing worth looking at: a clear silhouette and one or two details that tell what it is and who made it.

## What gets checked

- Every shape must overlap the rest. Sink shapes about 1 cm into each other; gaps look broken.
- At least 60% of a held item sticks out of the hand.
- The hand, both hands or the arm find it where they expect it, or it stands on the floor in the middle.
- The longest side: weapon .15 to 2.2, shield .2 to 1.4, item .03 to 3.
- Colors come from the palette.
- At most {{BUDGET}} triangles.

Then look at the pictures yourself. A grey person of average size holds it, or stands beside it, so that you can judge the size. Passing the checks does not make it good.
