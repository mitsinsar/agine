import unittest
from mathutils import Vector
from test_motion import BUILDS, Posed, same
from agine import motion
from agine.rig import PALM

def palm(p, pose, S):
    x = p.b["shoulder"][0] * (1 if S == "L" else -1)
    return p.point(pose, f"hand.{S}", (x, 0, p.b["wrist_z"] - PALM))

def weapon_axis(p, pose):
    a = p.rest["weapon"].translation
    return (p.point(pose, "weapon", a + Vector((0, -1, 0))) - p.point(pose, "weapon", a)).normalized()

class AttackTest(unittest.TestCase):
    def test_all_seven_clips_exist(self):
        p = Posed("average")
        self.assertEqual({t.name: t.strips[0].action_frame_end for t in p.arm.animation_data.nla_tracks},
                         dict(idle=60, walk=32, run=20, attack_one_handed=42, attack_heavy=54, attack_bow=60, attack_unarmed=36))
        self.assertEqual(motion.ATTACK_FOR, {k: f"attack_{k}" for k in ("one_handed", "heavy", "bow", "unarmed")})

    def test_attacks_start_and_end_in_the_same_pose(self):
        for name in BUILDS:
            p = Posed(name)
            for clip in motion.ATTACK_FOR.values():
                with self.subTest(name, clip=clip):
                    self.assertTrue(same(p.at(clip, 0), p.at(clip, motion.CLIPS[clip]), 1e-4))

    def test_heavy_attack_keeps_both_hands_on_the_grip(self):
        for name in BUILDS:
            p = Posed(name)
            for f in range(55):
                pose = p.at("attack_heavy", f)
                axis, d = weapon_axis(p, pose), palm(p, pose, "L") - palm(p, pose, "R")
                along = d.dot(axis)
                self.assertLess((d - axis * along).length, .03, f"{name} frame {f}")
                self.assertTrue(.15 <= abs(along) <= .40, f"{name} frame {f}: {along:.2f}")

    def test_a_long_heavy_weapon_stops_at_the_ground(self):
        blade = [Vector((x, y, 0)) for x in (-.08, .08) for y in (.24, 0, -1.3)]       # grip at 0, business end toward -y
        for name in BUILDS:
            free = Posed(name); usual = {f: free.at("attack_heavy", f) for f in (0, 22)}
            p = Posed(name, weapon=blade)
            for f in range(55):
                pose = p.at("attack_heavy", f)
                grip = p.rest["weapon"].translation
                low = min(p.point(pose, "weapon", grip + v).z for v in blade)
                self.assertGreater(low, -.005, f"{name} frame {f}")
                axis, d = weapon_axis(p, pose), palm(p, pose, "L") - palm(p, pose, "R")
                self.assertLess((d - axis * d.dot(axis)).length, .03, f"{name} frame {f}")
                if f in usual: self.assertTrue(same(pose, usual[f], 1e-4), "only the low part of the swing changes")

    def test_heavy_weapon_comes_down_in_front(self):
        p = Posed("average")
        tip = lambda f: (lambda pose: palm(p, pose, "R") + weapon_axis(p, pose) * .6)(p.at("attack_heavy", f))
        high, low = max((tip(f) for f in range(55)), key=lambda v: v.z), min((tip(f) for f in range(55)), key=lambda v: v.z)
        self.assertGreater(high.z, p.b["neck_z"] + .3)
        self.assertLess(low.z, p.b["hip_z"]); self.assertLess(low.y, -.5)

    def test_bow_hand_draws_back(self):
        for name in BUILDS:
            p = Posed(name)
            gap = [(palm(p, q, "L") - palm(p, q, "R")).length for q in (p.at("attack_bow", f) for f in range(61))]
            self.assertGreaterEqual(max(gap) - gap[0], .6 * p.b["arm"], name)

    def test_bow_stands_upright_and_aims_forward_at_full_draw(self):
        for name in BUILDS:
            p = Posed(name)
            pose = max((p.at("attack_bow", f) for f in range(61)), key=lambda q: (palm(p, q, "L") - palm(p, q, "R")).length)
            self.assertGreater(abs(weapon_axis(p, pose).z), .9, name)
            self.assertLess((palm(p, pose, "R") - palm(p, pose, "L")).normalized().y, -.9, name)

    def test_punch_reaches_forward(self):
        for name in BUILDS:
            p = Posed(name)
            y = [palm(p, p.at("attack_unarmed", f), "R").y for f in range(37)]
            self.assertLess(min(y), y[0] - .35 * p.b["arm"], name)

    def test_fit_never_moves_the_attachment(self):
        seen = []
        for name in BUILDS:
            for fit in (None, {"arm_spread": 25, "grip_angle": 30, "carry_angle": -40, "stance_width": .08}):
                p = Posed(name, fit)
                for clip in ("walk", "attack_heavy", "attack_bow"):
                    pose = p.at(clip, 7)
                    seen.append(pose["hand.R"].inverted() @ pose["weapon"])
        for m in seen[1:]:
            self.assertTrue(all(abs(x - y) < 1e-4 for a, b in zip(seen[0], m) for x, y in zip(a, b)))

    def test_fit_changes_the_pose(self):
        for key, value, clip, bone in (("arm_spread", 25, "walk", "forearm.L"), ("grip_angle", 30, "attack_one_handed", "weapon"),
                                       ("carry_angle", 40, "run", "weapon"), ("stance_width", .08, "idle", "foot.L")):
            with self.subTest(key):
                a, b = Posed("average").at(clip, 5)[bone], Posed("average", {key: value}).at(clip, 5)[bone]
                self.assertFalse(same({"x": a}, {"x": b}, 1e-2))

    def test_bad_fit_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "wingspan.*arm_spread"): Posed("average", {"wingspan": 1})
        with self.assertRaisesRegex(ValueError, "arm_spread.*25"): Posed("average", {"arm_spread": 60})
