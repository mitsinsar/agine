"""Measures a built character in every frame of every clip. Reads the scene only; never runs generated code."""
import json, statistics
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from . import bodies
from .motion import FPS, HEAVY_GAP
from .palette import SHADES

CM = 100
FLOOR, SLIDE, REACH, DEPTH, GAP, CLOTH, GEAR_FLOOR = .5, 3.0, .1, 1.0, .5, .5, 3.0
USED = .7           # share of the chosen triangles
SAMPLE = .02
EXEMPT = {"weapon": {"hand.R"}, "shield": {"hand.L", "forearm.L"}}
WRIST = .20         # a handle may touch the holding forearm this close to the grip
STRAP = .12         # and a strap the bent elbow, this close to the middle of the forearm
TORSO = {"hips", "spine", "chest"}

class Part:
    """One shape: its own triangles, in the owning object's rest space."""
    def __init__(self, owner, number, points, tris, bone):
        self.owner, self.number, self.points, self.tris, self.bone = owner, number, points, tris, bone

    def tree(self, points=None):
        return BVHTree.FromPolygons([Vector(p) for p in (self.points if points is None else points)], self.tris)

    def samples(self):
        """Points along every edge and across every large face, so nothing slips between the corners."""
        out = [self.points]
        for a, b in {tuple(sorted(e)) for t in self.tris for e in zip(t, t[1:] + t[:1])}:
            p, q = self.points[a], self.points[b]
            n = int(np.linalg.norm(q - p) / SAMPLE)
            if n: out.append(p + (q - p) * (np.arange(1, n + 1) / (n + 1))[:, None])
        for t in self.tris:
            a, b, c = (self.points[i] for i in t)
            n = int(max(np.linalg.norm(b - a), np.linalg.norm(c - a)) / (1.5 * SAMPLE))
            u, v = np.meshgrid(*[np.arange(1, n + 1) / (n + 1)] * 2)
            inner = u + v < 1
            if inner.any(): out.append(a + u[inner][:, None] * (b - a) + v[inner][:, None] * (c - a))
        return np.concatenate(out)

RAY = Vector((.36, .48, .80)).normalized()

def _inside(tree, p):
    """How deep p is inside a closed shape, 0 when outside. A ray from inside leaves an odd number of times."""
    p = Vector(p)
    at, crossings = p, 0
    while True:
        hit = tree.ray_cast(at, RAY)[0]
        if hit is None: break
        crossings += 1
        at = hit + RAY * 1e-5
    return tree.find_nearest(p)[3] if crossings % 2 else 0

def parts_of(me, name="item"):
    """The shapes of a mesh that follows no skeleton."""
    me.calc_loop_triangles()
    ids, pts = np.empty(len(me.polygons), int), np.empty(len(me.vertices) * 3)
    me.attributes["part"].data.foreach_get("value", ids)
    me.vertices.foreach_get("co", pts)
    pts, by_part = pts.reshape(-1, 3), {}
    for t in me.loop_triangles: by_part.setdefault(int(ids[t.polygon_index]), []).append(tuple(t.vertices))
    out = []
    for n, tris in sorted(by_part.items()):
        used = sorted({v for t in tris for v in t})
        to = {v: i for i, v in enumerate(used)}
        out.append(Part(name, n, pts[used], [tuple(to[v] for v in t) for t in tris], name))
    return out

def loose_groups(parts):
    """Shapes that do not hang together with the largest group: (how many, cm to the rest, where), one per loose group."""
    trees, boxes, gap = [p.tree() for p in parts], [(p.points.min(0), p.points.max(0)) for p in parts], GAP / CM
    def distance(i, k):
        if trees[i].overlap(trees[k]): return 0, None
        best = (9, None)
        for a, t in ((i, trees[k]), (k, trees[i])):
            for p in parts[a].points: best = min(best, (0 if _inside(t, p) else t.find_nearest(Vector(p))[3], tuple(p)), key=lambda x: x[0])
        return best
    rest, groups = set(range(len(parts))), []
    while rest:
        found, todo = set(), [min(rest)]
        while todo:
            i = todo.pop()
            found.add(i)
            todo += [k for k in rest - found - set(todo) if (boxes[i][0] - gap < boxes[k][1]).all() and (boxes[k][0] - gap < boxes[i][1]).all() and distance(i, k)[0] <= gap]
        rest -= found
        groups.append(found)
    groups.sort(key=len, reverse=True)
    out = []
    for g in groups[1:]:
        d, at = min((distance(i, k) for i in g for k in groups[0]), key=lambda x: x[0])
        out.append((len(g), d * CM, at))
    return out

