"""Shared parts of the XYZ style. Everyone uses these, which is what makes the cast look related."""
from agine.mesh import R, T
from agine.rig import PALM

def side_of(side): return 1 if side == "L" else -1

def head(m, b, skin="skin", brow="leather_dark", face=True):
    """Neck, head, ears and face. Same size for everyone. The face looks toward -Y.
    The head spans about z+0.01 to z+0.42 above b["neck_z"], 0.185 to each side, 0.18 front and back."""
    z = b["neck_z"]
    dark = "skin_dark" if skin == "skin" else skin
    m.loft([(z - .05, .085, .085), (z + .05, .085, .085)], dark, "neck")
    m.loft([(z + .01, .10, .10, 0, -.02), (z + .06, .155, .15, 0, -.015), (z + .17, .185, .175), (z + .29, .185, .18),
            (z + .38, .15, .15), (z + .425, .08, .085)], skin, "head", p=2.7)
    for s in (1, -1):
        m.block((.035, .06, .085), dark, "head", T(s * .188, .01, z + .20), c=.012)
        if face:
            m.block((.042, .02, .062), "ink", "head", T(s * .075, -.172, z + .215), c=.008)
            m.block((.082, .03, .026), brow, "head", T(s * .077, -.176, z + .272) @ R(s * 9, "Y"), c=.007)
    if face: m.block((.05, .06, .075), dark, "head", T(0, -.188, z + .17), c=.012, top=(.6, .5))

def hand(m, b, side, color="skin"):
    """A fist closed around a grip that runs front to back. Looks complete with or without a weapon."""
    s = side_of(side)
    x, z = s * b["shoulder"][0], b["wrist_z"] - PALM
    m.block((.105, .125, .13), color, f"hand.{side}", T(x, -.005, z + .005), c=.025)
    m.block((.045, .05, .07), color, f"hand.{side}", T(x - s * .055, -.055, z + .015), c=.012)

def leg(m, b, side, cloth, width=.10):
    """Trouser leg from the hip to just above the ankle."""
    s = side_of(side)
    x, k, h, a = s * b["hip_x"], b["knee_z"], b["hip_z"], b["ankle"]
    t, sh = f"thigh.{side}", f"shin.{side}"
    m.loft([(a + .02, width * .75, width * .82, x, 0, sh), (k - .06, width * .86, width * .92, x, 0, sh),
            (k, width * .9, width * .96, x, 0, {t: .5, sh: .5}), (k + .06, width * .92, width * .98, x, 0, t),
            (h - .05, width, width * 1.1, x, 0, {t: .8, "hips": .2}), (h + .05, width * .95, width * 1.1, x * .85, 0, "hips")], cloth)

def boot(m, b, side, color, cuff=None, height=.6):
    """Chunky boot. height: how far up the shin, 0 to 1. cuff: color of a folded top."""
    s = side_of(side)
    x, a = s * b["hip_x"], b["ankle"]
    top = a + .05 + (b["knee_z"] - a - .07) * height
    sh, f = f"shin.{side}", f"foot.{side}"
    m.loft([(a - .03, .076, .086, x, 0, {sh: .4, f: .6}), (a + .05, .08, .087, x, 0, sh), (top, .104, .112, x, 0, sh)], color)
    if cuff: m.loft([(top - .03, .112, .12, x, 0), (top + .02, .117, .125, x, 0)], cuff, sh)
    m.block((.155, .31, .11), color, f, T(x, -.053, .075), c=.03, top=(.85, .80))
    m.block((.17, .325, .035), "ink", f, T(x, -.0525, .0175), c=.008)
