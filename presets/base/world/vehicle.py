"""A finished vehicle: a small round family car with four turning wheels, two doors that open and a loaded roof rack. About 3,300 triangles."""
from agine.mesh import R, T

META = {"name": "Holiday car", "tags": ["car", "family", "roof rack"], "kind": "vehicle", "wheels": 4}
AXLES, TRACK, WHEEL = (-1.12, 1.10), .74, .36       # where the axles are from front to back, half the distance between wheels, their radius

def slab(m, size, color, M, edge=.02):
    """A cheap board or stone: a box whose top edge is cut, 20 triangles, or 12 with edge=0."""
    x, y, z = (s / 2 for s in size)
    m.loft([(-z, x, y), (z, x, y)] if not edge else [(-z, x, y), (z - edge, x, y), (z, x - edge, y - edge)], color, "item", sides=4, p=60, M=M)

def wheel(m, side):
    """Drawn around its axle, which runs along X. `side` is 1 on the left, where +X is outside."""
    out = R(side * 90, "Y")                          # up in the loft is outward
    m.loft([(-.12, .30, .30), (-.10, WHEEL, WHEEL), (.07, WHEEL, WHEEL), (.11, .31, .31), (.10, .25, .25)], "ink", "item", sides=12, M=out)
    m.loft([(.04, .25, .25), (.10, .23, .23)], "steel_dark", "item", sides=10, M=out)
    for i in range(5): slab(m, (.075, .19, .05), "steel", out @ R(i * 72, "Z") @ T(0, .125, .115), 0)       # spokes show that it turns
    m.loft([(.08, .085, .085), (.16, .06, .06)], "steel", "item", sides=8, M=out)

def item(m):
    paint, roof, glass, dark, chrome = "cloth_red", "cloth_cream", "cloth_navy", "ink", "steel"
    # the body is three pieces with room for the wheels between them, joined by a narrow dark floor and a wide shoulder
    m.block((1.10, 3.30, .34), dark, "item", T(0, 0, .46), c=.04)
    for y, long in ((-1.68, .34), (-.01, 1.30), (1.68, .36)): m.block((1.62, long, .52), paint, "item", T(0, y, .54), c=.06, bot=(.95, .94))
    m.loft([(.70, .80, 1.80), (.76, .85, 1.87), (.94, .84, 1.86), (1.04, .77, 1.78), (1.07, .66, 1.66)], paint, "item", sides=16, p=5)
    m.loft([(.80, .858, 1.878), (.86, .858, 1.878)], chrome, "item", sides=16, p=5)                              # a trim all the way round
    for y in AXLES:                                                       # arches over the wheels
        for s in (1, -1):
            for a in (-72, -36, 0, 36, 72): slab(m, (.20, .30, .07), paint, T(s * .80, y, WHEEL) @ R(a, "X") @ T(0, 0, .455), 0)
        m.loft([(-.70, .06, .06), (.70, .06, .06)], "steel_dark", "item", sides=6, M=T(0, y, WHEEL) @ R(90, "Y"))
    # cabin: a band of glass between shoulder and roof, with thick posts at the corners
    m.loft([(1.02, .70, 1.14, 0, .28), (1.42, .60, .82, 0, .34)], glass, "item", sides=16, p=6)
    m.loft([(1.40, .64, .87, 0, .34), (1.50, .62, .85, 0, .34), (1.57, .50, .70, 0, .34)], roof, "item", sides=16, p=5)
    for s in (1, -1):
        for y0, y1, w in ((-.80, -.43, .12), (.34, .36, .15), (1.36, 1.10, .20)):       # foot and head of each post along Y
            lean = (y1 - y0) / .44
            m.loft([(1.0, .05, w / 2, s * .685, y0), (1.44, .045, w / 2, s * .595, y0 + lean * .44)], paint, "item", sides=4, p=60)
    # the face: round lamps, a wide grille, a strong bumper
    for s in (1, -1):
        for r, front, color in ((.17, .10, chrome), (.135, .13, "bone")): m.loft([(0, r, r), (front - .03, r, r), (front, r * .8, r * .8)], color, "item", sides=10, M=T(s * .56, -1.80, .80) @ R(90, "X"))
        m.block((.15, .06, .20), "gold", "item", T(s * .66, 1.88, .82), c=.02)
        slab(m, (.12, .06, .07), "gold", T(s * .58, -1.86, .56) @ R(90, "X"))
        m.block((.09, .16, .15), paint, "item", T(s * .80, -.60, 1.16), c=.03)           # mirrors, on short arms
        slab(m, (.16, .07, .06), dark, T(s * .73, -.60, 1.09), 0)
    m.block((.62, .09, .24), dark, "item", T(0, -1.85, .70), c=.03)
    for z in (.64, .70, .76): slab(m, (.60, .035, .035), chrome, T(0, -1.90, z), 0)
    for y in (-1.90, 1.92):
        m.block((1.60, .16, .17), chrome, "item", T(0, y, .42), c=.05)
        slab(m, (.42, .15, .05), "bone", T(0, y * 1.045, .44) @ R(90 if y < 0 else -90, "X"), .01)
    m.loft([(0, .045, .045), (.22, .045, .045)], "steel_dark", "item", sides=6, M=T(-.45, 1.82, .27) @ R(-90, "X"))
    m.block((.10, .62, .04), roof, "item", T(0, -1.36, 1.075), c=.015)                  # a stripe on the bonnet
    # wheels and doors are parts of their own; the body behind a door is dark, so that it looks open
    for y, end in zip(AXLES, ("front", "rear")):
        for s, side in ((1, "left"), (-1, "right")):
            with m.part(f"wheel_{end}_{side}", at=(s * TRACK, y, WHEEL), move="roll"): wheel(m, s)
    for s, side in ((1, "left"), (-1, "right")):
        slab(m, (.04, .84, .58), dark, T(s * .835, -.02, .66), .005)
        with m.part(f"door_{side}", at=(s * .86, -.46, .66), move="open", angle=-s * 62):          # hinges at the front edge
            m.block((.07, .90, .62), paint, "item", T(0, .45, 0), c=.025)
            slab(m, (.03, .90, .06), chrome, T(s * .035, .45, .17), .008)
            m.block((.05, .16, .05), chrome, "item", T(s * .045, .74, .08), c=.015)
    # luggage: this car is on its way to somewhere
    for x in (-.42, .42): slab(m, (.05, 1.10, .05), chrome, T(x, .34, 1.625), 0)
    for y in (-.10, .34, .78): slab(m, (.96, .06, .08), chrome, T(0, y, 1.595), 0)
    m.block((.66, .46, .24), "leather", "item", T(-.08, .08, 1.745), c=.04)
    for x in (-.28, .12): slab(m, (.06, .49, .26), "leather_dark", T(x, .08, 1.75), 0)
    m.block((.16, .05, .06), "gold", "item", T(-.08, -.16, 1.755), c=.012)
    m.loft([(-.40, .13, .13), (.40, .13, .13)], "cloth_blue", "item", sides=8, M=T(0, .60, 1.755) @ R(90, "Y"))
    for x in (-.22, .22): m.loft([(-.03, .142, .142), (.03, .142, .142)], "leather_dark", "item", sides=8, M=T(x, .60, 1.755) @ R(90, "Y"))
