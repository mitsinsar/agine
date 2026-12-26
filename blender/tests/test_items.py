import json, os
import bpy
from test_build import PRESET, ROOT, JobCase
import build, build_item, inspect_item
from agine import items

SWORD = open(os.path.join(ROOT, "presets", "base", "item.py")).read()
HEAD = "from agine.mesh import R, T\n"
SHIELD = HEAD + '''META = {"name": "Round shield", "tags": ["shield"], "kind": "shield"}
def item(m):
    m.loft([(-.02, .26, .26), (.02, .26, .26)], "wood", "item", sides=10, M=T(0, -.15, 0) @ R(90, "X"))
    m.block((.10, .09, .05), "leather_dark", "item", T(0, -.10, 0))
'''
POTION = HEAD + '''META = {"name": "Potion", "tags": ["potion"], "kind": "item", "held": True}
def item(m):
    m.loft([(-.06, .04, .04), (.03, .04, .04), (.10, .09, .09), (.18, .08, .08), (.23, .03, .03)], "cloth_red", "item", sides=8)
    m.loft([(.22, .032, .032), (.30, .032, .032)], "wood", "item", sides=6)
'''
CHEST = HEAD + '''META = {"name": "Chest", "tags": ["chest"], "kind": "item", "held": False}
def item(m):
    m.block((.7, .45, .4), "wood", "item", T(0, 0, .2))
'''

class ItemTest(JobCase):
    def build(self, source, **more):
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
        preset = PRESET
        if more:
            preset = os.path.join(self.job, "preset"); os.makedirs(preset, exist_ok=True)
            json.dump({**json.load(open(os.path.join(PRESET, "preset.json"))), **more}, open(os.path.join(preset, "preset.json"), "w"))
        build_item.build(self.job, preset)
        return preset

    def inspect(self, source, **more):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        preset = self.build(source, **more)
        inspect_item.inspect(os.path.join(self.job, "character.blend"), self.job, preset)
        return json.load(open(os.path.join(self.job, "report.json")))

    def failed(self, source, **more):
        """The checks alone, without the pictures."""
        bpy.ops.wm.read_factory_settings(use_empty=True)
        preset = self.build(source, **more)
        ob, meta = bpy.data.objects["item"], json.loads(bpy.context.scene["agine_meta"])
        return {c["id"]: c["detail"] for c in items.run_checks(ob, meta, json.load(open(os.path.join(preset, "preset.json")))) if not c["ok"]}

    def message(self, source):
        with self.assertRaises(build.CharacterError) as c: self.build(source)
        return c.exception.info

    def test_every_kind_passes_with_pictures_and_a_viewer_file(self):
        for name, source, kind, held, size in (("sword", SWORD, "weapon", True, (1600, 800)), ("shield", SHIELD, "shield", True, (1600, 800)), ("potion", POTION, "item", True, (1600, 800)), ("chest", CHEST, "item", False, (800, 400))):
            with self.subTest(name):
                r = self.inspect(source, triangle_budget=800)
                self.assertEqual([c for c in r["checks"] if not c["ok"]], [])
                self.assertEqual((r["meta"]["body"], r["meta"]["held"], "speeds" in r), (kind, held, False))
                self.assertEqual(tuple(bpy.data.images.load(os.path.join(self.job, "motion.png")).size), size)
                self.assertEqual(tuple(bpy.data.images.load(os.path.join(self.job, "still.png")).size), (1600, 400))
                self.assertTrue(os.path.exists(os.path.join(self.job, "thumb.png")))
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=os.path.join(self.job, "character.glb"))
                meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
                self.assertEqual(len(meshes), 1)                         # the item alone, without the stand-in that held it
                self.assertAlmostEqual(min((meshes[0].matrix_world @ v.co).z for v in meshes[0].data.vertices), 0, delta=.002)

    def test_mistakes_are_explained_with_their_line(self):
        self.assertRegex(self.message(CHEST.replace('"kind": "item"', '"kind": "wand"'))["message"], "weapon, shield, item")
        self.assertRegex(self.message(CHEST.replace(', "held": False', ""))["message"], "held")
        self.assertRegex(self.message(SWORD.replace('"weapon_type": "one_handed"', '"weapon_type": "unarmed"'))["message"], "one_handed, heavy, bow")
        self.assertRegex(self.message(CHEST.replace("def item", "def itm"))["message"], r"item\(m\)")
        self.assertRegex(self.message(CHEST.replace("import R, T", "import *"))["message"], "import \\*")
        self.assertRegex(self.message(CHEST.replace("def item(m):", "def item(m):\n    global T"))["message"], "global")
        info = self.message(CHEST.replace('"wood"', '"wod"')); self.assertEqual(info["line"], 4); self.assertIn("wood", info["message"])
        self.assertNotIn("character.py", self.message(CHEST.replace("META", "MTA"))["message"])

    def test_broken_items_fail_the_right_check(self):
        self.assertIn("triangles", self.failed(SWORD, triangle_budget=60))
        self.assertIn("triangles_used", self.failed(CHEST, triangle_budget=2000, triangle_target=2000))
        self.assertIn("loose_parts", self.failed(CHEST + '    m.block((.1, .1, .1), "gold", "item", T(0, 0, .6))\n'))
        self.assertIn("size", self.failed(CHEST.replace("(.7, .45, .4)", "(7, .45, .4)")))
        self.assertIn("base", self.failed(CHEST.replace("T(0, 0, .2)", "T(0, 0, .5)")))
        self.assertIn("base", self.failed(CHEST.replace("T(0, 0, .2)", "T(.6, 0, .2)")))
        shift = "\ndraw = item\ndef item(m):\n    draw(m)\n    m.points = [p + T({}).translation for p in m.points]\n"
        self.assertIn("grip", self.failed(SWORD + shift.format("0, 0, .5")))
        self.assertIn("grip", self.failed(SWORD.replace('"one_handed"', '"heavy"')))                  # no room for the second hand
        self.assertIn("grip", self.failed(SHIELD + shift.format("0, .12, 0")))
        self.assertIn("grip", self.failed(SHIELD + shift.format("0, -.2, 0")))
        self.assertIn("grip", self.failed(POTION.replace('"held": True', '"held": True, "x": 1') + '    m.block((.4, .4, .4), "wood", "item")\n'))

    def test_a_small_thing_may_not_vanish_in_the_fist(self):
        small = HEAD + '''META = {"name": "Potion", "tags": ["potion"], "kind": "item", "held": True}
def item(m):
    m.loft([(-.058, .022, .022), (-.033, .045, .045), (.010, .048, .048), (.045, .030, .030), (.080, .018, .018)], "cloth_red", "item", sides=10)
    m.loft([(.078, .016, .016), (.120, .019, .019)], "wood", "item", sides=6)
'''
        self.assertRegex(self.failed(small)["visible"], "of it is hidden in the hand.*larger")
        self.assertEqual(self.failed(POTION), {})

    def test_a_huge_sword_is_only_a_warning(self):
        long = SWORD + "\ndraw = item\ndef item(m):\n    draw(m)\n    m.points = [p * 1.0 if p.z < .12 else T(0, 0, (p.z - .12) * 2.3) @ p for p in m.points]\n"
        r = self.inspect(long)
        found = next(c for c in r["checks"] if c["id"] == "in_hand")
        self.assertFalse(found["ok"]); self.assertTrue(found["warn_only"]); self.assertTrue(r["ok"])
