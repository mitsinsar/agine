import json, os
import bpy
import numpy as np
from mathutils import Vector
from test_build import PRESET, ROOT, JobCase
import build, build_item
from agine import world

def example(kind): return open(os.path.join(ROOT, "presets", "base", "world", f"{kind}.py")).read()
HEAD = "from agine.mesh import R, T\n"
CART = HEAD + '''META = {"name": "Cart", "tags": ["cart"], "kind": "vehicle", "wheels": 2}
def item(m):
    m.block((1.0, 1.6, .5), "wood", "item", T(0, 0, .75))
    m.loft([(-.7, .05, .05), (.7, .05, .05)], "ink", "item", M=T(0, 0, .5) @ R(90, "Y"))
    for s, side in ((1, "left"), (-1, "right")):
        with m.part(f"wheel_{side}", at=(s * .65, 0, .5), move="roll"):
            m.loft([(-.05, .5, .5), (.05, .5, .5)], "wood", "item", sides=12, M=R(90, "Y"))
'''
SHED = HEAD + '''META = {"name": "Shed", "tags": ["shed"], "kind": "building"}
def item(m):
    m.block((3, 2.4, 2.6), "wood", "item", T(0, 0, 1.3))
    with m.part("door", at=(-.5, -1.23, .05), move="open", angle=-100):
        m.block((1, .08, 2), "leather", "item", T(.5, 0, 1))
'''
ROCK = HEAD + '''META = {"name": "Rock", "tags": ["rock"], "kind": "nature"}
def item(m): m.loft([(0, .6, .5), (.3, .7, .6), (.7, .3, .3)], "steel_dark", "item", sides=7)
'''

class WorldCase(JobCase):
    def make(self, source, **more):
        """Builds, and runs the checks alone, without the pictures."""
        bpy.ops.wm.read_factory_settings(use_empty=True)
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
        build_item.build(self.job, PRESET)
        self.ob, self.meta = bpy.data.objects["item"], json.loads(bpy.context.scene["agine_meta"])
        preset = {**json.load(open(os.path.join(PRESET, "preset.json"))), **more}
        return {c["id"]: c["detail"] for c in world.run_checks(self.ob, self.meta, preset) if not c["ok"]}

