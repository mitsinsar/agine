"""A finished building: a small timber-framed cottage with a door that opens. About 3,500 triangles."""
import random
from agine.mesh import R, T

META = {"name": "Woodcutter's cottage", "tags": ["house", "cottage", "village"], "kind": "building"}

def slab(m, size, color, M, edge=.03):
    """A cheap board or stone: a box whose top edge is cut, 20 triangles, or 12 with edge=0."""
    x, y, z = (s / 2 for s in size)
    m.loft([(-z, x, y), (z, x, y)] if not edge else [(-z, x, y), (z - edge, x, y), (z, x - edge, y - edge)], color, "item", sides=4, p=60, M=M)

def window(m, M, flowers=True):
    """Glass set back in a frame, shutters, and a flower box. Faces -Y around (0, 0, 0)."""
    slab(m, (.72, .82, .10), "cloth_navy", M @ T(0, -.02, 0) @ R(90, "X"), .01)
    for x, z, w, h in ((0, .44, .98, .12), (0, -.44, .98, .12), (-.40, 0, .11, .80), (.40, 0, .11, .80), (0, 0, .07, .80), (0, .02, .74, .07)):
        slab(m, (w, h, .16), "wood", M @ T(x, -.06, z) @ R(90, "X"), .02 if x or abs(z) > .1 else 0)
    for s in (1, -1):
        slab(m, (.40, .86, .07), "cloth_blue", M @ T(s * .68, -.06, 0) @ R(90, "X"), 0)
        slab(m, (.34, .10, .05), "cloth_navy", M @ T(s * .68, -.10, .18) @ R(90, "X"), 0)
    if not flowers: return
    slab(m, (1.0, .26, .20), "leather", M @ T(0, -.20, -.58), .02)
    for i, x in enumerate((-.32, 0, .32)):
        m.loft([(0, .19, .13), (.20, .11, .08)], "goblin_green", "item", sides=6, M=M @ T(x, -.21, -.52) @ R(i * 40, "Z"))
        m.loft([(0, .06, .06), (.07, .03, .03)], "cloth_red" if i % 2 else "gold", "item", sides=5, M=M @ T(x + .02, -.27, -.36))

