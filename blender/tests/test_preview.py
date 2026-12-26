import glob, json, os, shutil, struct, tempfile, textwrap, unittest
import bpy
from support import reset
from test_build import EXAMPLE, PRESET, ROOT, SHIELD, SIMPLE
import preview

ANIMAL = open(os.path.join(PRESET, "animal.py")).read()
SWORD = open(os.path.join(ROOT, "presets", "base", "item.py")).read()

def read_glb(path):
    with open(path, "rb") as f: data = f.read()
    n, = struct.unpack("<I", data[12:16])
    return json.loads(data[20:20 + n]), data[28 + n:]

class CutTest(unittest.TestCase):
    def cut(self, text): return preview.cut(textwrap.dedent(text))[0]

    def test_keeps_what_is_finished(self):
        self.assertEqual(self.cut("x = 1\ny = 2"), "x = 1\n")                                   # it could still become y = 20
        self.assertEqual(self.cut("def body(m, b):\n    m.a(1)\n    m.b([1,\n      2"), "def body(m, b):\n    m.a(1)\n")
        self.assertEqual(self.cut("x = 1\ndef body(m, b):\n    "), "x = 1\n")
        self.assertEqual(self.cut("def body(m, b):\n    for s in 'LR':\n        m.a(s)\n        if s:\n"), "def body(m, b):\n    for s in 'LR':\n        m.a(s)\n")
        self.assertEqual(self.cut('x = 1\nt = """\ndef body(m, b):\n    m.a()\n'), "x = 1\n")
        for nothing in ("", "x", "\n\n", "(\n", "\0\n"): self.assertEqual(preview.cut(nothing)[0].strip(), "")

    def test_a_while_loop_waits_until_it_is_finished(self):
        loop = "def body(m, b):\n    z = 0\n    while z < 3:\n        m.a(z)\n"
        self.assertEqual(self.cut(loop), "def body(m, b):\n    z = 0\n")
        self.assertEqual(self.cut(loop + "        z += 1\n"), "def body(m, b):\n    z = 0\n")
        done = loop + "        z += 1\n    m.b()\n"
        self.assertEqual(self.cut(done), done)

    def test_every_cut_of_real_scripts_runs(self):
        for source in (EXAMPLE, ANIMAL, SWORD):
            for i in range(0, len(source), 7): compile(preview.cut(source[:i])[0], "x", "exec")
            self.assertEqual(preview.cut(source + "\n")[0].strip(), source.strip())

class PreviewTest(unittest.TestCase):
    def setUp(self):
        self.job = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.job)
        self.glb = os.path.join(self.job, "live.glb")

    def draw(self, source, item=False, **more):
        """Mesh name -> triangles and height range, as the page gets them."""
        reset()
        if os.path.exists(self.glb): os.remove(self.glb)
        with open(os.path.join(self.job, "character.py"), "w") as f: f.write(source)
        made = preview.preview(self.job, PRESET, item, **more)
        self.assertEqual(made, os.path.exists(self.glb))
        if not made: return {}
        g, _ = read_glb(self.glb)
        self.assertFalse(g.get("animations") or g.get("skins") or g.get("cameras"))
        out = {}
        for n in g["nodes"]:
            if "mesh" not in n: continue
            ps, move = g["meshes"][n["mesh"]]["primitives"], n.get("translation", (0, 0, 0))
            at = [g["accessors"][p["attributes"]["POSITION"]] for p in ps]
            out[n["name"]] = dict(tris=sum(g["accessors"][p["indices"]]["count"] // 3 for p in ps), low=[min(a["min"][k] for a in at) + move[k] for k in range(3)], high=[max(a["max"][k] for a in at) + move[k] for k in range(3)])
        return out

    def test_a_finished_character_stands_like_the_real_one(self):
        r = self.draw(EXAMPLE)
        self.assertEqual(set(r), {"body", "weapon", "shield"})
        self.assertLess(abs(r["body"]["low"][1]), .02); self.assertGreater(r["body"]["high"][1], 1.6)
        self.assertGreater(r["weapon"]["high"][2], .7)                                          # the blade points ahead, which is +Z in the file
        self.assertLess(r["weapon"]["high"][0], 0); self.assertGreater(r["shield"]["low"][0], .2)  # in the right and on the left hand
        self.assertTrue(.5 < (r["weapon"]["low"][1] + r["weapon"]["high"][1]) / 2 < 1)

    def test_grows_with_the_script(self):
        real = sorted(glob.glob(os.environ.get("AGINE_SCRIPTS", "")))                          # more scripts to try, for example of finished models
        for source, item in [(EXAMPLE, False), (ANIMAL, False), (SWORD, True), *((open(f).read(), False) for f in real)]:
            tris, first = [], None
            for part in range(1, 21):
                r = self.draw(source[:len(source) * part // 20] + ("\n" if part == 20 else ""), item)
                tris.append(sum(x["tris"] for x in r.values()))
                if r and first is None: first = part * 5
                self.assertLessEqual(set(r), {"item"} if item else {"body", "weapon", "shield"})
            print(f"first at {first}%: {tris}")
            self.assertEqual(tris, sorted(tris)); self.assertGreater(len(set(tris)), 6); self.assertLessEqual(first, 45)

    def test_a_mistake_keeps_what_came_before(self):
        whole = self.draw(SIMPLE)["body"]["tris"]
        for bad in ("    m.block((1, 1, 1), 'no_such_color', 'head')\n", "    raise SystemExit(1)\n", "    1 / 0\n", "    nope()\n    m.block((1, 1, 1), 'steel', 'head')\n", "    m.block((1, 1\n"):
            self.assertEqual(self.draw(SIMPLE + bad)["body"]["tris"], whole)
        self.assertEqual(set(self.draw(SIMPLE + SHIELD + "def weapon(m): 1 / 0\n")), {"body", "shield"})
        self.assertEqual(set(self.draw("import nothing_like_this\n" + SIMPLE)), {"body"})

    def test_missing_pieces_are_no_error(self):
        self.assertEqual(self.draw(""), {})
        self.assertEqual(self.draw("x = (\n"), {})
        self.assertEqual(self.draw(SIMPLE.replace("BUILD =", "BILD =")), {})
        self.assertEqual(set(self.draw(SIMPLE.replace("META =", "MTA ="))), {"body"})
        self.assertEqual(self.draw("META = 3\ndef item(m): pass\n", True), {})
        self.assertEqual(set(self.draw(SWORD.replace("META =", "MTA ="), True)), {"item"})

    def test_an_item_stands_on_the_floor(self):
        r = self.draw(SWORD, True)["item"]
        self.assertAlmostEqual(r["low"][1], 0, places=4); self.assertGreater(r["high"][1], .7)

    def test_painted_colors_are_each_part_s_own(self):
        self.draw(EXAMPLE); plain = len(read_glb(self.glb)[0]["images"])
        self.draw(EXAMPLE, colors={"body": {"steel": "12AB34"}})
        def shown(name):
            nodes = (n for m in bpy.data.objects[name].data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE")
            im = next(nodes).image; x = list(json.load(open(os.path.join(PRESET, "preset.json")))["palette"]).index("steel")
            return "".join(f"{round(v * 255):02X}" for v in im.pixels[(5 * im.size[0] + x) * 4:][:3])
        self.assertEqual((shown("body"), shown("weapon")), ("12AB34", "A9B4C2"))
        self.assertGreaterEqual(plain, 1)
