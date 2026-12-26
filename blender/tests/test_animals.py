import json, os
import bpy
import numpy as np
from test_build import PRESET, ROOT, SIMPLE, JobCase
import test_checks as tc
import build, export, inspect_blend

WOLF = open(os.path.join(ROOT, "presets", "base", "animal.py")).read()
CLIPS = {"idle", "walk", "run", "attack_bite"}

class AnimalTest(JobCase):
    run_checks, failed = tc.ChecksTest.run_checks, tc.ChecksTest.failed

    def failure(self, source):
        with self.assertRaises(build.CharacterError) as c: self.build(source)
        return c.exception.info["message"]

    def test_the_example_passes_every_check_and_has_pictures(self):
        self.build(WOLF)
        inspect_blend.inspect(os.path.join(self.job, "character.blend"), self.job, PRESET)
        r = json.load(open(os.path.join(self.job, "report.json")))
        self.assertEqual([c for c in r["checks"] if not c["ok"]], [])
        self.assertEqual((r["meta"]["body"], r["meta"]["weapon_type"]), ("quadruped", ""))
        im = bpy.data.images.load(os.path.join(self.job, "motion.png"))
        self.assertEqual(tuple(im.size), (1600, 1200))

    def test_mistakes_are_explained(self):
        self.assertRegex(self.failure(WOLF.replace('"body": "quadruped"', '"body": "snake"')), "humanoid.*quadruped")
        self.assertRegex(self.failure(WOLF + '\ndef weapon(m): m.block((.1, .1, .1), "ink", "head")\n'), "weapon")
        self.assertRegex(self.failure(WOLF.replace('"body": "quadruped"', '"body": "quadruped", "weapon_type": "heavy"')), "weapon_type")
        self.assertRegex(self.failure(WOLF.replace('"length": .74, ', "")), "length")
        self.assertRegex(self.failure(SIMPLE.replace('"tags": ["a"]', '"tags": ["a"], "body": "quadruped"').replace(', "weapon_type": "unarmed"', "")), "BUILD")

    def test_a_preset_without_animals_says_so(self):
        preset = os.path.join(self.job, "old"); os.makedirs(preset)
        p = json.load(open(os.path.join(PRESET, "preset.json"))); p["bodies"] = ["humanoid"]
        json.dump(p, open(os.path.join(preset, "preset.json"), "w"))
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(WOLF)
        with self.assertRaisesRegex(build.CharacterError, "humanoid"): build.build(self.job, preset)

    def test_broken_animals_fail_their_check(self):
        for want, change, says in (
                ("floor", ("T(x, y + (b[\"heel\"] - b[\"toe\"]) / 2, .035)", "T(x, y + (b[\"heel\"] - b[\"toe\"]) / 2, .005)"), "below the floor"),
                ("floor", ("(b[\"front_paw\"], paw), (b[\"back_paw\"], foot)", "(b[\"back_paw\"], foot),"), "front foot floats"),
                ("loose_parts", ("T(0, hy - h, hz + .008)", "T(0, hy - h - .2, hz + .008)"), "head")):
            with self.subTest(says):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                self.assertIn(change[0], WOLF)
                self.build(WOLF.replace(*change)); r = self.run_checks()
                self.assertIn(want, self.failed(r)); self.assertIn(says, r[want]["detail"])

    def test_missing_clip_is_noticed(self):
        self.build(WOLF); tc.delete_run(); r = self.run_checks()
        self.assertEqual(self.failed(r), {"clips"})

    def test_exports_hold_the_animal_and_nothing_about_gear(self):
        for engine, kind in (("unity", "fbx"), ("godot", "glb")):
            with self.subTest(engine):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                self.build(WOLF)
                out = os.path.join(self.job, engine); os.makedirs(out)
                export.export(os.path.join(self.job, "character.blend"), out, engine)
                self.assertEqual(set(os.listdir(out)), {f"character.{kind}", "palette.png", "info.json", "README.txt"})
                info = json.load(open(os.path.join(out, "info.json")))
                self.assertEqual((info["attack"], info["attach"], set(info["clips"]) if engine == "unity" else CLIPS), ("attack_bite", {}, CLIPS))
                self.assertNotRegex(open(os.path.join(out, "README.txt")).read(), "(?i)weapon|shield")
