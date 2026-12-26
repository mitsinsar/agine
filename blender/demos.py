"""Makes the demo models that the page shows beside the triangle slider: one per kind and level, each modeled for its number.

blender -b --factory-startup -P blender/demos.py -- <out dir> [kind ...]
"""
import json, math, os, sys
import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine.mesh import Model, R, T
from agine.palette import Palette
import demos_world as world

ROLES = {"skin": "E0A177", "hair": "6B4630", "steel": "A9B4C2", "steel_dark": "66727F", "gold": "E2AE45", "leather": "8A5230", "leather_dark": "55321F",
         "cloth": "2F5D9B", "cloth_dark": "24395E", "accent": "B63A32", "wood": "9A6A3C", "fur": "8D8A86", "fur_light": "CFC8BA", "bone": "E6DFCB", "ink": "231F26"}
METALS = ("steel", "steel_dark", "gold")
BIG = (500, 1000, 2000, 3500, 5000, 8000, 12000, 20000)
SMALL = (50, 100, 200, 400, 800, 1500, 3000, 5000)
LEVELS = {"humanoid": BIG, "quadruped": BIG, "weapon": SMALL, "shield": SMALL, "item": SMALL} | world.LEVELS
B = "hips"                                              # demos have no skeleton, but every shape needs a name

class Pen:
    """Draws the same model with rounder bodies the larger `f` is, and with more details the larger `g` is."""
    def __init__(self, m, f, g): self.m, self.f, self.g = m, f, g
    def has(self, from_g): return self.g >= from_g

    def tube(self, keys, color, sides=8, p=2.2, M=None, rings=None, least=4):
        """A smooth body through the key rings (z, rx, ry[, cx, cy])."""
        keys = [tuple(k) + (0, 0) if len(k) == 3 else tuple(k) for k in keys]
        n = max(2, round((rings or len(keys)) * self.f))
        if n < len(keys) and self.f > .55: n = len(keys)
        out = []
        for i in range(n):
            at = i / (n - 1) * (len(keys) - 1)
            k = min(int(at), len(keys) - 2)
            u = at - k
            a, b, c, d = keys[max(k - 1, 0)], keys[k], keys[k + 1], keys[min(k + 2, len(keys) - 1)]
            ring = [y + .5 * u * (z - x + u * (2 * x - 5 * y + 4 * z - w + u * (3 * (y - z) + w - x))) for x, y, z, w in zip(a, b, c, d)]
            lo, hi = sorted((b[0], c[0]))
            out.append((min(hi, max(lo, ring[0])), max(.002, ring[1]), max(.002, ring[2]), ring[3], ring[4]))
        s = max(least, round(sides * self.f))
        self.m.loft(out, color, B, sides=s, p=p if s > 5 else max(p, 3), M=M)

    def box(self, size, color, M, c=.02, top=(1, 1), bot=(1, 1)):
        x, y, z = (v / 2 for v in size)
        if self.g < .9:
            self.m.loft([(-z, x * bot[0], y * bot[1]), (z, x * top[0], y * top[1])], color, B, sides=4, p=60, M=M)
        elif self.g < 1.7: self.m.block(size, color, B, M, c=c, top=top, bot=bot)
        else:
            c = min(c, x * .8, y * .8, z * .8)
            def ring(h, inset, s): return (h, x * s[0] - inset, y * s[1] - inset)
            self.tube([ring(-z, c, bot), ring(-z + c * .3, c * .3, bot), ring(c - z, 0, bot), ring(z - c, 0, top), ring(z - c * .3, c * .3, top), ring(z, c, top)], color, sides=8, p=5, M=M, rings=4)

    def ball(self, r, color, M, sides=8, rings=5):
        rx, ry, rz = r
        n = max(3, round(rings * self.f))
        self.m.loft([(-rz * math.cos(math.pi * (i + .35) / (n - .3)), max(.002, rx * math.sin(math.pi * (i + .35) / (n - .3))), max(.002, ry * math.sin(math.pi * (i + .35) / (n - .3)))) for i in range(n)],
                    color, B, sides=max(4, round(sides * self.f)), p=2.2, M=M)

