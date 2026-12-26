"""A finished piece of nature: an old apple tree whose crown sways. About 1,000 triangles."""
from agine.mesh import R, T

META = {"name": "Old apple tree", "tags": ["tree", "apple", "orchard"], "kind": "nature"}

def leaves(m, x, y, z, s, turn):
    """A bundle of leaves with seven sides, flat below and round above, tipped a little so that no two look alike."""
    rings = [(-.54, .56, .52), (-.18, 1.0, .94), (.30, .90, .87), (.68, .40, .38)]
    m.loft([(h * s, a * s, b * s) for h, a, b in rings], "goblin_green", "item", sides=7, M=T(x, y, z) @ R(turn, "Z") @ R(turn % 25 - 12, "X"))

def item(m):
    bark, light = "leather_dark", "leather"
    # the trunk leans one way and then back, with the middle of its foot at the origin
    m.loft([(0, .40, .36), (.18, .30, .28), (.55, .235, .225, .03, 0), (1.05, .21, .20, .11, .02), (1.55, .215, .21, .10, .04), (2.05, .17, .17, .02, .05)], bark, "item", sides=8)
    for turn, long in ((20, .62), (100, .52), (190, .66), (285, .58)):       # roots run out and into the ground
        m.loft([(0, .045, .04), (long * .5, .09, .10), (long, .14, .17)], bark, "item", sides=4, p=2.6, M=R(turn, "Z") @ T(.10 + long, 0, .055) @ R(-72, "Y"))
    # a knot hole and a broken branch: what makes this tree this tree
    m.loft([(-.05, .15, .19), (.05, .14, .18), (.07, .09, .13)], light, "item", sides=6, M=T(.09, -.19, 1.16) @ R(90, "X"))
    m.loft([(0, .07, .11), (.05, .06, .10)], "ink", "item", sides=5, M=T(.09, -.235, 1.16) @ R(90, "X"))
    m.loft([(-.15, .10, .10), (.30, .075, .075), (.42, .07, .07)], [bark, light], "item", sides=5, M=T(-.02, 0, 1.38) @ R(-58, "Y"))
    # everything above the fork moves in the wind: branches and leaves turn about a point inside the trunk
    with m.part("crown", at=(.02, .05, 1.95), move="sway", angle=2.5):
        for turn, tilt, long in ((10, 46, 1.25), (130, 42, 1.2), (250, 48, 1.2)):
            m.loft([(-.12, .13, .13), (long * .6, .09, .09), (long, .06, .06)], bark, "item", sides=5, M=R(turn, "Z") @ R(tilt, "Y"))
        bundles = ((0, 0, 1.45, 1.12, 8), (1.0, .12, .88, .86, 70), (-.62, .78, .92, .84, 131), (-.55, -.80, .84, .82, 199), (.52, -.72, 1.25, .74, 262), (.42, .80, 1.36, .72, 318), (-.95, -.02, 1.38, .70, 45))
        for b in bundles: leaves(m, *b)
        # each apple hangs half inside a bundle: from its middle, go out by its size in some direction
        for n, a in ((1, -60), (1, 30), (2, 120), (3, 285), (4, -75), (5, 70), (6, 170)):
            x, y, z, s, _ = bundles[n]
            m.loft([(-.11, .085, .085), (0, .135, .135), (.10, .09, .09)], "cloth_red", "item", sides=5, M=T(x, y, z - .10) @ R(a, "Z") @ T(s * .93, 0, 0))
    # windfall in the grass
    for x, y in ((.40, -.40), (-.52, -.16)):
        m.loft([(0, .085, .085), (.10, .13, .13), (.20, .09, .09)], "cloth_red", "item", sides=5, M=T(x, y, 0))
    for i, (x, y, s) in enumerate(((.30, -.32, 1), (-.40, -.12, .9))):     # tufts of flat blades tie the trunk to the ground
        for a in (-35, 0, 35): m.loft([(0, .075 * s, .03), (.30 * s, .012, .008)], "goblin_green", "item", sides=4, M=T(x, y, 0) @ R(i * 50, "Z") @ T(a * .0016, 0, 0) @ R(a * .8, "Y") @ T(0, 0, .06))
