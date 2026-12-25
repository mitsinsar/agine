import bpy
import test_checks as tc
from test_build import EXAMPLE, JobCase

class BrokenTest(JobCase):
    run_checks, failed = tc.ChecksTest.run_checks, tc.ChecksTest.failed

    def test_each_broken_model_fails_only_its_check(self):
        for want, break_it, says in (("floor", tc.sink_feet, "foot"), ("slide", tc.double_walk_speed, "walk"), ("leg_reach", tc.short_legs, "run"),
                               ("weights", tc.unweight, "1 "), ("palette", tc.move_uv, "1 "), ("clips", tc.delete_run, "run")):
            with self.subTest(want):
                bpy.ops.wm.read_factory_settings(use_empty=True)
                self.build(EXAMPLE); break_it(); r = self.run_checks()
                self.assertEqual(self.failed(r), {want}); self.assertIn(says, r[want]["detail"])

