"""The demo house, tree, car and chest for the triangle slider. demos.py draws them with the same pen as the others."""
from math import atan2, cos, degrees, hypot, pi, sin
from mathutils import Matrix
from agine.mesh import R, T

# Added after the first roles: a page that knows only those still gets every old demo right.
ROLES = {"leaf": "6E9A4B", "plaster": "D9CDB0", "tile": "A8483A", "glass": "33425C"}
BIG, SMALL = (200, 500, 1000, 2000, 3500, 6000, 12000, 20000), (50, 100, 200, 400, 800, 1500, 3000, 5000, 10000)
B = "hips"

def _box(d, size, color, M, c=.02):
    """Rounds its edges later than the pen's own box does: a house has many."""
    if d.g < 1.5: x, y, z = (v / 2 for v in size); d.m.loft([(-z, x, y), (z, x, y)], color, B, sides=4, p=60, M=M)
    elif d.g < 2.4: d.m.block(size, color, B, M, c=c)
    else: d.box(size, color, M, c=c)

def _window(d, M):
    _box(d, (.72, .10, .82), "glass", M)
    if d.has(.55):
        for z in (.45, -.45): _box(d, (1.0, .16, .10), "wood", M @ T(0, -.04, z))
        for s in (1, -1): _box(d, (.10, .15, .82), "wood", M @ T(s * .41, -.04, 0))
    if d.has(.75):
        for s in (1, -1): _box(d, (.36, .06, .86), "cloth", M @ T(s * .66, -.03, 0))
    if d.has(1.0):
        _box(d, (.05, .06, .82), "wood", M @ T(0, -.05, 0)); _box(d, (.72, .06, .05), "wood", M @ T(0, -.05, .04))
    if d.has(1.9):
        for s in (1, -1):
            for i in range(4): _box(d, (.28, .03, .12), "cloth_dark", M @ T(s * .66, -.065, -.29 + i * .19) @ R(12, "X"))

