import json, os
import bpy
from test_build import PRESET
from test_world import WorldCase, example
import inspect_item, recolor
from test_recolor import seen

BUDGET = {"building": 3500, "nature": 1000, "vehicle": 3500, "prop": 1200}            # WORLD in src/options.ts, for a style with 5,000 per character

class ExampleTest(WorldCase):
    def test_every_example_passes_with_pictures_and_a_viewer_file(self):
        for kind, budget in BUDGET.items():
            with self.subTest(kind):
                self.assertEqual(self.make(example(kind), triangle_budget=budget), {})
                preset = os.path.join(self.job, "preset"); os.makedirs(preset, exist_ok=True)
                json.dump({**json.load(open(os.path.join(PRESET, "preset.json"))), "triangle_budget": budget}, open(os.path.join(preset, "preset.json"), "w"))
                inspect_item.inspect(os.path.join(self.job, "character.blend"), self.job, preset)
                r = json.load(open(os.path.join(self.job, "report.json")))
                self.assertTrue(r["ok"]); self.assertEqual(r["meta"]["body"], kind); self.assertEqual(r["height"], r["size"][2]); self.assertEqual("drive" in r, kind == "vehicle")
                wide, high = bpy.data.images.load(os.path.join(self.job, "motion.png")).size
                self.assertEqual((wide, high % 400), (1600, 0))
                bpy.ops.wm.read_factory_settings(use_empty=True)
                bpy.ops.import_scene.gltf(filepath=os.path.join(self.job, "character.glb"))
                meshes = {o.name for o in bpy.context.scene.objects if o.type == "MESH"}
                self.assertEqual(meshes, {"item", *(p["name"] for p in r["meta"]["moving"])})          # without the person beside it
                self.assertEqual({t.name for o in bpy.data.objects if o.animation_data for t in o.animation_data.nla_tracks}, set(r["meta"]["clips"]))

    def test_moving_parts_are_painted_with_the_body(self):
        self.make(example("vehicle"))
        preset, blend = json.load(open(os.path.join(PRESET, "preset.json"))), os.path.join(self.job, "character.blend")
        for red in ("00FF00", "0000FF"):
            recolor.recolor(blend, {"item": {"cloth_red": red, "steel": "FF00FF"}}, PRESET)
            bpy.ops.wm.open_mainfile(filepath=blend)
            self.assertEqual(seen(bpy.data.objects["door_left"], preset)["cloth_red"], red); self.assertEqual(seen(bpy.data.objects["item"], preset)["cloth_red"], red)
            self.assertEqual(seen(bpy.data.objects["wheel_rear_left"], preset), {"ink": "231F26", "steel": "FF00FF", "steel_dark": "66727F"})
            self.assertEqual([tuple(i.size) for i in bpy.data.images if i.name.startswith("palette")], [(34, 8)])
