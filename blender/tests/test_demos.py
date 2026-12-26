import unittest
import bpy
import demos
from agine import checks
from support import reset

class DemoTest(unittest.TestCase):
    def test_every_level_uses_its_number_and_hangs_together(self):
        for kind, levels in demos.LEVELS.items():
            before = 0
            for level in levels:
                with self.subTest(kind=kind, level=level):
                    reset()
                    ob = demos.build(kind, level)
                    ob.data.calc_loop_triangles()
                    n = len(ob.data.loop_triangles)
                    self.assertLessEqual(n, level)
                    self.assertGreaterEqual(n, level * .8)
                    self.assertGreater(n, before)
                    before = n
                    self.assertAlmostEqual(min(v.co.z for v in ob.data.vertices), 0, delta=.01)
                    if level <= 2000: self.assertEqual(checks.loose_groups(checks.parts_of(ob.data)), [], (kind, level))

    def test_a_loose_shape_is_found(self):
        reset()
        m = demos.Model(demos.Palette(demos.ROLES))
        for x in (0, .1, 1): m.block((.12, .1, .1), "wood", "hips", demos.T(x, 0, 0))
        [(shapes, gap, _)] = checks.loose_groups(checks.parts_of(m.to_object("x").data))
        self.assertEqual(shapes, 1)
        self.assertAlmostEqual(gap, 78, delta=1)