class Character:
    def __init__(self, scene):
        self.scene = scene
        self.rig = scene.objects["rig"]
        self.meta = json.loads(scene["agine_meta"])
        self.kind = bodies.of(self.meta)
        self.bones = [b.name for b in self.rig.data.bones]
        self.rest_inv = {b.name: np.array(b.matrix_local.inverted()) for b in self.rig.data.bones}
        self.tracks = {t.name: t for t in self.rig.animation_data.nla_tracks}
        self.body = scene.objects["body"]
        self.gear = {n: scene.objects[n] for n in ("weapon", "shield") if n in scene.objects}
        me = self.body.data
        self.points = self._points(me)
        names = {g.index: g.name for g in self.body.vertex_groups}
        self.weights = np.zeros((len(self.points), len(self.bones)))
        for v in me.vertices:
            for g in v.groups: self.weights[v.index, self.bones.index(names[g.group])] = g.weight
        self.main_bone = [self.bones[i] for i in self.weights.argmax(1)]
        self.parts = self._parts("body", me, np.eye(4), None)
        self.body_index = self._last_index
        self.gear_parts = {n: self._parts(n, o.data, self._gear_rest(n), n) for n, o in self.gear.items()}

    def _points(self, me):
        out = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", out)
        return out.reshape(-1, 3)

    def _gear_rest(self, name):
        m = np.eye(4)
        m[:3, 3] = self.rig.data.bones[name].head_local
        return m

    def _parts(self, owner, me, matrix, bone):
        me.calc_loop_triangles()
        ids = np.empty(len(me.polygons), int)
        me.attributes["part"].data.foreach_get("value", ids)
        pts = self._points(me) @ matrix[:3, :3].T + matrix[:3, 3]
        by_part = {}
        for t in me.loop_triangles: by_part.setdefault(int(ids[t.polygon_index]), []).append(tuple(t.vertices))
        out, self._last_index = [], []
        for n, tris in sorted(by_part.items()):
            used = sorted({v for t in tris for v in t})
            to = {v: i for i, v in enumerate(used)}
            main = bone or self.bones[int(self.weights[used].sum(0).argmax())]
            out.append(Part(owner, n, pts[used], [tuple(to[v] for v in t) for t in tris], main))
            self._last_index.append(used)
        return out

    def frames(self, clip):
        """Yields (frame, movement of each bone from rest as {name: 4x4})."""
        for t in self.tracks.values(): t.mute = t.name != clip
        for f in range(self.kind.clips[clip] + 1):
            self.scene.frame_set(f)
            yield f, {n: np.array(self.rig.pose.bones[n].matrix) @ self.rest_inv[n] for n in self.bones}

    def pose(self, moves):
        stack = np.stack([moves[n] for n in self.bones])
        blend = np.einsum("vb,bij->vij", self.weights, stack)
        blend[self.weights.sum(1) < .01] = np.eye(4)
        return np.einsum("vij,vj->vi", blend[:, :3, :3], self.points) + blend[:, :3, 3]

def _move(m, p): return p @ m[:3, :3].T + m[:3, 3]

def _result(id, ok, value, limit, unit, detail, frames=None, warn_only=False):
    return dict(id=id, ok=bool(ok), value=round(float(value), 2), limit=limit, unit=unit, detail=detail, frames=frames or {}, warn_only=warn_only)

