import statistics, unittest
import bpy
from mathutils import Vector
from support import reset
from agine import motion
from agine.rig import measure, skeleton

BUILDS = {"wide": (.40, .40, .46, .55, .17), "average": (.60, .28, .44, .56, .11), "thin": (.80, .20, .46, .62, .09)}

class Posed:
    """An animated skeleton that can be asked where things are at a frame."""
    def __init__(self, build, fit=None, style=None, weapon=None):
        reset()
        self.b = measure(*(BUILDS[build] if isinstance(build, str) else build))
        self.arm = skeleton(self.b, "rig")
        motion.animate(self.arm, self.b, fit, style, weapon)
        self.rest = {x.name: x.matrix_local.copy() for x in self.arm.data.bones}

    def at(self, clip, frame):
        for t in self.arm.animation_data.nla_tracks: t.mute = t.name != clip
        bpy.context.scene.frame_set(frame)
        bpy.context.view_layer.update()
        return {p.name: p.matrix.copy() for p in self.arm.pose.bones}

    def point(self, pose, bone, rest_point):
        return pose[bone] @ self.rest[bone].inverted() @ Vector(rest_point)

def same(a, b, tol):
    return all(abs(x - y) <= tol for n in a for ra, rb in zip(a[n], b[n]) for x, y in zip(ra, rb))

class MotionTest(unittest.TestCase):
    def test_measurements_stack_up(self):
        b = measure(*BUILDS["average"])
        self.assertLess(b["ankle"], b["knee_z"]); self.assertLess(b["hips_z"], b["spine_z"])
        self.assertLess(b["chest_z"], b["neck_z"]); self.assertLess(b["wrist_z"], b["elbow_z"])

    def test_out_of_range_build_is_explained(self):
        with self.assertRaisesRegex(ValueError, r"leg.*0\.35.*0\.85"): measure(2, .28, .44, .56, .11)

    def test_shoulders_too_wide_for_the_arms_is_explained(self):
        with self.assertRaisesRegex(ValueError, "shoulder_x.*arm"): measure(.6, .42, .44, .42, .11)

    def test_legs_never_overstretch(self):
        for name in BUILDS:
            for style in (None, {"stride": 1.3, "bounce": 1.3, "lean": 1.3}):
                with self.subTest(name, style=style):
                    short = Posed(name, style=style).arm["leg_shortfall"].to_dict()
                    self.assertEqual(set(short), set(motion.CLIPS))
                    self.assertLessEqual(max(short.values()), .001)

    def test_loops_close(self):
        for name in BUILDS:
            p = Posed(name)
            for clip in ("idle", "walk", "run"):
                with self.subTest(name, clip=clip):
                    self.assertTrue(same(p.at(clip, 0), p.at(clip, motion.CLIPS[clip]), 1e-4))

    def test_clips_actually_move(self):
        p = Posed("average")
        for clip, n in motion.CLIPS.items():
            with self.subTest(clip): self.assertFalse(same(p.at(clip, 0), p.at(clip, n // 3), 5e-3))

    def test_clips_still_play_after_the_scene_was_evaluated(self):
        # Blender drops the time dependency when every track is muted at first evaluation
        p = Posed("average")
        reset_tracks = [t.mute for t in p.arm.animation_data.nla_tracks]
        bpy.context.view_layer.update()
        self.assertEqual(reset_tracks.count(False), 1)
        self.assertFalse(same(p.at("run", 0), p.at("run", 5), 5e-3))

    def test_planted_feet_do_not_slide(self):
        for name in BUILDS:
            p = Posed(name)
            for clip in ("walk", "run"):
                with self.subTest(name, clip=clip):
                    speed, slips, x = p.arm["speeds"][clip], [], p.b["hip_x"]
                    track = []
                    for f in range(motion.CLIPS[clip] + 1):
                        pose = p.at(clip, f)
                        track.append([p.point(pose, "foot.L", (x, y, 0)) for y in (-.215, .11)])
                    for a, c in zip(track, track[1:]):
                        slips += [abs((v.y - u.y) * 30 - speed) for u, v in zip(a, c) if u.z < .004 and v.z < .004]
                    self.assertGreater(len(slips), 4)
                    self.assertLessEqual(statistics.median(slips), .03)

    def test_feet_stay_above_the_floor(self):
        for name in BUILDS:
            p = Posed(name)
            for clip, n in motion.CLIPS.items():
                for f in range(0, n + 1, 2):
                    pose = p.at(clip, f)
                    for S, s in (("L", 1), ("R", -1)):
                        for y in (-.215, .11):
                            z = p.point(pose, f"foot.{S}", (s * p.b["hip_x"], y, 0)).z
                            self.assertGreater(z, -.005, f"{name} {clip} {f}")

    def test_unknown_style_setting_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "swagger"): Posed("average", style={"swagger": 1})
        with self.assertRaisesRegex(ValueError, "stride"): Posed("average", style={"stride": 2})