def item(m):
    rng = random.Random(4)
    stone, wall, beam, tile = "hair_grey", "cloth_cream", "leather_dark", "cloth_red"
    # a stone foot, then walls and gables in one piece: the ridge runs from front to back
    m.block((4.9, 4.1, .5), "leather_dark", "item", T(0, 0, .25), c=.06)
    for i in range(5):
        for y in (-2.0, 2.0): slab(m, (.86 + rng.uniform(-.1, .1), .24, .36 + rng.uniform(0, .1)), stone, T(-1.94 + i * .97, y, .245), .05)
    for i in range(4):
        for x in (-2.42, 2.42): slab(m, (.22, .84 + rng.uniform(-.1, .1), .36 + rng.uniform(0, .1)), stone, T(x, -1.44 + i * .96, .245), .05)
    m.prism([(-2.25, .4), (2.25, .4), (2.25, 2.75), (0, 4.85), (-2.25, 2.75)], 3.7, wall, "item")
    # timber stands out of the walls, so that it catches light
    for y in (-1.86, 1.86):
        for x in (-2.18, 2.18): slab(m, (.30, .30, 2.5), beam, T(x, y, 1.6))
        slab(m, (4.5, .20, .24), beam, T(0, y, 2.72))
        slab(m, (2.3, .20, .20), beam, T(0, y, 3.72), 0)
        slab(m, (.22, .20, 1.7), beam, T(0, y, 3.6), 0)
        for s in (1, -1): slab(m, (.18, .18, 1.25), beam, T(s * .95, y, 3.2) @ R(s * 38, "Y"), 0)
    for x in (-2.24, 2.24):
        slab(m, (.20, 3.6, .22), beam, T(x, 0, 2.62), 0)
        for y in (-.62, .62): slab(m, (.18, .20, 2.2), beam, T(x, y, 1.6), 0)
    # four overlapping rows of tiles on each side, each row lifted at its lower edge and shifted by half a tile
    slope = 43
    for s in (1, -1):
        for row in range(4):
            down = .42 + row * .80
            ends = [-2.4, -1.44, -.48, .48, 1.44, 2.4] if row % 2 else [-2.4, -1.92, -.96, 0, .96, 1.92, 2.4]
            for a, b in zip(ends, ends[1:]):
                long, y = .98 + rng.uniform(-.05, .09), (a + b) / 2
                slab(m, (long, b - a - .015, .15), tile, T(0, 0, 4.98) @ R(s * slope, "Y") @ T(s * (down + (long - .98) / 2), y, .05 + row * .012) @ R(-s * 4, "Y"), .04)
        for y in (-2.36, 2.36): slab(m, (3.5, .16, .30), beam, T(0, 0, 4.92) @ R(s * slope, "Y") @ T(s * 1.72, y, -.02), .03)
    for i in range(4): slab(m, (.44, 1.17, .28), tile, T(0, -1.80 + i * 1.2, 5.03), .09)
    # a chimney of rough stones, on the right side
    for i in range(5): slab(m, (.80 - (i % 2) * .07, .78 - (i % 3) * .05, .57), stone, T(1.42, .75, 3.45 + i * .53) @ R(rng.uniform(-3, 3), "Z"), .05)
    m.block((.96, .94, .18), "leather_dark", "item", T(1.42, .75, 5.86), c=.05)
    slab(m, (.46, .44, .16), "ink", T(1.42, .75, 5.95))
    # the doorway: a dark recess in a frame, and a door in front of it that opens outward
    slab(m, (1.12, .12, 2.14), "ink", T(-.75, -1.84, 1.45), 0)
    for x in (-1.40, -.10): slab(m, (.22, .34, 2.3), "wood", T(x, -1.94, 1.5))
    m.block((1.72, .40, .28), "wood", "item", T(-.75, -1.96, 2.66), c=.05)
    m.block((1.6, .7, .22), stone, "item", T(-.75, -2.25, .30), c=.05)
    m.block((1.9, .9, .18), "bone", "item", T(-.75, -2.45, .09), c=.05)
    with m.part("door", at=(-1.28, -1.98, .43), move="open", angle=-105):          # hinges on its left edge
        for i in range(4): slab(m, (.255, .10, 2.08), "wood" if i % 2 else "leather", T(.14 + i * .262, 0, 1.05), 0)
        for z in (.38, 1.70): slab(m, (.96, .16, .15), "steel_dark", T(.50, 0, z), .02)
        m.loft([(-.20, .045, .045), (-.12, .075, .075), (-.05, .05, .05)], "gold", "item", sides=8, M=T(.92, 0, 1.0) @ R(-90, "X"))
    window(m, T(1.15, -1.86, 1.62))
    window(m, T(2.26, .02, 1.62) @ R(90, "Z"))
    window(m, T(-2.26, .02, 1.62) @ R(-90, "Z"), flowers=False)
    window(m, T(0, 1.86, 1.62) @ R(180, "Z"), flowers=False)
    # what tells who lives here: a stack of firewood under the eaves, and a lantern
    for row in range(3):
        for i in range(3 - row): m.loft([(-.42, .13, .13), (.42, .13, .13)], "leather" if (i + row) % 2 else "wood", "item", sides=6, M=T(2.72, 1.05 + i * .24 + row * .12, .13 + row * .21) @ R(90, "Y"))
    slab(m, (.10, .42, .10), beam, T(.12, -2.04, 2.42), 0)
    m.loft([(1.98, .03, .03), (2.02, .11, .11), (2.05, .09, .09), (2.24, .09, .09), (2.27, .13, .13), (2.42, .03, .03)], ["steel_dark", "steel_dark", "gold", "steel_dark", "steel_dark"], "item", sides=6, M=T(.12, -2.2, 0))
