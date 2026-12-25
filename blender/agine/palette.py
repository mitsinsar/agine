"""The preset's colors as one small image: a column per color, rows from dark to light."""
import bpy

FACTORS = (.52, .62, .72, .82, .91, 1.0, 1.08, 1.16)    # brightness of each row, in linear light
SHADES = len(FACTORS)
BASE = 5                                                # the row holding the color as written

def _to_linear(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def _to_srgb(c): return c * 12.92 if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055

class Palette:
    def __init__(self, colors, metals=()):
        self.colors, self.metals = dict(colors), set(metals)
        self.names = list(self.colors)

    def check(self, color):
        if color not in self.colors:
            raise KeyError(f"unknown color '{color}'. The palette has: {', '.join(self.names)}")

    def uv(self, color, shade):
        self.check(color)
        return (self.names.index(color) + .5) / len(self.names), (min(SHADES - 1, max(0, shade)) + .5) / SHADES

    def image(self, name="palette"):
        w = len(self.names)
        im = bpy.data.images.new(name, w, SHADES)
        px = [1.0] * (w * SHADES * 4)
        for x, n in enumerate(self.names):
            rgb = [_to_linear(int(self.colors[n][i:i + 2], 16) / 255) for i in (0, 2, 4)]
            for y, f in enumerate(FACTORS):
                for c in range(3): px[(y * w + x) * 4 + c] = _to_srgb(min(1, rgb[c] * f))
        im.pixels = px
        im.pack()
        return im
