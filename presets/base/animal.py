"""A finished four-legged animal: a brown wolf with a dark back and a pale belly."""
from agine.mesh import R, T

META = {"name": "Wolf", "tags": ["wolf", "animal", "predator"], "body": "quadruped"}
BUILD = {"leg": .55, "length": .74, "hip_x": .125, "neck": .17, "neck_angle": 42, "head": .36, "tail": .44, "tail_angle": -38}

FRONT = R(90, "X")      # a loft turned by this runs from back to front: ring = (-y, half width, half height, x, z)

def body(m, b):
    f, k, z, L = b["front_y"], b["back_y"], b["spine_z"], b["leg"]
    fur, dark, pale, nose = "leather", "leather_dark", "cloth_cream", "ink"

    # trunk: rump, waist, deep chest. The waist blends from bone to bone, so it bends in the gallop
    trunk = [(-k - .05, .06, .07, 0, z - .02, "hips"), (-k + .02, .125, .13, 0, z - .03, "hips"), (-k * .45, .13, .125, 0, z - .025, {"hips": .5, "spine": .5}),
             (0, .135, .135, 0, z - .035, "spine"), (-f * .5, .16, .175, 0, z - .06, {"spine": .3, "chest": .7}), (-f - .03, .155, .18, 0, z - .055, "chest"), (-f + .06, .09, .11, 0, z - .02, "chest")]
    m.loft(trunk, fur, sides=10, p=2.3, M=FRONT)
    # dark saddle along the back, and shaggy fur below the chest
    m.loft([(-k - .045, .035, .02, 0, z + .025, "hips"), (-k + .02, .075, .04, 0, z + .075, "hips"), (-k * .45, .085, .045, 0, z + .075, {"hips": .5, "spine": .5}), (0, .09, .045, 0, z + .075, "spine"),
            (-f * .5, .11, .05, 0, z + .09, {"spine": .3, "chest": .7}), (-f, .09, .05, 0, z + .10, "chest")], dark, M=FRONT)
    m.loft([(-f * .3, .07, .04, 0, z - .19, "spine"), (-f * .8, .105, .06, 0, z - .21, "chest"), (-f + .05, .06, .05, 0, z - .13, "chest")], pale, M=FRONT)

    # neck: a loft that starts at the neck joint and points along the neck
    n = b["neck"]
    neck = T(0, *b["neck_at"]) @ R(90 - b["neck_angle"], "X")
    m.loft([(-.09, .125, .15, 0, 0, "chest"), (.02, .145, .165, 0, 0, {"chest": .5, "neck": .5}), (n * .55, .145, .155, 0, 0, "neck"), (n + .05, .09, .10, 0, 0, {"neck": .5, "head": .5})], fur, M=neck)

    # head: a big skull, a thick muzzle, and a jaw on its own bone that the bite opens
    hy, hz, h = *b["head_at"], b["head"]
    m.loft([(-hy - .09, .11, .11, 0, hz + .02), (-hy, .155, .145, 0, hz + .025), (-hy + h * .30, .15, .13, 0, hz + .015), (-hy + h * .46, .10, .085, 0, hz - .01)], fur, "head", p=2.7, M=FRONT)
    m.loft([(-hy + h * .36, .095, .075, 0, hz - .025), (-hy + h * .88, .07, .056, 0, hz - .03), (-hy + h, .045, .036, 0, hz - .022)], pale, "head", p=2.9, M=FRONT)
    m.block((.075, .06, .055), nose, "head", T(0, hy - h, hz + .008), c=.014)
    jy, jz = b["jaw_at"]
    m.loft([(-jy - .02, .075, .028, 0, jz - .018), (-hy + h * .6, .07, .028, 0, jz - .020), (-hy + h * .92, .045, .022, 0, jz - .012)], pale, "jaw", p=2.9, M=FRONT)
    for s in (1, -1):
        # eyes and brows sit on the front of the skull, beside the muzzle, and look ahead
        m.block((.045, .03, .055), nose, "head", T(s * .098, hy - h * .375, hz + .062) @ R(s * 28, "Z"), c=.008)
        m.block((.085, .045, .03), dark, "head", T(s * .092, hy - h * .365, hz + .105) @ R(s * 28, "Z") @ R(s * -14, "Y"), c=.008)
        m.block((.10, .055, .17), dark, "head", T(s * .095, hy + .01, hz + .205) @ R(s * 12, "Y"), c=.014, top=(.2, .5))
        m.block((.10, .15, .17), pale, "head", T(s * .125, hy - h * .04, hz - .045) @ R(s * 10, "Z"), c=.035, bot=(.35, .5))
        m.block((.018, .02, .04), "bone", "head", T(s * .046, hy - h * .86, hz - .085), c=.004, bot=(.35, .35))

    # tail: starts at the tail joint and points along the tail
    t = b["tail"]
    m.loft([(-.06, .04, .04, 0, 0, "hips"), (t * .05, .05, .05, 0, 0, {"hips": .4, "tail_1": .6}), (t * .33, .085, .085, 0, 0, {"tail_1": .5, "tail_2": .5}), (t * .66, .09, .09, 0, 0, {"tail_2": .5, "tail_3": .5}),
            (t, .02, .02, 0, 0, "tail_3")], [fur, fur, dark, pale], M=T(0, *b["tail_at"][0]) @ R(b["tail_angle"] - 90, "X"))

    for S, s in (("L", 1), ("R", -1)):
        x = s * b["hip_x"]
        # each leg is one loft through its joints, blended where it bends: ring = (z, half width, half depth, x, y)
        (ey, ez), (wy, wz) = b["elbow"], b["wrist"]
        up, low, paw = f"upper_arm.{S}", f"forearm.{S}", f"hand.{S}"
        m.loft([(.03, .046, .052, x, wy, paw), (wz, .046, .052, x, wy, {low: .5, paw: .5}), (wz + .06, .048, .055, x, wy + .012, low), (ez, .056, .070, x, ey - .01, {up: .5, low: .5}),
                (L - .06, .072, .105, x, f + .02, up), (L + .04, .045, .07, x * .85, f + .01, up)], [pale, pale, fur, fur, fur])
        (ny, nz), (ay, az) = b["knee"], b["hock"]
        up, low, foot = f"thigh.{S}", f"shin.{S}", f"foot.{S}"
        m.loft([(.03, .046, .050, x, b["back_paw"] - .01, foot), (az - .04, .044, .050, x, ay - .005, foot), (az, .046, .058, x, ay, {low: .5, foot: .5}), (az + .06, .048, .060, x, ay - .03, low),
                (nz, .062, .085, x, ny + .02, {up: .5, low: .5}), (L - .05, .080, .125, x, k - .02, up), (L + .05, .05, .08, x * .85, k - .01, up)], [pale, pale, fur, fur, fur, fur])
        # paws: the sole is flat at z = 0 and runs from the heel to the toe
        for y, bone in ((b["front_paw"], paw), (b["back_paw"], foot)):
            long = b["toe"] + b["heel"]
            m.block((.125, long, .075), pale, bone, T(x, y + (b["heel"] - b["toe"]) / 2, .035), c=.02, top=(.8, .75))
