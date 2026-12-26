import json, os
import bpy
from test_build import EXAMPLE, PRESET, JobCase
from test_items import SWORD
import build_item, export, inspect_blend, recolor

def seen(ob, preset):
    """The colors on an object's faces: palette name -> what the image shows in the row of the color as written."""
    im = next(n.image for m in ob.data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE")
    w, names, out = im.size[0], list(preset["palette"]), {}
    for d in ob.data.uv_layers[0].data:
        x = int(d.uv.x * w)
        out[names[x % len(names)]] = "".join(f"{round(v * 255):02X}" for v in im.pixels[(5 * w + x) * 4:(5 * w + x) * 4 + 3])
    return out

class RecolorTest(JobCase):
    def setUp(self):
        super().setUp()
        self.preset = json.load(open(os.path.join(PRESET, "preset.json")))
        self.blend = os.path.join(self.job, "character.blend")

    def paint(self, colors):
        recolor.recolor(self.blend, colors, PRESET)
        bpy.ops.wm.open_mainfile(filepath=self.blend)
        return {n: seen(bpy.data.objects[n], self.preset) for n in recolor.PARTS if n in bpy.data.objects}

    def test_each_object_has_its_own_colors_and_can_be_painted_again(self):
        self.build(EXAMPLE)
        plain = self.paint({})
        shared = next(c for c in plain["body"] if c in plain["weapon"])
        first = self.paint({"body": {shared: "12AB34"}})
        self.assertEqual(first["body"], {**plain["body"], shared: "12AB34"}); self.assertEqual(first["weapon"], plain["weapon"]); self.assertEqual(first["shield"], plain["shield"])
        second = self.paint({"weapon": {shared: "FF0000"}, "shield": {}, "body": {"no_such_color": "000000"}})
        self.assertEqual(second["weapon"], {**plain["weapon"], shared: "FF0000"}); self.assertEqual(second["body"], plain["body"])
        self.assertEqual(self.paint({}), plain)
        self.assertEqual([tuple(i.size) for i in bpy.data.images if i.name.startswith("palette")], [(17, 8)])

    def test_a_painted_model_passes_the_checks_and_can_be_exported(self):
        self.build(EXAMPLE)
        self.paint({"body": {"skin": "7C9A4E"}, "weapon": {"steel": "FFAA00"}, "shield": {"wood": "102030"}})
        inspect_blend.inspect(self.blend, self.job, PRESET)
        self.assertEqual([c["id"] for c in json.load(open(os.path.join(self.job, "report.json")))["checks"] if not c["ok"] and not c["warn_only"]], [])
        for engine in ("generic", "unity"):
            out = os.path.join(self.job, engine); os.makedirs(out)
            export.export(self.blend, out, engine)
            im = bpy.data.images.load(os.path.join(out, "palette.png"), check_existing=False)
            px = im.pixels[:]
            self.assertIn((0x7C, 0x9A, 0x4E), {tuple(round(v * 255) for v in px[i:i + 3]) for i in range(0, len(px), 4 * export.CELL)})

    def test_a_single_weapon(self):
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(SWORD)
        build_item.build(self.job, PRESET)
        plain = self.paint({})["item"]; one = next(iter(plain))
        self.assertEqual(self.paint({"item": {one: "00FF00"}})["item"], {**plain, one: "00FF00"})