def humanoid(d):
    """A knight with an open helmet, tabard, sword and shield."""
    d.tube([(.70, .17, .135), (.80, .195, .155), (.92, .18, .145), (1.02, .20, .16), (1.14, .235, .18), (1.22, .20, .15), (1.27, .11, .11)], "steel", sides=9, p=2.5)
    d.tube([(.62, .21, .175), (.76, .20, .165), (.88, .195, .16)], "cloth", sides=9, p=2.5)
    d.box((.22, .03, .34), "cloth", T(0, -.178, 1.03), c=.012)
    d.tube([(.855, .205, .172), (.91, .203, .17)], "leather_dark", sides=9, p=2.5)
    # head
    z = 1.26
    d.tube([(z - .04, .085, .085), (z + .06, .085, .085)], "skin", sides=7)
    d.tube([(z + .02, .11, .105, 0, -.015), (z + .08, .16, .15, 0, -.01), (z + .19, .185, .175), (z + .30, .18, .175), (z + .36, .12, .12)], "skin", sides=9, p=2.6)
    d.tube([(z + .27, .212, .208), (z + .34, .212, .208), (z + .43, .16, .16), (z + .48, .05, .05)], "steel", sides=9, p=2.4)
    d.box((.38, .07, .30), "steel", T(0, .165, z + .17), c=.03)
    for s in (1, -1):
        d.box((.045, .05, .062), "ink", T(s * .07, -.155, z + .20), c=.008)
        if d.has(.62): d.box((.045, .30, .25), "steel", T(s * .195, .02, z + .18), c=.015, bot=(.8, .8))
        if d.has(.75): d.box((.085, .03, .026), "hair", T(s * .077, -.176, z + .255) @ R(s * 9, "Y"), c=.007)
    if d.has(.5): d.box((.05, .08, .075), "skin", T(0, -.172, z + .145), c=.012, top=(.6, .5))
    if d.has(.7): d.box((.05, .05, .15), "steel_dark", T(0, -.195, z + .30), c=.012, bot=(.7, .8))
    for i, (y, h, a) in enumerate(((0, .53, 12), (.085, .54, -30), (.16, .47, -66), (.205, .38, -95))):
        if i in (0, 1) or d.has(.8): d.box((.06, .11, .17), "accent", T(0, y, z + h) @ R(a, "X"), c=.015)
    for s in (1, -1):
        arm = T(s * .245, 0, 1.17) @ R(-s * 9, "Y")
        d.tube([(-.30, .066, .07), (-.12, .075, .08), (0, .08, .085)], "cloth_dark", sides=7, M=arm)
        d.tube([(-.13, .115, .12), (-.03, .135, .14), (.05, .11, .115), (.10, .03, .035)], "steel", sides=8, M=arm)
        d.tube([(-.55, .06, .064), (-.43, .075, .08), (-.29, .085, .088)], "steel", sides=7, M=arm)
        if d.has(.7): d.box((.12, .13, .085), "steel_dark", arm @ T(0, 0, -.29), c=.03)
        if d.has(.85): d.tube([(-.57, .07, .074), (-.51, .092, .096)], "steel_dark", sides=8, M=arm)
        d.box((.105, .125, .13), "steel_dark", arm @ T(0, -.005, -.60), c=.025)
        if d.has(.9): d.box((.045, .05, .07), "steel_dark", arm @ T(-s * .055, -.055, -.59), c=.012)
        if d.has(2.2):                                      # fingers
            for i in range(4): d.box((.10, .036, .034), "steel", arm @ T(s * .012, -.048 + i * .034, -.645), c=.012)
        x = s * .115
        d.tube([(.40, .088, .095, x, 0), (.56, .098, .105, x, 0), (.74, .10, .115, x * .95, 0)], "cloth_dark", sides=7)
        d.tube([(.14, .078, .086, x, 0), (.28, .098, .104, x, .006), (.42, .092, .098, x, 0)], "steel", sides=7)
        if d.has(.65): d.box((.125, .10, .13), "steel_dark", T(x, -.055, .42), c=.03)
        if d.has(.8): d.tube([(.31, .108, .114, x, 0), (.36, .115, .12, x, 0)], "steel_dark", sides=8)
        sole = .02 if d.has(.6) else 0
        d.box((.155, .31, .135 - sole), "steel_dark", T(x, -.055, .0675 + sole / 2), c=.03, top=(.85, .8))
        if sole: d.box((.17, .325, .036), "ink", T(x, -.0545, .018), c=.008)
    if d.has(.7): d.m.prism([(0, .062), (.045, 0), (0, -.062), (-.045, 0)], .02, "gold", B, T(0, -.198, 1.08), bulge=.012)
    if d.has(.6): d.box((.08, .03, .075), "gold", T(0, -.178, .882), c=.01)
    if d.has(1.5):                                          # rivets
        for s in (1, -1):
            for i in range(5): d.ball((.013, .013, .013), "gold", T(s * .218, .10 - i * .045, 1.26 + .052 + .0), 5, 3)
            for h in (.80, .72): d.ball((.014, .014, .014), "gold", T(s * .06, -.172, h), 5, 3)
    if d.has(1.9):
        for i in range(7): d.box((.05, .022, .10), "cloth_dark", T(-.15 + i * .05, -.172 + abs(i - 3) * .006, .655), c=.008)
    sword(d, T(-.34, -.02, .58) @ R(74, "X"), .82)
    face(d, T(.375, -.02, .80) @ R(80, "Z"), .82)

