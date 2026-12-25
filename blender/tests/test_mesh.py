import unittest
from support import COLORS, reset, signed_volume, simple_armature
from agine.mesh import Model, R, T
from agine.palette import SHADES, Palette

def split(u, j): return {"hips": 1 - u * .1, "head": 3 + u * .1}     # does not sum to 1 on purpose

SHAPES = {
    "loft": lambda m: m.loft([(0, .2, .2), (.5, .3, .2), (1, .1, .1)], "red", "hips"),
    "block": lambda m: m.block((1, .5, .4), "steel", "hips", T(1, 2, 3) @ R(40, "X")),
    "mirrored block": lambda m: m.block((1, .5, .4), "steel", "hips", T(-1, 0, 0) @ R(180, "Z")),
    "prism": lambda m: m.prism([(-.2, 0), (0, .3), (.2, 0), (0, -.3)], .05, "blue", "head", bulge=.03),
    "front panel": lambda m: m.panel([(1, .2, -.3, -.2), (0, .3, -.3, -.2)], "blue", split, trim="red"),
    "back panel": lambda m: m.panel([(1, .2, .3, .2), (0, .3, .3, .2)], "blue", split),
}

class MeshTest(unittest.TestCase):
    def setUp(self):
        reset()
        self.palette = Palette(COLORS, ["steel"])

    def build(self, *names):
        m = Model(self.palette)
        for n in names or SHAPES: SHAPES[n](m)
        return m.to_object("x", simple_armature())

    def test_every_vertex_is_weighted(self):
        for v in self.build().data.vertices:
            self.assertAlmostEqual(sum(g.weight for g in v.groups), 1, places=4)

    def test_normals_point_outward(self):
        for name in SHAPES:
            with self.subTest(name):
                me = self.build(name).data
                c = sum((v.co for v in me.vertices), start=me.vertices[0].co * 0) / len(me.vertices)
                for v in me.vertices: v.co -= c
                self.assertGreater(signed_volume(me), 0)

    def test_unknown_color_names_it(self):
        with self.assertRaisesRegex(KeyError, "purple"):
            Model(self.palette).block((1, 1, 1), "purple", "hips")

    def test_unknown_bone_names_it(self):
        m = Model(self.palette); m.block((1, 1, 1), "red", "tail")
        with self.assertRaisesRegex(KeyError, "tail"): m.to_object("x", simple_armature())

    def test_faces_use_palette_pixels(self):
        me = self.build("block").data
        for uv in me.uv_layers[0].uv:
            x, y = uv.vector.x * len(COLORS), uv.vector.y * SHADES
            self.assertEqual(int(x), list(COLORS).index("steel"))
            self.assertAlmostEqual(x % 1, .5, places=3)
            self.assertAlmostEqual(y % 1, .5, places=3)

    def test_palette_image_goes_from_dark_to_light(self):
        im = self.palette.image("p")
        self.assertEqual(tuple(im.size), (3, SHADES))
        red = [im.pixels[(y * 3) * 4] for y in range(SHADES)]
        self.assertEqual(red, sorted(red))
        self.assertLess(red[0], red[-1])

    def test_uses_an_image_and_no_vertex_colors(self):
        me = self.build().data
        self.assertEqual(len(me.color_attributes), 0)
        self.assertEqual([m.name for m in me.materials], ["matte", "metal"])
        for m in me.materials:
            tex = [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]
            self.assertEqual((len(tex), tex[0].interpolation), (1, "Closest"))

    def test_each_call_is_one_numbered_part(self):
        me = self.build("block", "loft", "prism").data
        self.assertEqual({a.value for a in me.attributes["part"].data}, {0, 1, 2})

    def test_same_input_gives_same_shades(self):
        a, b = ([tuple(u.vector) for u in self.build().data.uv_layers[0].uv] for _ in range(2))
        self.assertEqual(a, b)