class WorldTest(WorldCase):
    def message(self, source):
        with self.assertRaises(build.CharacterError) as c: self.make(source)
        return c.exception.info

    def test_a_car_has_wheels_of_its_own_that_roll_forward(self):
        self.assertEqual(self.make(CART), {})
        wheels = world.movers(self.ob)
        self.assertEqual([w.name for w in wheels], ["wheel_left", "wheel_right"])
        for w in wheels:
            self.assertEqual(w.parent, self.ob)
            np.testing.assert_allclose(w.location, (.65 if w.name == "wheel_left" else -.65, 0, .5), atol=1e-6)
            self.assertLess(np.abs(np.mean([v.co for v in w.data.vertices], 0)).max(), 1e-5)             # drawn around its own origin
            self.assertEqual([t.name for t in w.animation_data.nla_tracks], ["drive"])
        self.assertEqual(self.meta["clips"], {"drive": 60}); self.assertAlmostEqual(self.meta["drive"], 2 * np.pi * .49, delta=.05)
        self.assertEqual((self.meta["held"], self.meta["wheels"]), (False, 2))
        # the front is -Y, so the top of a wheel moves to -Y
        world.pose(self.ob)("drive", 5)
        top = wheels[0].rotation_euler.to_matrix() @ Vector((0, 0, .5))
        self.assertLess(top.y, -.1)
        world.pose(self.ob)("", 0)
        self.assertEqual(tuple(wheels[0].rotation_euler), (0, 0, 0))

    def test_every_wheel_turns_a_whole_number_of_times(self):
        self.make(CART.replace("(s * .65, 0, .5)", "(s * .65, 0, .5 if s > 0 else .3)").replace("(-.05, .5, .5), (.05, .5, .5)", "(-.05, .5 if s > 0 else .3, .5 if s > 0 else .3), (.05, .5 if s > 0 else .3, .5 if s > 0 else .3)"))
        clips, speed = world.plan(self.ob, "vehicle")
        last, angles = clips["drive"]
        for name, r in (("wheel_left", .5), ("wheel_right", .3)):
            turns = angles[name](last) / 360
            self.assertAlmostEqual(turns, round(turns), delta=1e-9)
            self.assertAlmostEqual(turns * 2 * np.pi * r / (last / 30) / speed, 1, delta=.08)

    def test_a_door_opens_once_and_a_rock_is_one_piece(self):
        self.assertEqual(self.make(SHED), {})
        _, angles = world.plan(self.ob, "building")[0]["open"]
        self.assertEqual((angles["door"](0), angles["door"](30)), (0, -100))
        self.assertEqual(self.make(ROCK), {})
        self.assertEqual((self.meta["moving"], self.meta["clips"], len(self.ob.children)), ([], {}, 0))

    def test_mistakes_are_explained(self):
        for change, words in (
            (('"wheels": 2', '"wheels": 4'), "4, but 2 parts"), ((', "wheels": 2', ""), "number of wheels"), (("roll", "fly"), "no move.*roll, spin, open"),
            (('move="roll"', 'move="roll", axis="Y"'), "turns about X"), (('f"wheel_{side}"', '"Wheel 1"'), "lowercase"), (('f"wheel_{side}"', '"wheel"'), 'two parts called "wheel"'),
            (('f"wheel_{side}"', '"weapon"'), 'cannot be called "weapon"'), (("m.loft([(-.05", "[].append([(-.05"), None),
        ): self.assertRegex(self.message(CART.replace(*change))["message"], words or "append|shapes")
        self.assertRegex(self.message(CART.replace('"kind": "vehicle", "wheels": 2', '"kind": "nature"'))["message"], "parts of a nature can only sway")
        self.assertRegex(self.message(SHED.replace("-100", "300"))["message"], "from 20 to 170")
        self.assertRegex(self.message(SHED.replace('m.block((3, 2.4, 2.6), "wood", "item", T(0, 0, 1.3))', "pass"))["message"], "stand still")
        info = self.message(SHED.replace('move="open"', 'move="opn"')); self.assertEqual(info["line"], 5)
        sword = open(os.path.join(ROOT, "presets", "base", "item.py")).read() + '\n    with m.part("gem", at=(0, 0, 0), move="spin"): m.block((.05, .05, .05), "gold", "item")\n'
        self.assertRegex(self.message(sword)["message"], "weapon has no moving parts")

    def test_broken_ones_fail_the_right_check(self):
        self.assertRegex(self.make(CART.replace("(s * .65, 0, .5)", "(s * .65, 0, .7)"))["wheels"], "hangs above")
        self.assertRegex(self.make(CART.replace("sides=12", "sides=5"))["wheels"], "not round.*at least 10 sides")
        self.assertRegex(self.make(CART.replace('M=R(90, "Y"))\n', 'M=T(0, .1, 0) @ R(90, "Y"))\n'))["wheels"], "not round about its axle")
        self.assertIn("moving_parts", self.make(SHED.replace("-100", "100")))
        self.assertRegex(self.make(SHED.replace("-100", "100"))["moving_parts"], "angle=-100")
        self.assertRegex(self.make(SHED.replace("T(.5, 0, 1))", "T(0, 0, 1))"))["moving_parts"], "about its middle")
        self.assertRegex(self.make(SHED.replace('move="open", angle=-100', 'move="spin"'))["moving_parts"], "does not turn about its middle")
        self.assertIn("base", self.make(ROCK.replace("(0, .6, .5)", "(.1, .6, .5)"))); self.assertIn("base", self.make(ROCK.replace("(0, .6, .5)", "(-.1, .6, .5)")))
        self.assertIn("base", self.make(SHED.replace("T(0, 0, 1.3)", "T(1, 0, 1.3)")))
        self.assertIn("size", self.make(ROCK.replace("sides=7", 'sides=7, M=T(0, 0, 0) @ R(0, "X")').replace("(.7, .3, .3)", "(40, .3, .3)")))
        self.assertIn("loose_parts", self.make(SHED.replace("-1.23, .05", "-1.4, .05")))
        self.assertIn("triangles", self.make(CART, triangle_budget=60)); self.assertIn("triangles_used", self.make(CART, triangle_target=5000))

    def test_a_tree_may_lean(self):
        tree = HEAD + 'META = {"name": "Palm", "tags": ["palm"], "kind": "nature"}\ndef item(m):\n    m.loft([(0, .2, .2), (3, .12, .12, 1.4, 0)], "wood", "item")\n    m.loft([(2.8, 1, 1, 1.5, 0), (3.1, .3, .3, 1.5, 0)], "goblin_green", "item")\n'
        self.assertEqual(self.make(tree), {})
        lamp = HEAD + 'META = {"name": "Lamp", "tags": ["lamp"], "kind": "prop"}\ndef item(m):\n    m.loft([(0, .15, .15), (3, .06, .06)], "ink", "item")\n    m.block((1.4, .1, .1), "ink", "item", T(.65, 0, 2.95))\n'
        self.assertEqual(self.make(lamp), {})
