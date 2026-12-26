import unittest
import bpy
import demos, demos_world
from agine import checks
from support import reset

class Levels:
    def test_every_level_uses_its_number_and_hangs_together(self):
        for kind in self.kinds:
            before, levels = 0, demos.LEVELS[kind]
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
                    self.assertAlmostEqual(min(v.co.z for v in ob.data.vertices), 0, delta=.05 if level <= 500 else .02)
                    if level <= 2000: self.assertEqual(checks.loose_groups(checks.parts_of(ob.data)), [], (kind, level))

class DemoTest(Levels, unittest.TestCase):
    kinds = [k for k in demos.LEVELS if k not in demos_world.LEVELS]

    def test_a_loose_shape_is_found(self):
        reset()
        m = demos.Model(demos.Palette(demos.ROLES))
        for x in (0, .1, 1): m.block((.12, .1, .1), "wood", "hips", demos.T(x, 0, 0))
        [(shapes, gap, _)] = checks.loose_groups(checks.parts_of(m.to_object("x").data))
        self.assertEqual(shapes, 1)
        self.assertAlmostEqual(gap, 78, delta=1)
