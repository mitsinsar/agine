import os, unittest
from test_build import ROOT
from test_preview import PreviewTest as Drawing

class WorldPreviewTest(unittest.TestCase):
    """Houses, trees, cars and props grow like everything else, moving parts included, also when the script ends inside a part."""
    setUp, draw = Drawing.setUp, Drawing.draw

    def test_grows_with_the_script(self):
        for kind in ("building", "nature", "vehicle", "prop"):
            with open(os.path.join(ROOT, "presets", "base", "world", f"{kind}.py")) as f: source = f.read()
            tris, first = [], None
            for part in range(1, 21):
                r = self.draw(source[:len(source) * part // 20] + ("\n" if part == 20 else ""), True)
                tris.append(sum(x["tris"] for x in r.values()))
                if r and first is None: first = part * 5
                self.assertLessEqual(set(r), {"item"})
                if r: self.assertAlmostEqual(r["item"]["low"][1], 0, places=3)
            print(f"{kind}, first at {first}%: {tris}")
            self.assertEqual(tris, sorted(tris)); self.assertGreater(len(set(tris)), 6); self.assertLessEqual(first, 60)

del Drawing