def building(d):
    """A small cottage."""
    d.m.prism([(-2.05, 0), (-2.05, 2.7), (0, 4.6), (2.05, 2.7), (2.05, 0)], 3.6, "plaster", B, T(0, 0, .1))
    _box(d, (4.4, 3.9, .42), "steel_dark", T(0, 0, .21))
    for s in (1, -1):
        turn = T(0, 0, 4.72) @ R(s * 43, "Y")
        if not d.has(.62): _box(d, (3.15, 4.3, .16), "tile", turn @ T(s * 1.5, 0, 0)); continue
        rows, along = (3, 3) if d.g < .95 else (4, 5) if d.g < 1.8 else (6, 8) if d.g < 2.8 else (8, 11)
        _box(d, (3.05, 4.2, .08), "tile", turn @ T(s * 1.48, 0, -.05))
        for r in range(rows):
            for i in range(along):
                w = 4.3 / along
                _box(d, (3.15 / rows + .08, w - .025, .11), "tile", turn @ T(s * (.10 + (r + .5) * 3.1 / rows), -2.15 + (i + .5) * w, .05 + (i * 7 + r * 5) % 3 * .012) @ R(s * 3, "Y"), c=.03)
    _box(d, (.42, 4.4, .24), "tile", T(0, 0, 4.76), c=.06)
    _box(d, (.7, .7, 2.0), "steel", T(1.15, .7, 4.35), c=.05)
    if d.has(.5): _box(d, (.88, .88, .18), "steel_dark", T(1.15, .7, 5.35), c=.04)
    if d.has(1.6):
        for i in range(5):
            for s in (1, -1):
                _box(d, (.34, .06, .22), "steel_dark", T(1.15 + s * .17, .7 - .36, 4.05 + i * .27 + (.1 if s > 0 else 0)), c=.02)
                _box(d, (.06, .34, .22), "steel_dark", T(1.15 + s * .36, .7 + .15 * s, 4.05 + i * .27), c=.02)
    # the front: door, step, window
    _box(d, (.98, .14, 2.05), "wood", T(-.8, -1.83, 1.40))
    if d.has(.35): _box(d, (1.3, .7, .24), "steel", T(-.8, -2.15, .12), c=.04)
    if d.has(.6):
        for s in (1, -1): _box(d, (.16, .24, 2.15), "leather_dark", T(-.8 + s * .56, -1.86, 1.45))
        _box(d, (1.45, .28, .18), "leather_dark", T(-.8, -1.87, 2.58))
    if d.has(1.1):
        for i in range(4): _box(d, (.225, .06, 1.98), "leather" if i % 2 else "wood", T(-1.145 + i * .23, -1.91, 1.40), c=.015)
        for z in (.8, 2.0): _box(d, (.9, .05, .10), "steel_dark", T(-.8, -1.95, z), c=.015)
    if d.has(.8): d.ball((.055, .06, .055), "gold", T(-.45, -1.95, 1.35), 6, 4)
    _window(d, T(1.0, -1.82, 1.55))
    if d.has(.4): _window(d, T(-2.07, 0, 1.55) @ R(-90, "Z")); _window(d, T(2.07, 0, 1.55) @ R(90, "Z"))
    if d.has(.45): _window(d, T(0, 1.82, 1.55) @ R(180, "Z"))
    # beams
    if d.has(.42):
        for x in (-1.98, 1.98):
            for y in (-1.74, 1.74): _box(d, (.26, .26, 2.5), "leather_dark", T(x, y, 1.6), c=.03)
    if d.has(.5):
        for y in (-1.8, 1.8):
            _box(d, (4.0, .16, .20), "leather_dark", T(0, y, 2.82), c=.03)
            if d.has(.8): _box(d, (.18, .15, 1.6), "leather_dark", T(0, y, 3.6), c=.03)
            if d.has(1.0):
                for s in (1, -1): _box(d, (.14, .13, 1.15), "leather_dark", T(s * .62, y, 3.32) @ R(-s * 38, "Y"), c=.03)
        for s in (1, -1):
            for y in (-2.1, 2.1): _box(d, (2.95, .14, .22), "leather_dark", T(0, y, 4.62) @ R(s * 43, "Y") @ T(s * 1.45, 0, -.12), c=.03)
    if d.has(.9):
        n = 5 if d.g < 1.6 else 8
        for i in range(n):
            for s in (1, -1): _box(d, (4.3 / n - .05, .16, .34), "steel", T(-2.15 + (i + .5) * 4.3 / n, s * 1.96, .19 + i % 2 * .02), c=.04)
        for i in range(n - 1):
            for s in (1, -1): _box(d, (.16, 3.7 / (n - 1) - .05, .34), "steel", T(s * 2.2, -1.85 + (i + .5) * 3.7 / (n - 1), .19 + i % 2 * .02), c=.04)
    if d.has(1.0):
        _box(d, (.95, .28, .22), "leather", T(1.0, -1.98, 1.0), c=.03)
        for i in range(4): d.ball((.14, .13, .14), "leaf", T(.66 + i * .23, -1.98, 1.16), 6, 4)
        if d.has(1.3):
            for i in range(4): d.ball((.06, .06, .06), "accent" if i % 2 else "gold", T(.68 + i * .23, -2.06, 1.27), 5, 4)

