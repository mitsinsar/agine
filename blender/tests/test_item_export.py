import json, os
import bpy
import numpy as np
from test_build import PRESET, JobCase
from test_items import CHEST, POTION, SHIELD, SWORD
import build, build_item, export

class ItemExportTest(JobCase):
    def build(self, source):
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
        build_item.build(self.job, PRESET)

    def test_exports_for_every_engine(self):
        for source, name, held in ((SWORD, "weapon", True), (SHIELD, "shield", True), (POTION, "item", True), (CHEST, "item", False)):
            for engine, kind in (("unity", "fbx"), ("unreal", "fbx"), ("godot", "glb"), ("generic", "glb")):
                with self.subTest(name, engine=engine):
                    bpy.ops.wm.read_factory_settings(use_empty=True)
                    self.build(source)
                    out = os.path.join(self.job, f"{name}-{held}-{engine}"); os.makedirs(out)
                    export.export(os.path.join(self.job, "character.blend"), out, engine)
                    self.assertEqual(set(os.listdir(out)), {f"{name}.{kind}", "palette.png", "info.json", "README.txt"})
                    text = open(os.path.join(out, "README.txt")).read()
                    self.assertEqual("bone" in text, held); self.assertNotIn("walk", text)

    def world(self, path, name):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        export.load(path)
        ob = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.split(".")[0] == name)
        return np.array([ob.matrix_world @ v.co for v in ob.data.vertices])

    def test_an_exported_sword_fits_the_hand_like_a_characters_own(self):
        """The same shapes, once as an item and once as a character's weapon, end up in the same place in the file."""
        character = open(os.path.join(PRESET, "example.py")).read() + "\n" + SWORD.split('"""')[-1].replace("META", "ITEM_META") + '''
def weapon(m):
    item(m)
    m.points = [R(90, "X") @ p for p in m.points]
'''
        for engine, kind in (("generic", "glb"), ("unity", "fbx")):
            clouds = []
            for source, make in ((SWORD, build_item.build), (character, build.build)):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
                make(self.job, PRESET)
                out = os.path.join(self.job, f"{engine}-{make.__module__}"); os.makedirs(out)
                export.export(os.path.join(self.job, "character.blend"), out, engine)
                p = self.world(os.path.join(out, f"weapon.{kind}"), "weapon"); clouds.append(p[np.lexsort(p.round(3).T)])
            self.assertLess(np.abs(clouds[0] - clouds[1]).max(), 1e-3)

    def test_a_chest_stands_upright_in_the_file(self):
        self.build(CHEST)
        for engine, kind in (("generic", "glb"), ("unity", "fbx")):
            out = os.path.join(self.job, engine); os.makedirs(out)
            export.export(os.path.join(self.job, "character.blend"), out, engine)
            p = self.world(os.path.join(out, f"item.{kind}"), "item")
            self.assertAlmostEqual(p[:, 2].min(), 0, delta=.002); self.assertAlmostEqual(np.ptp(p[:, 2]), .4, delta=.01); self.assertAlmostEqual(np.ptp(p[:, 0]), .7, delta=.01)
