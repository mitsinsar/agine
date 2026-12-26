"""A very wide, round innkeeper: huge belly under a cream apron, bald head with a grey fringe
and a big walrus mustache, rolled-up sleeves, and a knobbly wooden club for rowdy guests."""
import math
from agine.mesh import R, T
import parts

META = {"name": "Innkeeper", "tags": ["innkeeper", "fat", "tavern", "mustache", "apron", "club"], "weapon_type": "one_handed"}
BUILD = {"leg": .45, "shoulder_x": .40, "torso": .52, "arm": .54, "hip_x": .17}
FIT = {"arm_spread": 20, "stance_width": .03}


def body(m, b):
    hz, nz, k = b["hips_z"], b["neck_z"], b["knee_z"]
    L = nz - hz

    # --- round torso: the belly is the silhouette ---
    rings = [(hz - .15, .24, .20, 0, 0, "hips"),
             (hz - .05, .31, .28, 0, -.05, "hips"),
             (hz + .08, .34, .31, 0, -.08, {"hips": .5, "spine": .5}),
             (hz + L * .42, .33, .29, 0, -.07, "spine"),
             (hz + L * .68, .29, .23, 0, -.03, {"spine": .3, "chest": .7}),
             (nz - .04, .20, .15, 0, 0, "chest"),
             (nz + .02, .11, .10, 0, 0, "chest")]
    m.loft(rings, ["leather_dark"] + ["cloth_blue"] * 5, sides=12, p=2.3)

    def ring_at(z):
        for a, c in zip(rings, rings[1:]):
            if a[0] <= z <= c[0]:
                t = (z - a[0]) / (c[0] - a[0])
                return [a[i] + (c[i] - a[i]) * t for i in (1, 2, 4)]
        r = rings[0] if z < rings[0][0] else rings[-1]
        return [r[1], r[2], r[4]]

    def front(z, x=0.0):
        rx, ry, cy = ring_at(z)
        return cy - ry * math.sqrt(max(0.0, 1 - (x / rx) ** 2))

    # broad shoulder yoke so the arms join the body
    sz = b["shoulder"][1]
    m.loft([(sz - .11, .33, .20), (sz + .03, .31, .17), (sz + .08, .19, .13)], "cloth_blue", "chest", sides=10, p=2.4)

    # apron string around the belly's underside
    rx, ry, cy = ring_at(hz - .02)
    m.loft([(hz - .045, rx + .012, ry + .012, 0, cy), (hz + .005, rx + .012, ry + .012, 0, cy)], "cloth_cream", "hips", sides=12, p=2.3)

    # cream apron draped over the belly, hanging to the knees
    za = [hz + L * .64, hz + L * .52, hz + L * .40, hz + L * .28, hz + .08, hz - .01, hz - .08]
    hws = [.13, .18, .22, .245, .26, .26, .25]
    wts = ["chest", {"chest": .7, "spine": .3}, {"spine": .7, "chest": .3}, "spine",
           {"hips": .5, "spine": .5}, "hips", "hips"]
    def apron_w(u, row):
        if row < len(wts): return wts[row]
        left = min(1, max(0, .5 + u * .9))
        return {"hips": .35, "thigh.L": .65 * left, "thigh.R": .65 * (1 - left)}
    rows = [(z, hw, front(z) - .022, front(z, hw * .97) - .02) for z, hw in zip(za, hws)]
    rows.append((k + .08, .26, front(hz - .08) + .02, front(hz - .08, .25) + .03))
    m.panel(rows, "cloth_cream", apron_w, cols=7)
    # apron pocket
    m.block((.20, .03, .10), "cloth_cream", "hips", T(-.02, front(hz - .02) - .04, hz - .02) @ R(-8, "X"), c=.012)

    # red neckerchief: the small accent
    m.loft([(nz - .045, .16, .14, 0, -.005), (nz + .015, .135, .12, 0, -.005)], "cloth_red", "chest", sides=10)
    m.prism([(-.075, 0), (.075, 0), (0, -.11)], .03, "cloth_red", "chest", T(0, front(nz - .05) - .005, nz - .02), bulge=.012)

    # --- head: bald, grey fringe, walrus mustache ---
    parts.head(m, b, brow="hair_grey")
    h = nz
    for s in (1, -1):
        m.block((.06, .23, .13), "hair_grey", "head", T(s * .178, .035, h + .245), c=.02, top=(.8, .9))
        m.block((.10, .055, .065), "hair_grey", "head", T(s * .095, -.165, h + .118) @ R(s * -28, "Y"), c=.018)
        m.block((.07, .05, .07), "hair_grey", "head", T(s * .155, -.15, h + .08), c=.018)
    m.block((.32, .06, .13), "hair_grey", "head", T(0, .162, h + .245), c=.025, bot=(.9, 1))
    m.block((.15, .055, .055), "hair_grey", "head", T(0, -.19, h + .135), c=.018)

    # --- arms: blue sleeves rolled to the elbow, thick bare forearms ---
    for side in "LR":
        s = parts.side_of(side)
        x, ez, wz = s * b["shoulder"][0], b["elbow_z"], b["wrist_z"]
        ua, fa = f"upper_arm.{side}", f"forearm.{side}"
        m.loft([(ez + .03, .085, .09, 0, 0, {ua: .6, fa: .4}), (sz - .02, .10, .105, 0, 0, ua),
                (sz + .06, .095, .10, 0, 0, ua), (sz + .11, .05, .055, 0, 0, ua)], "cloth_blue", M=T(x, 0, 0))
        m.loft([(ez + .02, .105, .11), (ez + .085, .108, .113)], "cloth_blue", ua, M=T(x, 0, 0))   # rolled cuff
        m.loft([(wz - .01, .068, .072, 0, 0, fa), (ez - .04, .082, .088, 0, 0, fa),
                (ez + .01, .08, .085, 0, 0, {ua: .5, fa: .5}), (ez + .05, .075, .08, 0, 0, ua)], "skin", M=T(x, 0, 0))
        parts.hand(m, b, side, "skin")

        parts.leg(m, b, side, "leather_dark", width=.115)
        parts.boot(m, b, side, "leather", cuff="leather_dark", height=.55)


G = R(90, "X")      # gear drawn upright, grip at z = 0


def weapon(m):
    # knobbly wooden club with a leather grip and iron studs
    m.loft([(-.10, .028, .028), (.11, .03, .03)], "leather_dark", "weapon", sides=6, M=G)
    m.block((.065, .065, .05), "wood", "weapon", G @ T(0, 0, -.115), c=.018)
    m.loft([(.10, .032, .032), (.32, .045, .045), (.52, .07, .07), (.66, .08, .08), (.74, .055, .055)], "wood", "weapon", sides=8, M=G)
    m.loft([(.40, .058, .058), (.45, .06, .06)], "steel_dark", "weapon", sides=8, M=G)
    for a in (0, 120, 240):
        m.block((.045, .045, .045), "steel_dark", "weapon", G @ R(a, "Z") @ T(.075, 0, .60), c=.012)