def _motion_checks(c):
    """One pass over all clips for everything that depends on the pose."""
    attack = bodies.attack_of(c.meta)
    with_gear = {"idle", "walk", "run", attack}
    exempt = {k: set(v) for k, v in EXEMPT.items()}
    wrists, wrist = {"forearm.R"}, WRIST
    if c.meta["weapon_type"] in ("heavy", "bow"):
        exempt["weapon"].add("hand.L")
        wrists.add("forearm.L")
        wrist += HEAVY_GAP
    def hold(name):                                                         # where a gear bone is; animals have none
        bone = c.rig.data.bones.get(name)
        return (np.array(bone.head_local), np.array(bone.matrix_local)[:3, 1]) if bone else (None, None)
    (grip, along), (strap, _) = hold("weapon"), hold("shield")              # along: from the grip toward the business end
    def on(bones): return c.weights[:, [c.bones.index(x) for x in bones]].sum(1) >= .3       # at a joint a point belongs to both sides
    free = {n: on(exempt[n]) for n in c.gear}
    held_by = {"weapon": (on(wrists), grip, wrist), "shield": (on({"upper_arm.L"}), strap, STRAP)} if c.gear else {}
    paws = {names[0] for names in c.kind.ends.values()}
    soles = [i for i, b in enumerate(c.main_bone) if b in paws and c.points[i, 2] < .006]
    cloth = [i for i, p in enumerate(c.parts) if (c.weights[c.body_index[i]].sum(0)[[c.bones.index("thigh.L"), c.bones.index("thigh.R")]] > .05).all()]
    legs = [i for i, p in enumerate(c.parts) if p.bone[:-2] in ("thigh", "shin") and i not in cloth]
    gear_samples = {n: np.concatenate([p.samples() for p in parts]) for n, parts in c.gear_parts.items()}
    gear_trees = {n: [(p.tree(), p.points.min(0), p.points.max(0)) for p in parts] for n, parts in c.gear_parts.items()}
    speeds = c.rig["speeds"].to_dict()

    low, hits, sunk = (0, ""), {}, (0, "")
    low_frames, hit_frames, sunk_frames, slips = {}, {}, {}, {"walk": [], "run": []}
    crossed = total = 0
    for clip in c.kind.clips:
        if clip not in c.tracks: continue
        before = None
        for f, moves in c.frames(clip):
            pts = c.pose(moves)
            i = int(pts[:, 2].argmin())
            depth = -pts[i, 2] * CM
            if depth > low[0]: low = (depth, f"{c.main_bone[i]} is {depth:.1f} cm below the floor, worst in {clip} frame {f}")
            if depth > FLOOR: low_frames.setdefault(clip, []).append(f)

            if clip in slips:
                now = pts[soles]
                if before is not None and len(soles):
                    down = (before[:, 2] < .004) & (now[:, 2] < .004)
                    slips[clip] += list(np.abs((now[down, 1] - before[down, 1]) * FPS - speeds[clip]) * CM)
                before = now
                if cloth and f % 2 == 0:
                    total += 1
                    trees = [c.parts[i].tree(pts[c.body_index[i]]) for i in cloth]
                    crossed += any(t.overlap(c.parts[k].tree(pts[c.body_index[k]])) for t in trees for k in legs)

            if clip in with_gear:
                worst = 0
                for n in c.gear:
                    arm, center, close = held_by[n]
                    held = _move(moves[n], gear_samples[n])
                    k = int(held[:, 2].argmin())
                    depth = -held[k, 2] * CM
                    if depth > sunk[0]:
                        up = round(float((gear_samples[n][k] - grip) @ along) * CM)
                        where = f": its point {abs(up)} cm {'above' if up > 0 else 'below'} the grip" if n == "weapon" else ""
                        sunk = (depth, f"{n} goes {depth:.1f} cm below the floor in {clip} frame {f}{where}")
                    if depth > GEAR_FLOOR: sunk_frames.setdefault(clip, []).append(f)
                    back = np.linalg.inv(moves[n])
                    for i, part in enumerate(c.parts):
                        rows = c.body_index[i]
                        if free[n][rows].all(): continue
                        mine = pts[rows]
                        local = _move(back, mine)
                        touching = []                           # depth, and the point in the gear's own space
                        inside = np.flatnonzero(((held > mine.min(0)) & (held < mine.max(0))).all(1))
                        if len(inside):
                            tree = part.tree(mine)
                            touching += [(_inside(tree, held[k]), gear_samples[n][k]) for k in inside]
                        for tree, lo, hi in gear_trees[n]:
                            touching += [(_inside(tree, p), p) for p in local[((local > lo) & (local < hi)).all(1)]]
                        for depth, p in sorted((t for t in touching if t[0] > 0), key=lambda t: -t[0]):
                            closest = np.linalg.norm(local - p, axis=1).argmin()
                            r = rows[closest]                   # one shape can span a whole arm, so ask the touched point
                            if free[n][r] or (arm[r] and np.linalg.norm(p - center) <= close): continue
                            bone = c.main_bone[r]
                            depth *= CM
                            worst = max(worst, depth)
                            if depth > hits.get((n, bone), (0,))[0]:
                                at = c.points[rows][closest]
                                up = round(float((p - grip) @ along) * CM)
                                what = f"its point {abs(up)} cm {'above' if up > 0 else 'below'} the grip" if n == "weapon" else "it"
                                hits[n, bone] = (depth, f"{n} is {depth:.1f} cm inside {bone} in {clip} frame {f}: {what} meets the body near ({at[0]:.2f}, {at[1]:.2f}, {at[2]:.2f})")
                            break
                if worst > DEPTH: hit_frames.setdefault(clip, []).append(f)

    medians = {k: statistics.median(v) if v else 0 for k, v in slips.items()}
    worst = max(medians, key=medians.get)
    for foot, names in c.kind.ends.items():
        rows = [i for i, b in enumerate(c.main_bone) if b in names]
        up = c.points[rows, 2].min() * CM if rows else 0
        if up > max(FLOOR, low[0]): low = (up, f"the {foot} floats {up:.1f} cm above the floor")
    ranked = sorted(hits.values(), reverse=True)
    hit = ranked[0][0] if ranked else 0
    touching = "; ".join(text for depth, text in ranked[:4] if depth > DEPTH)
    share = crossed / total if total else 0
    return [
        _result("floor", low[0] <= FLOOR, low[0], FLOOR, "cm", low[1] or "feet stay on the floor", low_frames),
        _result("slide", medians[worst] <= SLIDE, medians[worst], SLIDE, "cm/s", f"planted feet slip {medians[worst]:.1f} cm/s in {worst}"),
        _result("gear_body", hit <= DEPTH, hit, DEPTH, "cm", touching or "gear is clear of the body", hit_frames),
        _result("gear_floor", sunk[0] <= GEAR_FLOOR, sunk[0], GEAR_FLOOR, "cm", sunk[1] if sunk[0] > GEAR_FLOOR else "gear stays above the floor", sunk_frames),
        _result("cloth_legs", share <= CLOTH, share, CLOTH, "share of frames", f"legs cross the hanging cloth in {share:.0%} of walk and run frames", warn_only=True),
    ]