def nature(d):
    """A broad tree."""
    d.tube([(0, .36, .33), (.18, .27, .25), (.6, .21, .20, .02, 0), (1.1, .185, .18, .08, .02), (1.6, .18, .175, .08, .03), (2.2, .13, .13, .03, .03)] + ([] if d.has(.6) else [(3.0, .10, .10, 0, 0)]), "leather_dark", sides=7)
    if d.has(.7):
        for i in range(5): d.tube([(0, .05, .045), (.28, .09, .09), (.5, .14, .15)], "leather_dark", sides=5, rings=2, M=R(20 + i * 72, "Z") @ T(.56, 0, .05) @ R(-72, "Y"))
    if d.has(.6):
        for turn, tilt in ((10, 46), (130, 42), (250, 48)): d.tube([(-.1, .11, .11), (.7, .085, .085), (1.2, .055, .055)], "leather_dark", sides=5, rings=2, M=T(.03, .03, 1.85) @ R(turn, "Z") @ R(tilt, "Y"))
    crown = ((0, 0, 3.35, 1.15, 0), (1.0, .12, 2.85, .84, .33), (-.62, .78, 2.88, .82, .36), (-.55, -.80, 2.80, .80, .4), (.52, -.72, 3.15, .74, .5), (.42, .80, 3.25, .72, .65), (-.95, -.02, 3.3, .70, .8))
    for i, (x, y, z, s, need) in enumerate(crown):
        if not d.has(need): continue
        near = .68 if d.g < .6 else 1                       # few triangles make thin bundles, so they stand closer
        M = T(x * near, y * near, z) @ R(i * 51, "Z") @ R(i * 7 % 20 - 10, "X")
        if d.g < 1.5: d.tube([(-.54 * s, .56 * s, .52 * s), (-.18 * s, s, .94 * s), (.30 * s, .90 * s, .87 * s), (.68 * s, .40 * s, .38 * s)], "leaf", sides=7, M=M)
        else:                                               # with many triangles a crown is made of tufts, not of smooth balls
            d.m.loft([(-.5 * s, .5 * s, .48 * s), (-.1 * s, .92 * s, .88 * s), (.3 * s, .82 * s, .8 * s), (.62 * s, .35 * s, .33 * s)], "leaf", B, sides=8, M=M)
            n = round(9 * min(d.g, 4))
            for k in range(n):
                h = 1 - 1.55 * (k + .5) / n
                r = max(0, 1 - h * h) ** .5
                d.m.loft([(-.10 * s, .16 * s, .15 * s), (.05 * s, .24 * s, .22 * s), (.17 * s, .11 * s, .10 * s)], "leaf", B, sides=6, M=M @ R(k * 137.5, "Z") @ T(r * .84 * s, 0, h * .60 * s + .06 * s) @ R(min(80, 90 - h * 70), "Y"))
    if d.has(.9):
        for i in range(8 if d.g < 1.5 else 14):
            x, y, z, s, _ = crown[1 + i % 6]
            d.ball((.12, .12, .12), "accent", T(x, y, z - .08) @ R(i * 97, "Z") @ T(s * .92, 0, 0), 6, 4)
    if d.has(1.0): d.tube([(-.05, .13, .17), (.05, .12, .16)], "leather", sides=7, M=T(.07, -.17, 1.15) @ R(90, "X")); d.tube([(0, .07, .10), (.07, .06, .09)], "ink", sides=6, M=T(.07, -.18, 1.15) @ R(90, "X"))
    if d.has(1.2):
        for i in range(7): d.m.loft([(-.01, .06, .025), (.30, .008, .006)], "leaf", B, sides=4, M=R(i * 51 + 9, "Z") @ T(.31, 0, .03) @ R(18, "Y"))

