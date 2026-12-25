import json, os, unittest
import bpy
import numpy as np
from test_build import EXAMPLE, PRESET, SIMPLE, JobCase
import inspect_blend
from agine.motion import CLIPS

class InspectTest(JobCase):
    def inspect(self, source):
        self.build(source)
        inspect_blend.inspect(os.path.join(self.job, "character.blend"), self.job, PRESET)
        return json.load(open(os.path.join(self.job, "report.json")))

    def pixels(self, name):
        im = bpy.data.images.load(os.path.join(self.job, name), check_existing=False)
        w, h = im.size
        return np.array(im.pixels[:]).reshape(h, w, 4)[..., :3]

    def test_example_gives_report_pictures_and_viewer_file(self):
        r = self.inspect(EXAMPLE)
        self.assertTrue(r["ok"])
        self.assertEqual(r["meta"]["name"], "Knight")
        self.assertAlmostEqual(r["height"], 2.05, delta=.1)
        self.assertEqual(set(r["speeds"]), {"walk", "run"}); self.assertGreater(r["triangles"], 3000)
        self.assertEqual(set(os.listdir(self.job)), {"character.py", "character.blend", "report.json", "still.png", "motion.png", "thumb.png", "character.glb"})
        self.assertEqual(self.pixels("thumb.png").shape[:2], (512, 512))
        # nothing is cut off: every tile has a plain border, and something in the middle
        for name, rows, cols in (("still.png", 1, 4), ("motion.png", 3, 4)):
            px = self.pixels(name); self.assertLessEqual(px.shape[1], 1600)
            h, w = px.shape[0] // rows, px.shape[1] // cols
            for j in range(rows):
                for i in range(cols):
                    tile = px[j * h:(j + 1) * h, i * w:(i + 1) * w]
                    with self.subTest(name, row=j, col=i):
                        edge = np.concatenate([tile[0], tile[-1], tile[:, 0], tile[:, -1]])
                        self.assertLess(np.abs(edge - tile[0, 0]).max(), .03); self.assertGreater(np.abs(tile - tile[0, 0]).max(), .3)
        # the viewer file works on its own
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(self.job, "character.glb"))
        self.assertTrue({"body", "weapon", "shield"} <= {o.name for o in bpy.data.objects if o.type == "MESH"})
        self.assertEqual({t.name for o in bpy.data.objects if o.animation_data for t in o.animation_data.nla_tracks}, set(CLIPS))
        self.assertIn((17, 8), [tuple(i.size) for i in bpy.data.images])

    def test_failed_check_makes_the_report_not_ok(self):
        r = self.inspect(EXAMPLE.replace("def weapon(m):", 'def weapon(m):\n    m.block((.9, .9, .9), "steel", "weapon", T(.3, -.6, .1))'))
        self.assertFalse(r["ok"]); self.assertIn("gear_body", [c["id"] for c in r["checks"] if not c["ok"]])

    def test_warnings_do_not_fail_the_report(self):
        self.assertTrue(inspect_blend.passed([{"ok": True, "warn_only": False}, {"ok": False, "warn_only": True}]))
        self.assertFalse(inspect_blend.passed([{"ok": False, "warn_only": False}]))

    def test_simple_character_without_gear(self):
        self.assertEqual(self.inspect(SIMPLE)["meta"]["weapon_type"], "unarmed")