def _loose(c):
    parts = c.parts + [p for ps in c.gear_parts.values() for p in ps]
    trees = [p.tree() for p in parts]
    boxes = [(p.points.min(0), p.points.max(0)) for p in parts]
    gap = GAP / CM
    def distance(i, k):
        """Smallest distance between two shapes, and where."""
        if trees[i].overlap(trees[k]): return 0, None
        best = (9, None)
        for a, t in ((i, trees[k]), (k, trees[i])):
            for p in parts[a].points:
                best = min(best, (0 if _inside(t, p) else t.find_nearest(Vector(p))[3], tuple(p)))
        return best
    def group(start, rest):
        """Everything in rest that hangs together with start."""
        found, todo = {start}, [start]
        while todo:
            i = todo.pop()
            for k in rest - found:
                if (boxes[i][0] - gap < boxes[k][1]).all() and (boxes[k][0] - gap < boxes[i][1]).all() and distance(i, k)[0] <= gap:
                    found.add(k)
                    todo.append(k)
        return found
    def above(bones):
        """The bones a group should hang from: its topmost bone and that bone's parents."""
        chain = min(([b] + [p.name for p in c.rig.data.bones[b].parent_recursive] for b in bones), key=len)
        return set(chain)
    root = max(range(len(c.parts)), key=lambda i: c.weights[c.body_index[i]][:, [c.bones.index(b) for b in TORSO]].sum())
    everything = set(range(len(parts)))
    attached = group(root, everything)
    rest, notes = everything - attached, []
    while rest:
        loose = group(min(rest), rest)
        rest -= loose
        near = [k for k in attached if parts[k].bone in above({parts[i].bone for i in loose})] or attached
        (d, (x, y, z)), k = min((distance(i, k), k) for i in loose for k in near)
        bones = ", ".join(sorted({parts[i].bone for i in loose}))
        what = f"1 shape ({bones}) is" if len(loose) == 1 else f"{len(loose)} shapes that hold together ({bones}) are"
        notes.append(f"{what} {d * CM:.1f} cm from {parts[k].bone}, closest near ({x:.2f}, {y:.2f}, {z:.2f})")
    more = f"; and {len(notes) - 4} more" if len(notes) > 4 else ""
    return _result("loose_parts", not notes, len(notes), 0, "groups", "; ".join(notes[:4]) + more or "every part is attached")

