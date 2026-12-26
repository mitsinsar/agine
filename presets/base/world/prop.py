"""A finished prop: a treasure chest whose lid opens onto gold. About 1,200 triangles."""
import random
from agine.mesh import R, T

META = {"name": "Smuggler's chest", "tags": ["chest", "treasure", "pirate"], "kind": "prop"}
WIDE, DEEP = .98, .60

def slab(m, size, color, M, edge=.015):
    """A cheap board or stone: a box whose top edge is cut, 20 triangles, or 12 with edge=0."""
    x, y, z = (s / 2 for s in size)
    m.loft([(-z, x, y), (z, x, y)] if not edge else [(-z, x, y), (z - edge, x, y), (z, x - edge, y - edge)], color, "item", sides=4, p=60, M=M)

def item(m):
    rng = random.Random(3)
    board, dark, iron = "wood", "leather", "steel_dark"
    m.block((WIDE - .04, DEEP - .04, .46), "leather_dark", "item", T(0, 0, .28), c=.02)
    for i, z in enumerate((.14, .28, .42)):                               # three rows of boards on every side
        for s in (1, -1):
            slab(m, (WIDE, .13, .06), dark if i == 1 else board, T(0, s * (DEEP / 2 - .01), z) @ R(-s * 90, "X"))
            slab(m, (.13, DEEP - .02, .06), dark if i == 1 else board, T(s * (WIDE / 2 - .01), 0, z) @ R(s * 90, "Y"))
    for x in (-WIDE / 2, WIDE / 2):                                       # iron on every edge, and feet
        for y in (-DEEP / 2, DEEP / 2):
            slab(m, (.13, .13, .50), iron, T(x, y, .27))
            slab(m, (.17, .17, .08), "ink", T(x, y, .04), 0)
    for z in (.075, .50):
        for s in (1, -1):
            slab(m, (WIDE + .06, .07, .05), iron, T(0, s * (DEEP / 2 + .015), z) @ R(-s * 90, "X"), 0)
            slab(m, (.07, DEEP + .06, .05), iron, T(s * (WIDE / 2 + .015), 0, z) @ R(s * 90, "Y"), 0)
    for s in (1, -1):                                                     # a ring to carry it by
        slab(m, (.05, .16, .08), iron, T(s * (WIDE / 2 + .035), 0, .33))
        for a in (-60, 0, 60): slab(m, (.05, .13, .04), "gold", T(s * (WIDE / 2 + .05), 0, .36) @ R(a, "X") @ T(0, 0, -.105), 0)
    # the hoard lies just under the edge, where the lid hides it
    m.loft([(.48, .42, .23), (.545, .36, .18), (.58, .20, .09)], "gold", "item", sides=9)
    for i in range(6): m.loft([(0, .05, .05), (.022, .05, .05)], "gold", "item", sides=6, M=T(rng.uniform(-.33, .33), rng.uniform(-.15, .13), .53) @ R(rng.uniform(-28, 28), "X") @ R(rng.uniform(-28, 28), "Y"))
    m.loft([(0, .02, .02), (.045, .055, .055), (.08, .035, .035)], "cloth_red", "item", sides=6, M=T(.17, -.09, .55))
    # the lid turns about its back edge: X is the hinge, and a minus lifts the front
    with m.part("lid", at=(0, DEEP / 2 + .01, .53), move="open", axis="X", angle=-72):
        middle = T(0, -DEEP / 2 - .01, 0)
        arch = [(-DEEP / 2 - .005, 0), (DEEP / 2 + .005, 0), (.27, .13), (.155, .225), (0, .26), (-.155, .225), (-.27, .13)]
        m.prism(arch, WIDE - .02, dark, "item", middle @ R(90, "Z"))
        big = [(y * 1.09, z * 1.11 - .002) for y, z in arch]
        for x in (-WIDE / 2 + .02, 0, WIDE / 2 - .02): m.prism(big, .11, iron, "item", middle @ T(x, 0, 0) @ R(90, "Z"))
        for x in (-.25, .25):                                             # boards between the iron bands
            for a, r in ((-52, .255), (-18, .245), (18, .245), (52, .255)): slab(m, (.35, .135, .05), board, middle @ T(x, 0, .02) @ R(a, "X") @ T(0, 0, r - .012))
        m.block((.20, .07, .20), "gold", "item", middle @ T(0, -DEEP / 2 - .04, -.02), c=.03)
        slab(m, (.05, .08, .03), "ink", middle @ T(0, -DEEP / 2 - .075, -.03) @ R(90, "X"), .008)
