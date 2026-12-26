import unittest
import demos_world
from test_demos import Levels

class WorldDemoTest(Levels, unittest.TestCase):
    kinds = list(demos_world.LEVELS)

    def test_the_roles_of_the_older_demos_come_first(self):
        import demos
        self.assertEqual(list(demos.roles("vehicle"))[:len(demos.ROLES)], list(demos.ROLES)); self.assertEqual(demos.roles("item"), demos.ROLES)

del Levels                                                  # or it would run here without kinds