def sword(d, M, k=1, alone=False):
    S = Matrix.Scale(k, 4)
    M = M @ S
    m, f = d.m, d.f
    d.tube([(-.13, .02, .02), (-.02, .025, .025), (.09, .021, .021)], "leather_dark", sides=6, M=M)
    if d.has(.5) or not alone: d.box((.05, .27, .045) if not alone else (.27, .05, .045), "gold", M @ T(0, 0, .10), c=.014)
    else: m.loft([(.085, .12, .02), (.115, .12, .02)], "gold", B, sides=4, p=60, M=M)
    turn = M if not alone else M @ R(90, "Z")
    n = max(2, round(5 * f)) if f > .8 else 2
    keys = [(.11 + .61 * i / (n - 1), .016 - .003 * i / (n - 1), .05 - .010 * i / (n - 1)) for i in range(n)] + [(.84, .003, .004)]
    m.loft(keys, "steel", B, sides=4 if f < 1.4 else 8, p=1.0 if f < 1.4 else 1.25, M=turn)
    if d.has(.4): d.ball((.034, .034, .034), "gold", M @ T(0, 0, -.145), 6, 4)
    if alone and d.has(.95):
        for i in range(max(3, round(6 * min(f, 2.2)))): d.tube([(-.004, .029, .029), (.006, .029, .029)], "leather", sides=7, M=M @ T(0, 0, -.095 + i * .16 / max(3, round(6 * min(f, 2.2)))))
    if alone and d.has(.8):
        for s in (1, -1): d.ball((.03, .032, .032), "gold", M @ T(s * .135, 0, .10), 6, 4)
    if alone and d.has(1.2): d.ball((.02, .034, .02), "accent", M @ T(0, 0, .10), 6, 4)
    if alone and d.has(1.0): m.loft([(.12, .020, .012), (.55, .017, .008), (.62, .002, .002)], "steel_dark", B, sides=4, p=1.0, M=turn)