def vehicle(d):
    """A small family car."""
    L = R(90, "X")                                          # draws from the back to the front
    # the lower body stops above the wheels, so the arches stay open
    d.tube([(-1.78, .68, .15, 0, .76), (-1.62, .80, .24, 0, .76), (-.5, .82, .22, 0, .81), (.6, .82, .21, 0, .80), (1.55, .78, .22, 0, .73), (1.76, .68, .15, 0, .71)], "accent", sides=8, p=4.5, M=L)
    _box(d, (1.50, 1.40, .42), "accent", T(0, .02, .50), c=.05)
    for y in (1.64, -1.64): _box(d, (1.44, .24, .30), "accent", T(0, y, .55), c=.03)
    _box(d, (1.0, 3.2, .20), "ink", T(0, 0, .42), c=.02)
    for y in (-1.08, 1.08): _box(d, (1.44, .10, .10), "ink", T(0, y, .34), c=.01)       # the axles
    # cabin: glass all around, a roof on posts
    d.tube([(.90, .70, 1.06, 0, .34), (1.36, .57, .66, 0, .36)], "glass", sides=8, p=6, rings=2)
    d.tube([(1.33, .62, .74, 0, .36), (1.42, .62, .74, 0, .36), (1.50, .50, .58, 0, .36)], "bone", sides=8, p=5)
    if d.has(.6):
        for s in (1, -1):
            for (y0, y1) in ((-.62, -.26), (.36, .36), (1.30, .98)):
                a, b = Matrix.Translation((s * .69, y0, .92)).translation, Matrix.Translation((s * .57, y1, 1.36)).translation
                v = b - a
                _box(d, (.07, .08, v.length + .08), "accent", Matrix.Translation((a + b) / 2) @ v.to_track_quat("Z", "Y").to_matrix().to_4x4(), c=.015)
    for s in (1, -1):
        for y in (-1.08, 1.08):
            W = T(s * .70, y, .34) @ R(90, "Y")
            d.tube([(-.10, .30, .30), (-.075, .34, .34), (.075, .34, .34), (.10, .30, .30)] if d.has(.8) else [(-.10, .34, .34), (.10, .34, .34)], "ink", sides=11, least=6, M=W, p=2)
            if d.has(.5): d.tube([(-.115, .21, .21), (.115, .21, .21)], "steel", sides=9, least=5, M=W, p=2)
            if d.has(1.0):
                for k in range(5): _box(d, (.05, .16, .04), "steel_dark", W @ R(k * 72, "Z") @ T(0, .11, s * .115), c=.01)
            if d.has(.8): d.ball((.055, .055, .055), "steel_dark", W @ T(0, 0, s * .115), 6, 4)
            if d.has(.7):                                   # arches
                n = 5 if d.g < 1.8 else 9
                for k in range(n):
                    a = -70 + 140 * k / (n - 1)
                    _box(d, (.10, .82 / n + .03, .06), "accent", T(s * .765, y, .34) @ R(a, "X") @ T(0, 0, .42), c=.015)
        if d.has(.5):
            d.tube([(-.08, .13, .13), (.04, .13, .13), (.07, .09, .09)] if d.has(.9) else [(-.08, .13, .13), (.06, .12, .12)], "bone", sides=8, M=T(s * .50, -1.76, .76) @ L)
        if d.has(.7): d.tube([(-.06, .15, .15), (.02, .15, .15)], "steel", sides=9, M=T(s * .50, -1.75, .76) @ L)
        if d.has(.6): _box(d, (.14, .10, .16), "gold", T(s * .56, 1.76, .80), c=.02)
        if d.has(.7): _box(d, (.10, .10, .11), "accent", T(s * .765, -.42, .98), c=.02)
        if d.has(.8): _box(d, (.03, .16, .035), "steel", T(s * .808, .26, .86), c=.008)
        if d.has(1.1):
            _box(d, (.03, 3.0, .035), "steel", T(s * .818, .0, .80), c=.008)
            for y in (-.42, .42): _box(d, (.02, .02, .50), "ink", T(s * .815, y, .66), c=.004)
        if d.has(1.3): d.ball((.03, .04, .04), "gold", T(s * .64, -1.76, .60), 6, 4)
    for y in (-1.80, 1.80):
        if d.has(.5): _box(d, (1.56, .12, .13), "steel", T(0, y, .49), c=.02)
        if d.has(.9): _box(d, (.40, .04, .12), "bone", T(0, y * 1.035, .48), c=.01)
    if d.has(.6): _box(d, (.56, .08, .17), "steel_dark", T(0, -1.77, .74), c=.02)
    if d.has(1.0):
        for i in range(3 if d.g < 1.8 else 5): _box(d, (.52, .04, .02), "steel", T(0, -1.82, .685 + i * (.055 if d.g < 1.8 else .028)), c=.004)
    if d.has(.95):                                          # luggage on the roof
        for x in (-.36, .36): _box(d, (.04, .95, .05), "steel", T(x, .36, 1.525), c=.01)
        for y in (.02, .36, .70): _box(d, (.80, .04, .05), "steel", T(0, y, 1.515), c=.01)
        _box(d, (.62, .42, .22), "leather", T(0, .16, 1.64), c=.03)
        d.tube([(-.36, .10, .10), (.36, .10, .10)], "cloth", sides=8, M=T(0, .56, 1.62) @ R(90, "Y"))
        for x in (-.18, .18):
            _box(d, (.05, .44, .23), "leather_dark", T(x, .16, 1.645), c=.01)
            if d.has(1.3): d.tube([(-.025, .107, .107), (.025, .107, .107)], "leather_dark", sides=8, M=T(x, .56, 1.62) @ R(90, "Y"))
    if d.has(1.6):
        for s in (1, -1): _box(d, (.03, .5, .02), "steel_dark", T(s * .22, -.66, .985) @ R(s * 30, "Z") @ R(-3, "X"), c=.006)