def palette_used(objects, palette):
    """An image that was painted has the preset's columns several times, see recolor.py."""
    n, bad = len(palette), 0
    for ob in objects:
        wide = next(x.image.size[0] for m in ob.data.materials for x in m.node_tree.nodes if x.type == "TEX_IMAGE")
        n = wide if wide % len(palette) == 0 else len(palette)
        uv = ob.data.uv_layers[0].uv
        for poly in ob.data.polygons:
            for l in poly.loop_indices:
                x, y = uv[l].vector.x * n, uv[l].vector.y * SHADES
                if not (0 < x < n and 0 < y < SHADES and abs(x % 1 - .5) < .02 and abs(y % 1 - .5) < .02):
                    bad += 1
                    break
    return _result("palette", bad == 0, bad, 0, "faces", f"{bad} faces use a color outside the palette" if bad else "all colors come from the palette")

def triangles_used(tris, target):
    """Far fewer triangles than chosen is worth a word, but no failure: padding a simple shape helps nobody."""
    share = tris / target
    return _result("triangles_used", share >= USED, share, USED, "share", f"only {tris} of the {target} triangles the user chose are used", warn_only=True)

def run_checks(scene, budget, palette, target=None):
    c = Character(scene)
    unweighted = int((c.weights.sum(1) < .99).sum())
    tris = sum(len(o.data.loop_triangles) for o in (c.body, *c.gear.values()))
    lengths = {n: int(t.strips[0].action_frame_end) for n, t in c.tracks.items() if len(t.strips)}
    clips = c.kind.clips
    wrong = [n for n in clips if lengths.get(n) != clips[n]]
    short = c.rig["leg_shortfall"].to_dict()
    worst = max(short, key=short.get)
    return _motion_checks(c) + [
        _result("leg_reach", short[worst] * CM <= REACH, short[worst] * CM, REACH, "cm", f"legs fall {short[worst] * CM:.1f} cm short in {worst}"),
        _loose(c),
        _result("weights", unweighted == 0, unweighted, 0, "points", f"{unweighted} points follow no bone" if unweighted else "every point follows a bone"),
        palette_used((c.body, *c.gear.values()), palette),
        _result("triangles", tris <= budget, tris, budget, "triangles", f"{tris} of {budget} triangles"),
        _result("clips", not wrong, len(wrong), 0, "clips", f"missing or wrong length: {', '.join(wrong)}" if wrong else f"all {len(clips)} clips are present"),
    ] + ([triangles_used(tris, target)] if target else [])
