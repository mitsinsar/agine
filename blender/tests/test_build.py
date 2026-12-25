import json, os, shutil, subprocess, tempfile, textwrap, unittest
import bpy
from support import reset
import build

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PRESET = os.path.join(ROOT, "presets", "xyz")
EXAMPLE = open(os.path.join(PRESET, "example.py")).read()

SIMPLE = textwrap.dedent('''\
    from agine.mesh import T, R
    import parts
    META = {"name": "Test", "tags": ["a"], "weapon_type": "unarmed"}
    BUILD = {"leg": .6, "shoulder_x": .28, "torso": .44, "arm": .56, "hip_x": .11}
    def body(m, b):
        m.loft([(b["hip_z"], .15, .12), (b["neck_z"], .2, .13)], "cloth_blue", "chest")
        parts.head(m, b)
    ''')
SHIELD = '\ndef shield(m): m.block((.03, .3, .4), "wood", "shield", T(.1, 0, 0))\n'

class JobCase(unittest.TestCase):
    def setUp(self):
        reset()
        self.job = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.job)

    def build(self, source):
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
        build.build(self.job, PRESET)

class BuildTest(JobCase):
    def meshes(self): return {o.name for o in bpy.data.objects if o.type == "MESH"}

    def failure(self, source):
        with self.assertRaises(build.CharacterError) as c: self.build(source)
        return c.exception.info

    def test_example_builds_with_separate_gear(self):
        self.build(EXAMPLE)
        self.assertEqual(self.meshes(), {"body", "weapon", "shield"})
        self.assertEqual({o.name: o.parent_bone for o in bpy.data.objects if o.parent_type == "BONE"}, {"weapon": "weapon", "shield": "shield"})
        self.assertTrue(os.path.exists(os.path.join(self.job, "character.blend")))
        meta = json.loads(bpy.context.scene["agine_meta"])
        self.assertEqual((meta["weapon_type"], meta["preset"], meta["preset_version"]), ("one_handed", "XYZ", 1))

    def test_unarmed_character_builds(self):
        self.build(SIMPLE); self.assertEqual(self.meshes(), {"body"})

    def test_shield_without_weapon_builds(self):
        self.build(SIMPLE + SHIELD); self.assertEqual(self.meshes(), {"body", "shield"})

    def test_gear_sits_at_the_attachment_point_for_every_build(self):
        for leg in (.45, .8):
            reset(); self.build(EXAMPLE.replace('"leg": .70', f'"leg": {leg}'))
            rig, w = bpy.data.objects["rig"], bpy.data.objects["weapon"]
            rig.data.pose_position = "REST"
            bpy.context.view_layer.update()
            self.assertLess((w.matrix_world.translation - rig.data.bones["weapon"].head_local).length, 1e-5)
            self.assertLess(max(abs(a - b) for r, i in zip(w.matrix_world.to_3x3(), ((1, 0, 0), (0, 1, 0), (0, 0, 1))) for a, b in zip(r, i)), 1e-5)

    def test_weapon_type_must_match(self):
        self.assertIn("weapon(m)", self.failure(SIMPLE.replace('"unarmed"', '"heavy"'))["message"])
        self.assertIn("unarmed", self.failure(SIMPLE + SHIELD.replace("shield", "weapon"))["message"])
        self.assertIn("one_handed", self.failure(SIMPLE.replace('"unarmed"', '"wand"'))["message"])

    def test_error_reports_line_in_character_py(self):
        info = self.failure(SIMPLE.replace("(b[\"neck_z\"], .2, .13)", "(b[\"nek_z\"], .2, .13)"))
        self.assertEqual((info["type"], info["line"]), ("KeyError", 6))
        info = self.failure(SIMPLE.replace("cloth_blue", "sky"))
        self.assertEqual(info["line"], 6); self.assertIn("cloth_navy", info["message"])

    def test_syntax_error_has_a_line(self):
        info = self.failure("x = 1\ny = (\n"); self.assertEqual((info["type"], info["line"]), ("SyntaxError", 2))

    def test_missing_pieces_are_named(self):
        self.assertIn("BUILD", self.failure(SIMPLE.replace("BUILD =", "BILD ="))["message"])
        self.assertIn("body", self.failure(SIMPLE.replace("def body", "def bdy"))["message"])
        self.assertIn("shoulder_x", self.failure(SIMPLE.replace('"shoulder_x": .28, ', ""))["message"])

    def test_same_script_builds_identically(self):
        def snapshot():
            reset(); self.build(EXAMPLE); me = bpy.data.objects["body"].data
            return [tuple(v.co) for v in me.vertices], [tuple(u.vector) for u in me.uv_layers[0].uv]
        self.assertEqual(snapshot(), snapshot())

    def test_command_line_prints_one_error_line(self):
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(SIMPLE.replace("cloth_blue", "sky"))
        r = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "-P", os.path.join(ROOT, "blender", "build.py"), "--", self.job, PRESET], capture_output=True, text=True)
        lines = [l for l in r.stdout.splitlines() if l.startswith("AGINE_ERROR ")]
        self.assertEqual((r.returncode, len(lines)), (1, 1)); self.assertEqual(json.loads(lines[0][12:])["line"], 6)