def prop(d):
    """A treasure chest."""
    n, low = (3, .06) if d.has(.7) else (1, .06 if d.has(.35) else 0)
    for i in range(n): _box(d, (.94, .58, (.48 - low) / n - (.012 if n > 1 else 0)), "wood" if i % 2 == 0 else "leather", T(0, 0, low + (i + .5) * (.48 - low) / n), c=.012)
    if d.has(.7): _box(d, (.90, .54, .40), "leather_dark", T(0, 0, .27))
    n = 5 if d.g < .8 else 7 if d.g < 1.6 else 11
    arc = lambda r: [(-cos(pi * k / (n - 1)) * r, sin(pi * k / (n - 1)) * r * .82) for k in range(n)]
    lid = T(0, 0, .48) @ R(90, "Z")
    d.m.prism(arc(.29), .94, "wood", B, lid)
    if d.has(.8):
        for k in range(n - 1):                              # one board per side of the arc
            (y0, z0), (y1, z1) = arc(.30)[k], arc(.30)[k + 1]
            _box(d, (.92, hypot(y1 - y0, z1 - z0) * .93, .03), "wood" if k % 2 else "leather", T(0, (y0 + y1) / 2, .48 + (z0 + z1) / 2) @ R(degrees(atan2(z1 - z0, y1 - y0)), "X"), c=.008)
    if d.has(.45):
        for x in ((-.44, .44) if d.g < .7 else (-.44, 0, .44)): d.m.prism(arc(.325), .10, "steel_dark", B, T(x, 0, 0) @ lid)
        for x in (-.44, .44):
            for y in (-.26, .26): _box(d, (.12, .12, .46), "steel_dark", T(x, y, .25), c=.015)
    if d.has(.65):
        for y in (-.295, .295): _box(d, (.98, .04, .06), "steel_dark", T(0, y, .46), c=.01)
        for x in (-.475, .475): _box(d, (.04, .56, .06), "steel_dark", T(x, 0, .46), c=.01)
    if d.has(.35):
        for x in (-.44, .44):
            for y in (-.26, .26): _box(d, (.15, .15, .07), "ink", T(x, y, .035), c=.015)
    _box(d, (.18, .07, .20), "gold", T(0, -.325, .46), c=.02)
    if d.has(.7): _box(d, (.045, .03, .08), "ink", T(0, -.365, .45), c=.006)
    if d.has(.9):
        for s in (1, -1):
            _box(d, (.05, .16, .07), "steel_dark", T(s * .48, 0, .34), c=.01)
            for a in (-60, 0, 60): _box(d, (.04, .13, .035), "gold", T(s * .50, 0, .36) @ R(a, "X") @ T(0, 0, -.105), c=.008)
    if d.has(1.0):                                          # rivets
        for x in (-.44, .44):
            for y in (-.325, .325):
                for z in (.14, .38) if d.g < 1.3 else (.14, .26, .38): d.ball((.017, .017, .017), "gold", T(x, y, z), 6, 4)
    if d.has(1.15):
        for x in (-.44, 0, .44):
            for a in (30, 65, 115, 150): d.ball((.017, .017, .017), "gold", T(x, -cos(pi * a / 180) * .325, .48 + sin(pi * a / 180) * .325 * .82), 6, 4)

LEVELS = {"building": BIG, "nature": SMALL, "vehicle": BIG, "prop": SMALL}
DRAW = {"building": building, "nature": nature, "vehicle": vehicle, "prop": prop}
