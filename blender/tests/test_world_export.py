import json, os
import bpy
import numpy as np
from test_build import PRESET
from test_world import CART, ROCK, SHED, WorldCase, example
import export

class WorldExportTest(WorldCase):
    def export(self, engine, name="out"):
        out = os.path.join(self.job, f"{name}-{engine}"); os.makedirs(out)
        export.export(os.path.join(self.job, "character.blend"), out, engine)
        return out

    def test_every_engine_gets_every_part_and_clip(self):
        for source, kind in ((example("vehicle"), "vehicle"), (SHED, "building"), (ROCK, "nature")):
            for engine, end in (("unity", "fbx"), ("unreal", "fbx"), ("godot", "glb"), ("generic", "glb")):
                with self.subTest(kind, engine=engine):
                    self.make(source)
                    out = self.export(engine, kind)                      # reads the file again and looks for objects, bones and clips
                    self.assertEqual(set(os.listdir(out)), {f"{kind}.{end}", "palette.png", "info.json", "README.txt"})
                    text, info = open(os.path.join(out, "README.txt")).read(), json.load(open(os.path.join(out, "info.json")))
                    self.assertNotIn("{", text)
                    if kind == "vehicle":
                        self.assertRegex(text, "wheel_front_left: rolls about its . axis, in the clip drive"); self.assertRegex(text, "2.2. meters per second")
                        self.assertEqual((info["clips"], info["loops"], len(info["parts"])), (["drive", "open"], ["drive"], 6))
                    elif kind == "building": self.assertIn("backwards", text); self.assertNotIn("oop", text)
                    else: self.assertNotIn("clip", text); self.assertNotIn("parts", info)

    def clouds(self, path, clip, frame):
        """Where every point is at one frame of a clip, for each mesh of an exported file."""
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.render.fps = 30
        export.load(path)
        for o in bpy.context.scene.objects:
            if not o.animation_data: continue
            found = [t for t in o.animation_data.nla_tracks if clip in t.name]
            for t in o.animation_data.nla_tracks: t.mute = t not in found
            if found: o.animation_data.action = None
            elif path.endswith("fbx"):
                act = next(a for a in bpy.data.actions if clip in a.name)
                o.animation_data.action = act
                o.animation_data.action_slot = act.slots[0]
        bpy.context.scene.frame_set(frame + 1)        # Blender's readers put the first key on frame 1
        graph = bpy.context.evaluated_depsgraph_get()
        out = []
        for o in bpy.context.scene.objects:
            if o.type != "MESH": continue
            e = o.evaluated_get(graph)
            out += [e.matrix_world @ v.co for v in e.data.vertices]
        p = np.array(out)
        return p[np.lexsort(np.round(p, 2).T)]

    def test_parts_are_in_the_same_place_in_every_file(self):
        """The bones of the FBX files have to do exactly what the objects do."""
        for source, clip, frame in ((SHED, "open", 30), (CART, "drive", 4)):
            self.make(source)
            files = {e: os.path.join(self.export(e, clip), f"{self.meta['body']}.{'glb' if e == 'generic' else 'fbx'}") for e in ("generic", "unity", "unreal")}
            for f in (0, frame):
                want = self.clouds(files["generic"], clip, f)
                for engine in ("unity", "unreal"):
                    have = self.clouds(files[engine], clip, f)
                    far = max(np.linalg.norm(have - p, axis=1).min() for p in want[::5])
                    self.assertLess(far, 2e-3, (clip, engine, f))
            self.assertGreater(np.abs(self.clouds(files["generic"], clip, 0) - self.clouds(files["generic"], clip, frame)).max(), .05)