def face(d, M, k=1, alone=False):
    """A heater shield that faces -Y."""
    M = M @ Matrix.Scale(k, 4)
    half = [(0, .27), (.10, .245), (.20, .235), (.20, .06), (.165, -.09), (.095, -.23), (0, -.35)]
    if d.f < .42: half = [half[i] for i in (0, 2, 6)]
    elif d.f < .5: half = [half[i] for i in (0, 2, 4, 6)]
    elif d.f < .8: half = [half[i] for i in (0, 2, 3, 4, 6)]
    elif d.f > 1.3:
        n = min(26, round(7 * d.f))
        def at(t):
            t *= len(half) - 1; i = min(int(t), len(half) - 2); u = t - i
            return tuple(a + (b - a) * u for a, b in zip(half[i], half[i + 1]))
        half = [at(i / n) for i in range(n + 1)]
    outline = [(-x, z) for x, z in half[1:-1]][::-1] + half
    d.m.prism(outline, .04, "steel", B, M @ T(0, -.145, 0))
    if alone or d.has(.6): d.m.prism([(x * .84, z * .84) for x, z in outline], .03, "cloth", B, M @ T(0, -.16, 0), bulge=.045)
    d.box((.10, .15, .06), "leather_dark", M @ T(0, -.075, 0), c=.015)
    if d.has(.8): d.m.prism([(0, .11), (.075, 0), (0, -.11), (-.075, 0)], .03, "gold", B, M @ T(0, -.20, 0), bulge=.025)
    if alone and d.has(1.1):
        for x, z in outline[::max(1, len(outline) // 14)]: d.ball((.013, .013, .013), "gold", M @ T(x * .92, -.165, z * .92), 5, 3)
    if alone and d.has(.9):
        d.tube([(-.20, .03, .012), (.20, .03, .012)], "leather", sides=6, M=M @ T(0, -.112, .1) @ R(90, "Y"))
    if alone and d.has(1.5): d.box((.024, .02, .50), "gold", M @ T(0, -.186, -.03), c=.006)
    if alone and d.has(1.5): d.box((.30, .02, .024), "gold", M @ T(0, -.188, .0), c=.006)

def quadruped(d):
    """A wolf."""
    L = T(0, 0, .56) @ R(90, "X")                           # draws along the body: up in the loft is forward
    d.tube([(-.46, .06, .07, 0, .04), (-.38, .125, .14, 0, .02), (-.20, .13, .14, 0, .01), (0, .15, .165), (.22, .175, .20, 0, .015), (.36, .15, .175, 0, .05), (.44, .10, .12, 0, .09)], "fur", sides=9, M=L)
    d.tube([(.24, .165, .18, 0, .06), (.40, .15, .155, 0, .14), (.54, .11, .115, 0, .24)], "fur", sides=9, M=L)
    H = T(0, -.56, .84) @ R(90, "X")
    d.tube([(-.10, .09, .09), (0, .13, .125), (.10, .125, .115), (.16, .09, .085)], "fur", sides=9, M=H)
    d.tube([(.10, .075, .062, 0, -.035), (.22, .058, .05, 0, -.045), (.32, .042, .036, 0, -.05)], "fur_light", sides=7, M=H)
    d.box((.05, .04, .04), "ink", H @ T(0, -.025, .325), c=.01)
    if d.has(.6): d.tube([(.08, .055, .022, 0, -.095), (.27, .035, .016, 0, -.09)], "fur_light", sides=6, M=H)
    for s in (1, -1):
        d.box((.05, .06, .036), "ink", T(s * .086, -.655, .885), c=.01)
        d.m.loft([(0, .05, .025), (.14, .006, .006)], "fur", B, sides=4, p=2, M=T(s * .075, -.52, .935) @ R(s * 10, "Y"))
        if d.has(.9): d.m.loft([(0, .028, .012), (.095, .004, .004)], "ink", B, sides=4, p=2, M=T(s * .075, -.535, .94) @ R(s * 10, "Y"))
        if d.has(1.1): d.m.loft([(-.05, .003, .003), (0, .011, .011)], "bone", B, sides=5, M=T(s * .034, -.845, .80))
        for y, front in ((-.27, True), (.30, False)):
            x = s * .10
            keys = [(.05, .036, .042, x, y - .02), (.24, .04, .046, x, y + (.0 if front else .055)), (.38, .055, .065, x, y + (.02 if front else .0)), (.60, .075, .11 if front else .125, x * .9, y)]
            d.tube(keys, "fur", sides=6)
            d.box((.095, .15, .07), "fur_light", T(x, y - .05, .036), c=.02, top=(.85, .7))
            if d.has(1.0):
                for i in (-1, 0, 1): d.box((.022, .035, .022), "ink", T(x + i * .028, y - .127, .02), c=.006)
    d.tube([(0, .05, .05), (.14, .078, .078), (.30, .075, .075), (.44, .012, .012)], "fur", sides=7, M=T(0, .43, .60) @ R(-125, "X"))
    if d.has(.5):
        rows = max(4, round(6 * min(d.g, 2.4)))
        for i in range(rows):                               # mane
            u = i / (rows - 1)
            y, z = -.46 + u * .44, .90 - u * .135
            d.box((.07, .12, .13), "ink" if i % 2 else "fur", T(0, y, z - .035) @ R(-38, "X"), c=.02, top=(.4, .4))
    tail = T(0, .43, .60) @ R(-125, "X")
    if d.has(.8): d.tube([(.27, .079, .079), (.36, .062, .062), (.455, .008, .008)], "fur_light", sides=7, M=tail)
    if d.has(1.4):
        n = round(7 * min(d.g, 2.5))
        for i in range(n):                                  # a lower ridge down the back
            u = i / (n - 1)
            d.box((.05, .09, .07), "ink", T(0, -.02 + u * .38, .735 - u * .012) @ R(-50, "X"), c=.015, top=(.4, .4))
    if d.has(1.7):
        for s in (1, -1):                                   # cheeks
            for i in range(4): d.m.loft([(-.075, .004, .004), (0, .034, .020)], "fur_light", B, sides=6, M=T(s * .118, -.60 + i * .035, .80 + i * .012) @ R(s * 12, "Y"))

def weapon(d): sword(d, Matrix.Identity(4), 1, True)
def shield(d): face(d, Matrix.Identity(4), 1, True)

def item(d):
    """A potion bottle."""
    d.tube([(0, .05, .05), (.012, .072, .072), (.06, .095, .095), (.11, .088, .088), (.15, .045, .045), (.175, .032, .032)], "accent", sides=8, rings=6)
    d.tube([(.165, .033, .033), (.215, .031, .031)], "fur_light", sides=8)
    d.tube([(.205, .026, .026), (.25, .029, .029)], "wood", sides=7)
    if d.has(.7): d.tube([(.158, .043, .043), (.180, .043, .043)], "leather_dark", sides=8)
    if d.has(.9): d.tube([(.21, .038, .038), (.224, .038, .038)], "fur_light", sides=9)
    if d.has(1.1): d.box((.075, .02, .06), "bone", T(0, -.088, .075), c=.008)
    if d.has(1.3): d.m.prism([(0, .02), (.014, 0), (0, -.02), (-.014, 0)], .012, "ink", B, T(0, -.10, .075))
    if d.has(1.2):
        for i in range(3): d.tube([(-.003, .046, .046), (.004, .046, .046)], "leather", sides=9, M=T(0, 0, .162 + i * .006))
    if d.has(1.5): d.ball((.016, .012, .02), "gold", T(.0, -.047, .15), 6, 4)

DRAW = {"humanoid": humanoid, "quadruped": quadruped, "weapon": weapon, "shield": shield, "item": item} | world.DRAW

def _count(m): return sum(len(f) - 2 for f, _, _ in m.faces)

def roles(kind): return ROLES | world.ROLES if kind in world.DRAW else ROLES

def draw(kind, limit):
    """The most detailed drawing that stays within the limit."""
    best = None
    for ratio in (1, .9, 1.1, .8, 1.25, .7, 1.4, .6, 1.7, .5, 2.1, 2.6):           # details against roundness
        for i in range(240):
            f = .3 * 1.0171 ** i
            m = Model(Palette(roles(kind), METALS))
            DRAW[kind](Pen(m, f, f * ratio))
            n = _count(m)
            if n <= limit and (not best or n > _count(best)): best = m
            if n > limit * 1.4: break
        if best and _count(best) >= limit * .94: break
    if not best: raise ValueError(f"no {kind} fits {limit} triangles")
    return best

def build(kind, limit):
    m = draw(kind, limit)
    low = min(p.z for p in m.points)
    if kind in ("weapon", "shield"): m.points = [p - Vector((0, 0, low)) for p in m.points]
    return m.to_object("demo")

def main(out, kinds):
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, "list.json")
    found = json.load(open(path)) if os.path.exists(path) else {}
    found["roles"] = ROLES | world.ROLES
    for kind in kinds:
        found[kind] = []
        for level in LEVELS[kind]:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            ob = build(kind, level)
            ob.data.calc_loop_triangles()
            found[kind].append({"level": level, "triangles": len(ob.data.loop_triangles)})
            bpy.ops.export_scene.gltf(filepath=os.path.join(out, f"{kind}-{level}.glb"), export_format="GLB", export_yup=True, export_normals=False, export_animations=False)
    with open(path, "w") as f: json.dump(found, f, indent=1)

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:]
    main(args[0], args[1:] or list(LEVELS))
