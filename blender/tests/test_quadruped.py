import statistics, unittest
import bpy
from mathutils import Vector
from support import reset
from agine import motion, quadruped

ANIMALS = {
    "wolf": dict(leg=.55, length=.72, hip_x=.12, neck=.22, neck_angle=35, head=.30, tail=.42, tail_angle=-25),
    "badger": dict(leg=.30, length=.80, hip_x=.16, neck=.10, neck_angle=5, head=.24, tail=.15, tail_angle=0),
    "boar": dict(leg=.45, length=1.05, hip_x=.20, neck=.12, neck_angle=10, head=.50, tail=.15, tail_angle=-55),
    "crocodile": dict(leg=.30, length=.95, hip_x=.20, neck=.10, neck_angle=0, head=.40, tail=.9, tail_angle=-10),
    "horse": dict(leg=.95, length=1.05, hip_x=.17, neck=.55, neck_angle=50, head=.48, tail=.5, tail_angle=-60),
    "foal": dict(leg=.95, length=.86, hip_x=.10, neck=.60, neck_angle=75, head=.30, tail=.2, tail_angle=40),
}
LEGS = [(f"{end}.{S}", s) for end in ("hand", "foot") for S, s in (("L", 1), ("R", -1))]

class Posed:
    def __init__(self, name, style=None, fit=None):
        reset()
        self.b = quadruped.measure(**ANIMALS[name])
        self.arm = quadruped.skeleton(self.b, "rig")
        quadruped.animate(self.arm, self.b, fit, style)
        self.rest = {x.name: x.matrix_local.copy() for x in self.arm.data.bones}

    def at(self, clip, frame):
        for t in self.arm.animation_data.nla_tracks: t.mute = t.name != clip
        bpy.context.scene.frame_set(frame)
        bpy.context.view_layer.update()
        return {p.name: p.matrix.copy() for p in self.arm.pose.bones}

    def sole(self, pose, bone, s):
        """Toe and heel of one paw."""
        y = self.b["front_paw" if bone.startswith("hand") else "back_paw"]
        return [pose[bone] @ self.rest[bone].inverted() @ Vector((s * self.b["hip_x"], y + d, 0)) for d in (-self.b["toe"], self.b["heel"])]

def same(a, b, tol): return all(abs(x - y) <= tol for n in a for ra, rb in zip(a[n], b[n]) for x, y in zip(ra, rb))

class QuadrupedTest(unittest.TestCase):
    def test_mistakes_in_build_are_explained(self):
        wolf = ANIMALS["wolf"]
        with self.assertRaisesRegex(ValueError, r"leg.*0\.3.*0\.95"): quadruped.measure(**wolf | {"leg": 3})
        with self.assertRaisesRegex(ValueError, "length.*leg"): quadruped.measure(**wolf | {"leg": .9, "length": .5})
        with self.assertRaisesRegex(ValueError, "length.*3.2"): quadruped.measure(**wolf | {"leg": .30, "length": 1.2})

    def test_has_the_four_clips_and_legs_never_overstretch(self):
        for name in ANIMALS:
            for style in (None, {"stride": 1.3, "bounce": 1.3, "lean": 1.3}):
                with self.subTest(name, style=style):
                    short = Posed(name, style).arm["leg_shortfall"].to_dict()
                    self.assertEqual(set(short), {"idle", "walk", "run", "attack_bite"})
                    self.assertLessEqual(max(short.values()), .001)

    def test_loops_close_and_clips_move(self):
        for name in ANIMALS:
            p = Posed(name)
            for clip, n in quadruped.CLIPS.items():
                with self.subTest(name, clip=clip):
                    self.assertTrue(same(p.at(clip, 0), p.at(clip, n), 1e-4))
                    self.assertFalse(same(p.at(clip, 0), p.at(clip, n // 3), 5e-3))

    def test_planted_paws_do_not_slide(self):
        for name in ANIMALS:
            p = Posed(name)
            for clip in ("walk", "run"):
                poses = [p.at(clip, f) for f in range(quadruped.CLIPS[clip] + 1)]
                for bone, s in LEGS:
                    with self.subTest(name, clip=clip, bone=bone):
                        track = [p.sole(pose, bone, s) for pose in poses]
                        slips = [abs((v.y - u.y) * motion.FPS - p.arm["speeds"][clip]) for a, c in zip(track, track[1:]) for u, v in zip(a, c) if u.z < .004 and v.z < .004]
                        self.assertGreater(len(slips), 2)
                        self.assertLessEqual(statistics.median(slips), .03)

    def test_paws_stay_above_the_floor(self):
        for name in ANIMALS:
            p = Posed(name)
            for clip, n in quadruped.CLIPS.items():
                for f in range(n + 1):
                    pose = p.at(clip, f)
                    for bone, s in LEGS:
                        self.assertGreater(min(v.z for v in p.sole(pose, bone, s)), -.005, f"{name} {clip} {f} {bone}")

    def test_the_bite_keeps_heavy_animals_off_the_floor(self):
        for name in ANIMALS:
            p = Posed(name); L, h = p.b["leg"], p.b["head"]
            chin = Vector((0, p.b["nose_y"], p.b["head_at"][1] - .3 * h))
            low = {}
            for f in range(quadruped.CLIPS["attack_bite"] + 1):
                pose = p.at("attack_bite", f)
                here = {"chin": (pose["head"] @ p.rest["head"].inverted() @ chin).z, **{f"elbow {S}": pose[f"forearm.{S}"].translation.z / L for S in "LR"}}
                for k, v in here.items(): low[k] = min(low.get(k, 9), v)
            with self.subTest(name):
                self.assertGreater(low["chin"], .03); self.assertGreater(min(low["elbow L"], low["elbow R"]), .20)

    def test_knees_bend_forward_and_elbows_back(self):
        p = Posed("wolf")
        for clip, n in quadruped.CLIPS.items():
            for f in range(0, n + 1, 3):
                pose = p.at(clip, f)
                def y(bone): return pose[bone].translation.y
                def off(a, j, c):       # how far the joint lies behind the line between the ends
                    A, J, C = (pose[k].translation for k in (a, j, c))
                    t = (J.z - A.z) / (C.z - A.z)
                    return J.y - (A.y + (C.y - A.y) * t)
                self.assertLess(off("thigh.L", "shin.L", "foot.L"), 0, f"{clip} {f}")
                self.assertGreater(off("upper_arm.L", "forearm.L", "hand.L"), 0, f"{clip} {f}")

    def test_the_bite_opens_the_mouth_and_goes_forward(self):
        p = Posed("wolf")
        heads = [p.at("attack_bite", f) for f in range(quadruped.CLIPS["attack_bite"] + 1)]
        self.assertLess(min(h["head"].translation.y for h in heads), heads[0]["head"].translation.y - .1)
        def gape(h): return (p.rest["head"].inverted() @ h["head"].inverted() @ h["jaw"] @ p.rest["jaw"].inverted() @ p.rest["head"]).to_quaternion().angle
        self.assertGreater(max(map(gape, heads)), .5)

    def test_unknown_settings_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "arm_spread"): Posed("wolf", fit={"arm_spread": 3})
