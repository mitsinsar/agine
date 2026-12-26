"""Low-poly shapes. Every point gets explicit bone weights, so nothing is auto-weighted."""
import math, random, re
from contextlib import contextmanager
import bmesh, bpy
from mathutils import Matrix, Vector
from .palette import BASE

def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def R(degrees, axis): return Matrix.Rotation(math.radians(degrees), 4, axis)

# how a part can move: the axis it turns about unless another is given, how far in degrees, and the smallest and largest that can be asked for
MOVES = {"roll": ("X", 360, None), "spin": ("Y", 360, None), "open": ("Z", 100, (20, 170)), "sway": ("Y", 3, (.5, 12)), "aim": ("Z", 40, (10, 180))}

class Model:
    def __init__(self, palette, tag=""):
        self.palette, self.tag = palette, tag                   # tag: keeps the materials of two palettes in one file apart
        self.points, self.weights, self.faces = [], [], []      # faces: (indices, color, part)
        self.parts = 0
        self.moving, self._pivot = {}, None                     # parts with an object of their own, see part()

    @contextmanager
    def part(self, name, at, move, axis=None, angle=None):
        """Only for buildings, nature, vehicles and props. Shapes drawn inside `with m.part(...)` turn together about the pivot `at`, which is (0, 0, 0) for them.
        move: "roll" (a wheel), "spin" (a propeller), "open" (a door or lid), "sway" (a crown or flag) or "aim" (a turret)."""
        if self._pivot: raise ValueError(f'the part "{name}" is inside another part. Parts cannot hold parts')
        if not re.fullmatch("[a-z][a-z0-9_]{0,30}", str(name)): raise ValueError(f'the part name "{name}" may only have lowercase letters, digits and _')
        if name in self.moving: raise ValueError(f'there are two parts called "{name}"')
        if name in ("item", "body", "weapon", "shield", "rig", "root"): raise ValueError(f'a part cannot be called "{name}"')
        if move not in MOVES: raise ValueError(f'"{move}" is no move. Choose from: {", ".join(MOVES)}')
        usual, far, limits = MOVES[move]
        axis = axis or usual
        if axis not in ("X", "Y", "Z"): raise ValueError('axis must be "X", "Y" or "Z"')
        if move == "roll" and axis != "X": raise ValueError("a wheel turns about X, because vehicles face -Y")
        if angle is not None and not limits: raise ValueError(f'"{move}" goes all the way round, so leave out angle')
        if angle is not None and not limits[0] <= abs(angle) <= limits[1]: raise ValueError(f'the angle of "{move}" must be from {limits[0]} to {limits[1]} degrees, or minus that for the other way')
        x, y, z = (float(v) for v in at)
        first, self._pivot = self.parts, T(x, y, z)
        try: yield
        finally: self._pivot = None
        if self.parts == first: raise ValueError(f'the part "{name}" has no shapes')
        self.moving[name] = {"name": name, "move": move, "axis": axis, "angle": far if angle is None else angle, "at": (x, y, z), "shapes": (first, self.parts)}

    def _add(self, pts, weights, faces, color, M=None):
        colors = color if isinstance(color, list) else [color] * len(faces)
        for c in set(colors): self.palette.check(c)
        if any(not w for w in weights): raise ValueError("a shape needs a bone or weights")
        if self._pivot: M = self._pivot @ M if M else self._pivot
        o = len(self.points)
        self.points += [(M @ Vector(p)) if M else Vector(p) for p in pts]
        self.weights += [{w: 1.0} if isinstance(w, str) else dict(w) for w in weights]
        self.faces += [([o + k for k in f], c, self.parts) for f, c in zip(faces, colors)]
        self.parts += 1

    def loft(self, rings, color, bone=None, sides=8, p=2.0, M=None):
        """Stacked rings: (z, rx, ry[, cx, cy[, weights]]). color: a name, or one name per span."""
        pts, ws = [], []
        for r in rings:
            z, rx, ry = r[:3]
            cx, cy = r[3:5] if len(r) > 3 else (0, 0)
            for i in range(sides):
                a = 2 * math.pi * (i + .5) / sides
                c, s = math.cos(a), math.sin(a)
                pts.append((cx + rx * math.copysign(abs(c) ** (2 / p), c), cy + ry * math.copysign(abs(s) ** (2 / p), s), z))
                ws.append(r[5] if len(r) > 5 else bone)
        spans = len(rings) - 1
        per_span = color if isinstance(color, list) else [color] * spans
        if len(per_span) != spans: raise ValueError(f"loft has {spans} spans but {len(per_span)} colors")
        faces = [(j * sides + i, j * sides + (i + 1) % sides, (j + 1) * sides + (i + 1) % sides, (j + 1) * sides + i)
                 for j in range(spans) for i in range(sides)]
        colors = [per_span[j] for j in range(spans) for _ in range(sides)] + [per_span[0], per_span[-1]]
        faces += [tuple(reversed(range(sides))), tuple(spans * sides + i for i in range(sides))]
        self._add(pts, ws, faces, colors, M)

    def block(self, size, color, bone, M=None, c=.02, top=(1, 1), bot=(1, 1)):
        """Box with cut corners, centered on M. top and bot scale each end in x and y."""
        x, y, z = (s / 2 for s in size)
        c = min(c, x * .8, y * .8, z * .8)
        def ring(h, inset, s):
            a, b = max(x * s[0] - inset, .002), max(y * s[1] - inset, .002)
            k = min(c, a * .6, b * .6)
            return [(a, k - b, h), (a, b - k, h), (a - k, b, h), (k - a, b, h), (-a, b - k, h), (-a, k - b, h), (k - a, -b, h), (a - k, -b, h)]
        pts = ring(-z, c * .7, bot) + ring(c - z, 0, bot) + ring(z - c, 0, top) + ring(z, c * .7, top)
        faces = [(j * 8 + i, j * 8 + (i + 1) % 8, (j + 1) * 8 + (i + 1) % 8, (j + 1) * 8 + i) for j in range(3) for i in range(8)]
        self._add(pts, [bone] * 32, faces + [tuple(reversed(range(8))), tuple(range(24, 32))], color, M)

    def prism(self, outline, depth, color, bone, M=None, bulge=0):
        """Flat outline of (x, z) points given thickness along Y. bulge pushes the front center out."""
        n = len(outline)
        pts = [(x, -depth / 2, z) for x, z in outline] + [(x, depth / 2, z) for x, z in outline]
        pts.append((sum(x for x, _ in outline) / n, -depth / 2 - bulge, sum(z for _, z in outline) / n))
        faces = [(i, (i + 1) % n, 2 * n) for i in range(n)] + [tuple(range(2 * n - 1, n - 1, -1))]
        faces += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
        self._add(pts, [bone] * len(pts), faces, color, M)

    def panel(self, rows, color, weight, cols=5, thick=.025, trim=None):
        """Hanging cloth. rows: (z, half_width, y_center, y_edge). weight(u, row) with u from -1 to 1."""
        n, m = cols, len(rows)
        off = n * m
        pts, ws = [], []
        for back in (0, 1):
            for j, (z, hw, yc, ye) in enumerate(rows):
                inward = 1 if yc < 0 else -1
                for i in range(n):
                    u = 2 * i / (n - 1) - 1
                    pts.append((u * hw, yc + (ye - yc) * u * u + back * thick * inward, z))
                    ws.append(weight(u, j))
        faces, colors = [], []
        for j in range(m - 1):
            for i in range(n - 1):
                a = j * n + i
                q = (a, a + 1, a + n + 1, a + n)
                faces += [q, tuple(off + k for k in reversed(q))]
                colors += [trim if trim and j == m - 2 else color, color]
        rim = [*range(n), *(j * n + n - 1 for j in range(1, m)), *((m - 1) * n + i for i in range(n - 2, -1, -1)), *(j * n for j in range(m - 2, 0, -1))]
        for a, b in zip(rim, rim[1:] + rim[:1]):
            faces.append((a, a + off, b + off, b))
            colors.append(trim or color)
        self._add(pts, ws, faces, colors)

    def _materials(self):
        image = bpy.data.images.get(self.tag + "palette") or self.palette.image(self.tag + "palette")
        out = []
        for name, metal in ((self.tag + "matte", False), (self.tag + "metal", True)):
            mat = bpy.data.materials.get(name)
            if not mat:
                mat = bpy.data.materials.new(name)
                mat.use_nodes = True
                nodes = mat.node_tree.nodes
                bsdf, tex = nodes["Principled BSDF"], nodes.new("ShaderNodeTexImage")
                tex.image, tex.interpolation = image, "Closest"
                mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
                bsdf.inputs["Roughness"].default_value = .42 if metal else .85
                bsdf.inputs["Metallic"].default_value = .45 if metal else 0
                mat.use_backface_culling = True
            out.append(mat)
        return out

    def to_object(self, name, armature=None):
        if not self.points: raise ValueError(f"{name} has no shapes")
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.points, [], [f for f, _, _ in self.faces])
        used = [any((c in self.palette.metals) == metal for _, c, _ in self.faces) for metal in (False, True)]
        slots = {}
        for metal, mat in enumerate(self._materials()):
            if used[metal]:
                slots[bool(metal)] = len(me.materials)
                me.materials.append(mat)
        zs = [p.z for p in self.points]
        low, height = min(zs), max(max(zs) - min(zs), 1e-6)
        level = {n: p["at"][2] for p in self.moving.values() if p["move"] in ("roll", "spin") for n in range(*p["shapes"])}     # what turns all the way round has no darker underside
        rng = random.Random(7)
        uv = me.uv_layers.new(name="palette").uv
        part = me.attributes.new("part", "INT", "FACE").data
        for poly, (idx, color, p) in zip(me.polygons, self.faces):
            poly.material_index = slots[color in self.palette.metals]
            part[poly.index].value = p
            h = min(1, max(0, (level.get(p, sum(self.points[i].z for i in idx) / len(idx)) - low) / height))
            at = self.palette.uv(color, round(BASE - 2.2 * (1 - h) ** 2 + rng.uniform(-.7, .7)))
            for loop in poly.loop_indices: uv[loop].vector = at
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        if armature:
            for i, w in enumerate(self.weights):
                total = sum(x for x in w.values() if x > 0)
                for bone, x in w.items():
                    if bone not in armature.data.bones:
                        raise KeyError(f"unknown bone '{bone}'. The skeleton has: {', '.join(b.name for b in armature.data.bones)}")
                    if x > 0:
                        group = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
                        group.add([i], x / total, "REPLACE")
            ob.parent = armature
            ob.modifiers.new("Armature", "ARMATURE").object = armature
        return ob
