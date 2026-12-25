"""A finished character in the XYZ style: a tall knight with sword and shield."""
from agine.mesh import R, T
import parts

META = {"name": "Knight", "tags": ["knight", "soldier", "armor"], "weapon_type": "one_handed"}
BUILD = {"leg": .70, "shoulder_x": .275, "torso": .44, "arm": .57, "hip_x": .11}
FIT = {"arm_spread": 9}

def body(m, b):
    hz, cz, nz, k = b["hips_z"], b["chest_z"], b["neck_z"], b["knee_z"]
    # torso: cloth hips, breastplate, collar
    m.loft([(hz - .12, .165, .135, 0, 0, "hips"), (hz, .19, .15, 0, 0, "hips"), (hz + .10, .175, .14, 0, 0, {"hips": .4, "spine": .6}),
            (cz, .205, .165, 0, -.01, {"spine": .4, "chest": .6}), (cz + .13, .235, .18, 0, -.01, "chest"),
            (nz - .05, .19, .135, 0, 0, "chest"), (nz + .01, .12, .11, 0, 0, "chest")],
           ["cloth_navy", "cloth_navy", "steel_dark", "steel", "steel", "steel"], sides=10, p=2.4)
    m.loft([(nz - .03, .135, .13), (nz + .05, .125, .125)], "steel_dark", "chest")
    m.loft([(hz + .045, .20, .165), (hz + .10, .20, .165)], "leather_dark", "hips", sides=10, p=2.4)
    m.block((.08, .03, .075), "gold", "hips", T(0, -.172, hz + .072), c=.01)
    # tabard: skirt front and back follows the thighs, bib follows the chest
    def skirt(u, row):
        t = (0, .3, .7, .85)[row]
        left = min(1, max(0, .5 + u * .9))
        return {"hips": 1 - t, "thigh.L": t * left, "thigh.R": t * (1 - left)}
    for d in (-1, 1):
        m.panel([(hz + .06, .13, d * .185, d * .165), (hz - .08, .15, d * .195, d * .165), ((hz + k) / 2 - .02, .16, d * .195, d * .165),
                 (k + .05, .165, d * .19, d * .16)], "cloth_blue", skirt, trim="gold")
    bib = ["chest", "chest", {"chest": .6, "spine": .4}, {"spine": .6, "hips": .4}]
    m.panel([(nz - .07, .085, -.150, -.142), (cz + .13, .115, -.205, -.188), (cz, .115, -.192, -.176), (hz + .09, .11, -.172, -.158)],
            "cloth_blue", lambda u, row: bib[row])
    m.prism([(0, .062), (.045, 0), (0, -.062), (-.045, 0)], .02, "gold", "chest", T(0, -.212, cz + .115), bulge=.012)

    # open helmet over the shared head
    parts.head(m, b)
    h = nz
    m.loft([(h + .292, .215, .21), (h + .35, .213, .208), (h + .43, .165, .165), (h + .475, .075, .08)], ["steel_dark", "steel", "steel"], "head", p=2.5)
    m.block((.045, .035, .17), "steel_dark", "head", T(0, -.205, h + .285), c=.01, bot=(.7, .8))
    for s in (1, -1): m.block((.045, .32, .27), "steel", "head", T(s * .198, .015, h + .175), c=.015, bot=(.8, .8))
    m.block((.39, .06, .30), "steel", "head", T(0, .175, h + .17), c=.025, bot=(.85, 1))
    for y, z, a in ((0, .53, 12), (.075, .545, -28), (.145, .495, -62), (.195, .425, -92)):
        m.block((.06, .10, .16), "cloth_red", "head", T(0, y, h + z) @ R(a, "X"))

    for side in "LR":
        s = parts.side_of(side)
        x, sz, ez, wz = s * b["shoulder"][0], b["shoulder"][1], b["elbow_z"], b["wrist_z"]
        ua, fa = f"upper_arm.{side}", f"forearm.{side}"
        # sleeve bends at the elbow, armor plates follow one bone each
        m.loft([(ez - .05, .062, .066, 0, 0, fa), (ez, .066, .07, 0, 0, {ua: .5, fa: .5}), (ez + .05, .068, .072, 0, 0, ua),
                (sz, .085, .09, 0, 0, ua), (sz + .05, .05, .055, 0, 0, ua)], "cloth_navy", M=T(x, 0, 0))
        m.loft([(sz - .115, .112, .12), (sz - .06, .13, .135), (sz - .055, .112, .118), (sz + .02, .128, .13), (sz + .085, .085, .09), (sz + .11, .03, .035)],
               ["steel_dark", "steel_dark", "steel", "steel", "steel"], ua, M=T(x + s * .012, 0, 0))
        m.block((.12, .13, .085), "steel_dark", fa, T(x, .012, ez), c=.03)
        m.loft([(wz, .06, .064), (wz + .09, .078, .082), (ez - .05, .082, .086)], "steel", fa, M=T(x, 0, 0))
        m.loft([(wz - .02, .07, .074), (wz + .045, .092, .096)], "steel_dark", fa, M=T(x, 0, 0))
        parts.hand(m, b, side, "steel_dark")

        lx, t, sh = s * b["hip_x"], f"thigh.{side}", f"shin.{side}"
        parts.leg(m, b, side, "cloth_navy", width=.095)
        m.loft([(k + .09, .094, .102), (b["hip_z"] - .07, .113, .126)], "steel", t, M=T(lx + s * .004, 0, 0))
        m.block((.125, .10, .13), "steel_dark", sh, T(lx, -.052, k + .005), c=.03)
        parts.boot(m, b, side, "steel_dark", cuff="steel", height=.85)

G = R(90, "X")      # draw gear standing up, with the grip at z = 0; G lays it down to point forward

def weapon(m):
    m.loft([(-.11, .02, .02), (.085, .023, .023)], "leather_dark", "weapon", sides=6, M=G)
    m.block((.055, .055, .055), "gold", "weapon", G @ T(0, 0, -.13), c=.018)
    m.block((.05, .27, .045), "gold", "weapon", G @ T(0, 0, .10), c=.014)
    m.loft([(.11, .017, .05), (.70, .014, .042), (.84, .003, .004)], "steel", "weapon", sides=4, p=1.0, M=G)

def shield(m):
    F = R(90, "Z")  # draw the shield facing -Y; F turns it to face outward
    m.block((.08, .10, .05), "leather_dark", "shield", T(.10, 0, 0))                     # strap between forearm and shield
    outline = [(-.19, .20), (0, .25), (.19, .20), (.185, 0), (.11, -.21), (0, -.34), (-.11, -.21), (-.185, 0)]
    m.prism(outline, .035, "steel", "shield", T(.145, 0, 0) @ F)
    m.prism([(x * .86, z * .86) for x, z in outline], .03, "cloth_blue", "shield", T(.157, 0, 0) @ F, bulge=.045)
    m.prism([(0, .11), (.075, 0), (0, -.11), (-.075, 0)], .03, "gold", "shield", T(.19, 0, 0) @ F, bulge=.025)
