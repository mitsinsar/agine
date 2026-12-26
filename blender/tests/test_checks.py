import json, unittest
import bpy
from mathutils import Matrix, Vector
from test_build import EXAMPLE, PRESET, SIMPLE, JobCase
from agine import checks

P = json.load(open(PRESET + "/preset.json"))
def rig(): return bpy.data.objects["rig"]
def body(): return bpy.data.objects["body"]

def group_points(name): 
    ob = body(); i = ob.vertex_groups[name].index
    return [v for v in ob.data.vertices if any(g.group == i and g.weight > .9 for g in v.groups)]

def replace_in_all_keys(bone, change):
    """Edit the baked location keys of a bone in every clip."""
    for action in bpy.data.actions:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for fc in bag.fcurves:
                        if fc.data_path == f'pose.bones["{bone}"].location': change(action.name, fc)

def sink_feet():
    for side in "LR":
        for v in group_points(f"foot.{side}"): v.co.z -= .03
def double_walk_speed():
    s = rig()["speeds"].to_dict(); s["walk"] *= 2; rig()["speeds"] = s
def short_legs():
    s = rig()["leg_shortfall"].to_dict(); s["run"] = .1; rig()["leg_shortfall"] = s
def unweight():
    for g in body().vertex_groups: g.remove([0])
def move_uv(): body().data.uv_layers[0].uv[0].vector = (.5 / 17 + .02, .5)
def delete_run(): rig().animation_data.nla_tracks.remove(rig().animation_data.nla_tracks["run"])

HELD = 'def weapon(m): m.loft([(-.1, .02, .02), (.8, .02, .02)], "wood", "weapon", sides=6, M=R(90, "X"))\n'

class TargetTest(JobCase):
    def test_too_few_triangles_for_the_chosen_number_is_a_warning(self):
        self.build(EXAMPLE)
        scene = bpy.context.scene
        def used(target): return next((c for c in checks.run_checks(scene, 20000, P["palette"], target) if c["id"] == "triangles_used"), None)
        self.assertIsNone(used(None))
        few, enough = used(20000), used(4000)
        self.assertEqual((few["ok"], few["warn_only"], enough["ok"]), (False, True, True))
        self.assertIn("20000", few["detail"])

class InsideTest(unittest.TestCase):
    def test_depth_near_sharp_corners(self):
        # a thin wedge: beside its tip the nearest face can point either way
        pts = [Vector(p) for p in ((0, 0, 0), (1, .05, 0), (1, -.05, 0), (0, 0, 1), (1, .05, 1), (1, -.05, 1))]
        tree = checks.BVHTree.FromPolygons(pts, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (0, 2, 5, 3), (1, 4, 5, 2)])
        for p in ((-.2, .001, .5), (-.2, -.03, .5), (-.2, .03, .5), (-.05, 0, 1.1), (.5, .06, .5), (1.1, 0, .5)):
            self.assertEqual(checks._inside(tree, p), 0, p)
        self.assertAlmostEqual(checks._inside(tree, (.9, 0, .5)), .045, places=2)

