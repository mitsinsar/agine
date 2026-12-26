# How to make a {{THING}} in the {{NAME}} style

Write one file, `item.py`. The app runs it in Blender, checks the result and sends you a report and pictures.
`reference/item.py` is {{EXAMPLE}} Read it first. It was made for the XYZ style, so take its techniques and its level of finish, not its colors or shapes.
Look up the shape tools in `reference/agine/mesh.py`. They are copies to read: editing them does nothing.
Only `math`, `random` (with a fixed seed) and `agine.mesh` may be imported. Import names one by one, never `import *`, and do not use `global`.

## The file

```python
from agine.mesh import R, T

META = {"name": "Short name", "tags": ["three", "to", "six", "words"], "kind": "{{KIND}}"{{META}}}
def item(m): ...                # the whole thing
```

## Space

In meters, at real size: a person is 1.8 to 2 m tall. Up is +Z. The front faces -Y, so its left side is at +X. It stands on z = 0, with the middle of what touches the floor at x = 0, y = 0. Nothing goes below z = 0.
It is seen from every side and from above. Finish the back, both sides and the top as well as the front.

{{ABOUT}}

## Moving parts

```python
with m.part("door", at=(-.5, -1.2, .05), move="open", angle=-100):
    m.loft([(0, .5, .04), (2, .5, .04)], "wood", "item", sides=4, p=60, M=T(.5, 0, 0))
```

Shapes inside the `with` turn together. `at` is the pivot, and inside the `with` it is (0, 0, 0): draw around it. The app makes the object and its animation, so write no animation yourself. Draw every part at rest: doors and lids closed.

- `"open"`: a door, a gate or a lid. The pivot is on the hinge, at the edge of the leaf. Doors turn about Z, lids need `axis="X"`. `angle` is how far, 20 to 170, and its sign is the side: at the front, a door with its hinge at the smaller x opens outward with a minus, one with its hinge at the larger x with a plus. A lid with its hinge at the back opens with a minus. Everything opens away from what it closes, never into it.
- `"spin"`: a propeller, windmill sails, a water wheel. All the way round, about Y unless you give another axis. The pivot is its middle.
- `"sway"`: the crown of a tree, a flag, a hanging sign. A few degrees to both sides, about Y unless you give another axis. `angle` is .5 to 12. The pivot is where it is held.
- `"aim"`: a turret that turns left and right about Z. `angle` is 10 to 180.
- `"roll"`: a wheel, see above. Only vehicles have them.

This kind can use: {{MOVES}}. At most 16 parts, and parts cannot hold parts. Names are lowercase and say what it is: `door_left`, not `part1`.
A part overlaps the rest a little at its pivot, so that nothing floats, but does not run through it on its way. Behind a door or lid there is something to see: a dark inside in the darkest color, set back a little, or what is kept there.
Moving parts are worth it when a player would expect them. Leave them out when they are not asked for and add nothing.

## Shapes

Use `"item"` wherever a shape asks for a bone. Nothing bends here.

- `m.loft(rings, color, "item", sides=8, p=2.0, M=None)`: stacked rings, bottom to top. Ring: `(z, rx, ry)`, or `(z, rx, ry, cx, cy)`. `p` above 2 makes it boxier. `color` may be a list with one color per span. Trunks, towers, wheels, car bodies.
- A plain board or stone is a loft with `sides=4, p=60`: 12 triangles with two rings, 20 with a third, smaller ring that cuts the top edge. Write a small function for it, as the example does. Most of a {{THING}} is made of these.
- `m.block((x, y, z), color, "item", M, c=.02, top=(1, 1), bot=(1, 1))`: a box with every edge cut, 60 triangles. Only for the few large pieces people look at.
- `m.prism([(x, z), ...], depth, color, "item", M, bulge=0)`: flat outline with thickness, facing -Y. Gables, arches, signs.
- `T(x, y, z)` moves and `R(degrees, "X")` turns. Combine with `@`: `T(...) @ R(...)`.
- Two faces at the same place flicker. Let one stand out by at least 1 cm.

{{STYLE}}
- Only these colors: {{COLORS}}.
- These shine like metal: {{METALS}}. A large face in one of them flashes white in the light, so keep them for real metal. Stone, cloth, leaves, bread and fruit get the nearest color that does not shine, such as a grey made for hair or a bone.

The style was written with characters in mind. Take from it the shapes, the thickness, the amount of detail and the use of color. This has to look as if those characters live with it. A color's name says what it was chosen for, not the only thing it is for: a green made for skin is a good leaf, and a cloth red is a good roof or car.

## What makes it good

- The outline tells what it is, from the front and from the side, even as a black shape.
- Large shapes first, then a few middle ones, then small ones in one or two places. Not the same amount of detail everywhere.
- Nothing is perfectly even: rows shift by half a stone, boards differ a little in length and color, a tree leans. Use `random.Random(7)` for small differences.
- Where two materials meet there is a shape between them: a beam under a roof, a frame around a window, a rim around a wheel.
- One or two details tell who lives here or what happened: a lantern, a stack of wood, a patched board.
- Two or three main colors, light against dark, and one accent used in few places.

## What gets checked

- It stands on the floor, with its middle at the origin.
- The longest side is {{SIZE}}.
- Every shape overlaps the rest. Sink shapes 1 to 3 cm into each other; gaps look broken.
- Moving parts turn about the right place, and doors open into free space.{{CHECKED}}
- Colors come from the palette.
- At most {{BUDGET}} triangles. Count before you write.

Then look at the pictures yourself. A grey person of average size stands beside it, so that you can judge the size. Passing the checks does not make it good.
