import json, os, unittest
import bpy
import numpy as np
from test_build import EXAMPLE, SIMPLE, JobCase
import export

BONES = 20

class ExportTest(JobCase):
    def export(self, source, engine):
        self.build(source)
        out = os.path.join(self.job, f"out-{engine}"); os.makedirs(out)
        export.export(os.path.join(self.job, "character.blend"), out, engine)
        return out

    def load(self, path):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        export.load(path)
        return {o.name: o for o in bpy.context.scene.objects}

    def test_every_engine_gets_complete_files(self):
        for engine, kind in (("unity", "fbx"), ("unreal", "fbx"), ("godot", "glb"), ("generic", "glb")):
            with self.subTest(engine):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                out = self.export(EXAMPLE, engine)
                self.assertEqual(set(os.listdir(out)), {f"character.{kind}", f"weapon.{kind}", f"shield.{kind}", "palette.png", "info.json", "README.txt"})
                info = json.load(open(os.path.join(out, "info.json")))
                self.assertEqual(info["engine"], engine); self.assertEqual(set(info["speeds"]), {"walk", "run"}); self.assertEqual(info["attack"], "attack_one_handed")
                self.assertEqual(info["attach"], {"weapon": "weapon", "shield": "shield"})
                obs = self.load(os.path.join(out, f"character.{kind}"))
                rig = next(o for o in obs.values() if o.type == "ARMATURE")
                self.assertEqual(len(rig.data.bones), BONES); self.assertIn("hand_R", rig.data.bones); self.assertIn("weapon", rig.data.bones)
                self.assertEqual("weapon_model" in obs, engine != "unreal")
                self.assertEqual(len(bpy.data.actions), 7)
                self.assertTrue(any(im.size[0] == 256 for im in bpy.data.images))

    def test_clips_still_move_after_the_bones_are_renamed(self):
        out = self.export(EXAMPLE, "generic")
        self.load(os.path.join(out, "character.glb"))
        walk = next(a for a in bpy.data.actions if a.name.startswith("walk"))
        curves = [c for l in walk.layers for s in l.strips for b in s.channelbags for c in b.fcurves if "thigh_L" in c.data_path]
        self.assertTrue(any(np.ptp([k.co[1] for k in c.keyframe_points]) > .1 for c in curves))

    def test_colors_survive_the_larger_palette(self):
        self.build(EXAMPLE)
        def used(ob):
            im = next(n.image for m in ob.data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE")
            w, h = im.size; px = np.array(im.pixels[:]).reshape(h, w, 4)
            uv = np.array([d.uv[:] for d in ob.data.uv_layers[0].data])
            return px[(uv[:, 1] * h).astype(int), (uv[:, 0] * w).astype(int), :3]
        before = used(bpy.data.objects["body"])
        out = os.path.join(self.job, "out"); os.makedirs(out)
        export.export(os.path.join(self.job, "character.blend"), out, "generic")
        after = used(self.load(os.path.join(out, "character.glb"))["body"])
        near = lambda a: {tuple(np.round(c, 2)) for c in a}
        self.assertEqual(near(before), near(after))

    def test_a_character_without_gear(self):
        out = self.export(SIMPLE, "godot")
        self.assertNotIn("weapon.glb", os.listdir(out)); self.assertNotIn("shield.glb", os.listdir(out))

    def test_a_damaged_file_is_noticed(self):
        out = self.export(SIMPLE, "generic")
        with self.assertRaisesRegex(Exception, "clips"): export.verify(os.path.join(out, "character.glb"), bones=20, clips={"idle", "dance"}, objects={"body"})

    def test_the_viewer_never_blends_palette_colors(self):
        out = self.export(SIMPLE, "generic")
        self.assertTrue(all(s["minFilter"] == s["magFilter"] == 9728 for s in export.read_glb(os.path.join(out, "character.glb"))[0]["samplers"]))

    def test_separate_gear_points_along_its_bone_in_both_formats(self):
        # measured in Godot: with this direction a weapon file lands exactly on the character's own weapon
        for engine, kind in (("unity", "fbx"), ("godot", "glb")):
            with self.subTest(engine):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                ob = self.load(os.path.join(self.export(EXAMPLE, engine), f"weapon.{kind}"))["weapon"]
                pts = np.array([ob.matrix_world @ v.co for v in ob.data.vertices])
                self.assertAlmostEqual(pts[:, 2].max(), .84, delta=.01)      # the tip of the blade
                self.assertAlmostEqual(pts[:, 2].min(), -.1575, delta=.01)   # the pommel, behind the grip