class ChecksTest(JobCase):
    def run_checks(self, budget=5000):
        bpy.context.view_layer.update()
        return {c["id"]: c for c in checks.run_checks(bpy.context.scene, budget, P["palette"])}
    def failed(self, results): return {i for i, c in results.items() if not c["ok"] and not c["warn_only"]}

    def test_example_passes_every_check(self):
        self.build(EXAMPLE); r = self.run_checks()
        self.assertEqual(self.failed(r), set(), {i: r[i]["detail"] for i in self.failed(r)})
        self.assertEqual(set(r), {"floor", "slide", "leg_reach", "gear_body", "loose_parts", "weights", "palette", "triangles", "clips", "cloth_legs", "gear_floor"})
        self.assertTrue(r["cloth_legs"]["warn_only"])

    def test_floating_block_is_loose(self):
        self.build(EXAMPLE + '\n_b = body\ndef body(m, b):\n    _b(m, b)\n    m.block((.1, .1, .1), "gold", "head", T(0, 0, b["neck_z"] + .85))\n')
        r = self.run_checks(); self.assertEqual(self.failed(r), {"loose_parts"}); self.assertIn("head", r["loose_parts"]["detail"])

    def test_an_arm_with_a_gap_at_the_shoulder_is_one_problem(self):
        gap = 'T(-(b["shoulder"][0] + .30), 0, 0)'
        arm = f"""
    m.loft([(b["elbow_z"] - .02, .05, .05), (b["shoulder"][1], .06, .06)], "skin", "upper_arm.R", M={gap})
    m.loft([(b["wrist_z"], .05, .05), (b["elbow_z"], .05, .05)], "skin", "forearm.R", M={gap})
"""
        self.build(SIMPLE.replace("parts.head(m, b)", "parts.head(m, b)" + arm))
        r = self.run_checks()["loose_parts"]
        self.assertEqual(r["value"], 1, r["detail"])
        self.assertRegex(r["detail"], r"2 shapes that hold together \(forearm\.R, upper_arm\.R\) are \d+\.\d cm from \w+, closest near \(")

    def test_a_loose_arm_is_measured_to_the_torso_not_the_nearer_leg(self):
        extra = """
    parts.leg(m, b, "R", "wood")
    m.loft([(b["hip_z"], .05, .05), (b["shoulder"][1], .05, .05)], "skin", "upper_arm.R", M=T(-(b["hip_x"] + .20), 0, 0))
"""
        self.build(SIMPLE.replace("parts.head(m, b)", "parts.head(m, b)" + extra).replace('.15, .12)', '.06, .12)').replace('.2, .13)', '.08, .13)'))
        self.assertRegex(self.run_checks()["loose_parts"]["detail"], r"\(upper_arm\.R\) is \d+\.\d cm from chest")

    def test_floating_gear_piece_is_loose(self):
        self.build(EXAMPLE + '\n_w = weapon\ndef weapon(m):\n    _w(m)\n    m.block((.05, .05, .05), "gold", "weapon", T(0, -1.0, 0))\n')
        self.assertIn("weapon", self.run_checks()["loose_parts"]["detail"])

    def test_too_many_triangles(self):
        self.build(EXAMPLE); r = self.run_checks(budget=1000)
        self.assertEqual(self.failed(r), {"triangles"}); self.assertGreater(r["triangles"]["value"], 3000)

    def test_weapon_through_head(self):
        self.build(EXAMPLE.replace("def weapon(m):", 'def weapon(m):\n    m.block((.9, .9, .9), "steel", "weapon", T(.3, -.6, .1))'))
        r = self.run_checks(); self.assertIn("gear_body", self.failed(r)); self.assertRegex(r["gear_body"]["detail"], r"weapon is \d+\.\d cm inside \w+")
        self.assertTrue(r["gear_body"]["frames"])

    def test_thin_blade_through_thigh_is_caught(self):
        self.build(SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", 'parts.head(m, b)\n    parts.leg(m, b, "R", "wood")')
                   + 'def weapon(m): m.loft([(-.6, .012, .012), (.6, .012, .012)], "steel", "weapon", sides=4, M=T(.17, 0, .12) @ R(90, "X"))\n')
        d = self.run_checks()["gear_body"]; self.assertFalse(d["ok"]); self.assertRegex(d["detail"], r"(thigh|shin)\.R")

    def test_holding_hand_is_exempt(self):
        src = SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", 'parts.head(m, b)\n    parts.hand(m, b, "R")') + HELD
        self.build(src); self.assertTrue(self.run_checks()["gear_body"]["ok"])

    def one_piece_arm(self, side, x):
        return f"""
    m.loft([(b["wrist_z"] - .07, .05, .05, 0, 0, "forearm.{side}"), (b["elbow_z"], .05, .05, 0, 0, {{"upper_arm.{side}": .5, "forearm.{side}": .5}}),
            (b["elbow_z"] + .08, .05, .05, 0, 0, "upper_arm.{side}"), (b["elbow_z"] + .16, .05, .05, 0, 0, "upper_arm.{side}"), (b["shoulder"][1], .05, .05, 0, 0, "upper_arm.{side}")], "skin", "upper_arm.{side}", M=T({x} * b["shoulder"][0], 0, 0))
"""

    def test_an_arm_drawn_as_one_shape_may_hold_the_weapon(self):
        src = SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", "parts.head(m, b)" + self.one_piece_arm("R", -1))
        self.build(src + 'def weapon(m): m.loft([(-.1, .03, .03), (.5, .02, .02)], "wood", "weapon", M=R(90, "X"))\n')
        d = self.run_checks()["gear_body"]; self.assertTrue(d["ok"], d["detail"])

    def test_an_arm_drawn_as_one_shape_may_carry_the_shield(self):
        self.build(SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", "parts.head(m, b)" + self.one_piece_arm("L", 1))
                   + 'def weapon(m): m.block((.04, .04, .04), "wood", "weapon")\ndef shield(m):\n    m.block((.10, .10, .05), "leather", "shield", T(.06, 0, 0))\n    m.block((.03, .2, .2), "wood", "shield", T(.13, 0, 0))\n')
        d = self.run_checks()["gear_body"]; self.assertTrue(d["ok"], d["detail"])

    def test_a_blade_through_a_one_piece_arm_is_still_caught(self):
        src = SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", "parts.head(m, b)" + self.one_piece_arm("R", -1))
        self.build(src + 'def weapon(m): m.loft([(-.1, .02, .02), (.5, .02, .02)], "wood", "weapon", M=T(0, 0, -.1))\n')
        self.assertRegex(self.run_checks()["gear_body"]["detail"], r"inside (forearm|upper_arm)\.R")

    def test_long_handle_through_the_forearm_is_caught(self):
        src = SIMPLE.replace("unarmed", "one_handed").replace("parts.head(m, b)", 'parts.head(m, b)\n    m.loft([(b["wrist_z"], .06, .06), (b["elbow_z"], .07, .07)], "skin", "forearm.R", M=T(-b["shoulder"][0], 0, 0))')
        self.build(src + 'def weapon(m): m.loft([(-.1, .02, .02), (.5, .02, .02)], "wood", "weapon", M=T(0, 0, -.1))\n')
        self.assertIn("forearm.R", self.run_checks()["gear_body"]["detail"])

    def test_contact_says_which_part_of_the_weapon_and_where_on_the_body(self):
        src = SIMPLE.replace("unarmed", "heavy").replace('.15, .12)', '.15, .34)').replace('.2, .13)', '.2, .34)')
        self.build(src + 'def weapon(m):\n    m.loft([(-.25, .02, .02), (.6, .02, .02)], "wood", "weapon", M=T(0, 0, 0) @ R(90, "X"))\n')
        d = self.run_checks()["gear_body"]["detail"]
        self.assertRegex(d, r"weapon is \d+\.\d cm inside chest in attack_heavy frame \d+: its point \d+ cm (above|below) the grip meets the body near \(-?\d\.\d\d, -0\.3\d, \d\.\d\d\)")

    def test_every_body_part_hit_is_listed(self):
        self.build(EXAMPLE.replace("def weapon(m):", 'def weapon(m):\n    m.block((.9, .9, .9), "steel", "weapon", T(.3, -.6, .1))'))
        self.assertGreaterEqual(self.run_checks()["gear_body"]["detail"].count("weapon is"), 3)

    def test_floating_feet_are_caught(self):
        for lift in (.03, .08):
            with self.subTest(lift):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                self.build(EXAMPLE)
                me = bpy.data.objects["body"].data; feet = {g.index for g in bpy.data.objects["body"].vertex_groups if g.name == "foot.L"}
                for v in me.vertices:
                    if any(g.group in feet for g in v.groups): v.co.z += lift
                r = self.run_checks()
                self.assertFalse(r["floor"]["ok"]); self.assertRegex(r["floor"]["detail"], rf"left foot floats {lift * 100:.1f} cm above the floor")

    def test_weapon_through_the_floor_is_caught(self):
        src = SIMPLE.replace("unarmed", "one_handed") + 'FIT = {"carry_angle": -40}\ndef weapon(m): m.loft([(-.1, .02, .02), (1.3, .02, .02)], "steel", "weapon", M=R(90, "X"))\n'
        self.build(src); r = self.run_checks()
        self.assertFalse(r["gear_floor"]["ok"]); self.assertRegex(r["gear_floor"]["detail"], r"weapon goes \d+\.\d cm below the floor in (walk|run) frame \d+: its point \d+ cm above the grip")

    def test_a_limb_through_the_middle_of_a_flat_face_is_caught(self):
        # no edge of the plate and no corner of the arm is inside the other
        arm = """
    m.loft([(b["wrist_z"] - .3, .05, .05), (b["shoulder"][1] + .1, .05, .05)], "skin", "forearm.L", M=T(b["shoulder"][0] + .15, 0, 0))
"""
        self.build(SIMPLE.replace("parts.head(m, b)", "parts.head(m, b)" + arm) + 'def shield(m): m.block((.5, .5, .1), "wood", "shield")\n')
        c = checks.Character(bpy.context.scene)
        limb = next(p for p in c.parts if p.bone == "forearm.L"); tree = limb.tree()
        self.assertGreater(max(checks._inside(tree, p) for part in c.gear_parts["shield"] for p in part.samples()), .03)

    def test_character_without_gear_passes(self):
        self.build(SIMPLE); r = self.run_checks(); self.assertTrue(r["gear_body"]["ok"]); self.assertEqual(r["gear_body"]["value"], 0)

    def test_shield_without_weapon_is_checked(self):
        self.build(SIMPLE + 'def shield(m): m.block((.5, .3, .4), "wood", "shield", T(-.2, 0, 0))\n')
        self.assertIn("shield", self.run_checks()["gear_body"]["detail"])
