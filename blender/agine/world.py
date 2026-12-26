"""Buildings, nature, vehicles and props: their moving parts and clips, and what is checked."""
import math
import bmesh, bpy
import numpy as np
from mathutils import Matrix, Vector
from . import checks
from .checks import CM, _inside, _result
from .motion import FPS

KINDS = ("building", "nature", "vehicle", "prop")
MOVES = {"building": ("open", "spin", "sway"), "nature": ("sway",), "vehicle": ("roll", "spin", "open", "sway", "aim"), "prop": ("open", "spin", "sway", "aim")}
SIZE = {"building": (1.5, 60), "nature": (.05, 30), "vehicle": (.6, 40), "prop": (.1, 10)}      # longest side in meters
MOST = 16                                       # moving parts
LOOPS = ("drive", "spin", "sway", "aim")        # "open" plays once
CLIPS = ("drive", "spin", "sway", "aim", "open")
BASE, SINK = .005, .02
ROUND, ROLLS = .08, .06                         # how uneven a wheel may be, and how far from the floor its axle may be off, as shares of its radius
HINGE, MIDDLE, WALL = .3, .15, .4               # a door hangs on its edge, a propeller turns about its middle, and an open door is not inside a wall

def kind_of(meta): return meta["body"] if meta.get("body") in KINDS else None

# ---- what the script says ----

def contract(meta, moving, fail):
    """Checks what belongs together, and returns what is kept about the parts."""
    kind = meta["kind"]
    for p in moving.values():
        if p["move"] not in MOVES[kind]: fail(f'"{p["name"]}" cannot "{p["move"]}": the parts of a {kind} can only {" or ".join(MOVES[kind])}')
    if len(moving) > MOST: fail(f"there are {len(moving)} moving parts, but at most {MOST} are possible. Let only those move that a player notices")
    if kind == "vehicle":
        wheels, have = meta.get("wheels"), sum(p["move"] == "roll" for p in moving.values())
        if type(wheels) is not int or wheels < 0: fail('META of a vehicle needs "wheels", the number of wheels it stands on: 4 for a car, 0 for a boat')
        if wheels != have: fail(f'META says "wheels": {wheels}, but {have} parts have move="roll". Draw each wheel that touches the floor in its own `with m.part("wheel_front_left", at=..., move="roll")`')
    return {"wheels": meta["wheels"]} if kind == "vehicle" else {}

# ---- objects and clips ----

def split(ob, moving):
    """Makes an object of every moving part, a child of the first one, with its origin on the pivot."""
    made = []
    for p in moving.values():
        copy = bpy.data.objects.new(p["name"], ob.data.copy())
        copy.data.name = p["name"]
        ob.users_collection[0].objects.link(copy)
        _keep(copy.data, lambda n: p["shapes"][0] <= n < p["shapes"][1])
        copy.data.transform(Matrix.Translation(-Vector(p["at"])))
        copy.parent, copy.location = ob, p["at"]
        copy["move"] = {k: p[k] for k in ("move", "axis", "angle")}
        made.append(copy)
    if made: _keep(ob.data, lambda n: not any(p["shapes"][0] <= n < p["shapes"][1] for p in moving.values()))
    if not len(ob.data.polygons): raise ValueError("every shape is in a moving part. Something has to stand still and hold them")
    bpy.context.view_layer.update()
    return made

def _keep(me, wanted):
    bm = bmesh.new()
    bm.from_mesh(me)
    part = bm.faces.layers.int["part"]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not wanted(f[part])], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(me)
    bm.free()

def movers(ob):
    """The moving parts of a finished model, by name."""
    return sorted((o for o in ob.children if "move" in o), key=lambda o: o.name)

def _points(ob):
    out = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", out)
    return out.reshape(-1, 3)

AXES = {"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}
def _around(ob):
    """How far each point is from the axis the part turns about."""
    return np.linalg.norm(np.cross(_points(ob), AXES[ob["move"]["axis"]]), axis=1)

def rolling(ob):
    """A wheel's height above the floor at every angle, measured from its axle: the average and the largest difference."""
    p, a = _points(ob)[:, 1:], np.radians(np.arange(0, 360, 3))
    down = (p @ np.stack([np.cos(a), np.sin(a)])).max(0)
    return down.mean(), np.ptp(down)

def clip_of(kind, move): return "drive" if move == "roll" or (kind == "vehicle" and move in ("spin", "sway")) else move

def plan(ob, kind):
    """The clips: {name: (last frame, {part: angle in degrees at a frame})}, and the speed that fits "drive"."""
    parts, clips, speed = movers(ob), {}, None
    for clip in CLIPS:
        mine = [p for p in parts if clip_of(kind, p["move"]["move"]) == clip]
        if not mine: continue
        moves = {p["move"]["move"] for p in mine}
        radii = {p.name: rolling(p)[0] for p in mine if p["move"]["move"] == "roll"}
        turns, last = {}, 4 * FPS
        if clip == "open": last = FPS
        elif radii:
            # whole turns for every wheel, or the loop would jump; the largest one turns once a second
            most = max(radii.values())
            def slip(k): return max(abs(round(k * most / r) * r / (k * most) - 1) for r in radii.values())
            k = min((2, 3, 4, 5, 6), key=lambda k: (round(slip(k), 2), k))
            last, turns, speed = k * FPS, {n: max(1, round(k * most / r)) for n, r in radii.items()}, 2 * math.pi * most
        elif "spin" in moves and all(_around(p).max() < 1.2 for p in mine if p["move"]["move"] == "spin"): last = 2 * FPS
        for p in mine:                              # small ones turn faster
            if p["move"]["move"] == "spin": turns[p.name] = max(1, round(last / FPS * min(2, .6 / _around(p).max())))
        def angle(p, i, last=last, turns=turns):
            m = p["move"]
            if m["move"] in ("roll", "spin"): return lambda f: 360 * turns[p.name] * f / last
            if m["move"] == "open": return lambda f: m["angle"] * (3 - 2 * min(1, f / (last - 5))) * min(1, f / (last - 5)) ** 2
            late = i * .8 if m["move"] == "sway" else 0                                     # not all in step
            return lambda f: m["angle"] * math.sin(2 * math.pi * f / last + late)
        clips[clip] = (last, {p.name: angle(p, i) for i, p in enumerate(mine)})
    return clips, speed

def animate(ob, kind):
    """Writes the clips as tracks on each moving part. At rest everything is closed and straight."""
    clips, speed = plan(ob, kind)
    bpy.context.scene.render.fps = FPS
    for p in movers(ob):
        data = p.animation_data_create()
        for clip, (last, angles) in clips.items():
            if p.name not in angles: continue
            data.action = action = bpy.data.actions.new(clip)
            for f in range(last + 1):
                p.rotation_euler = [math.radians(angles[p.name](f)) if a == p["move"]["axis"] else 0 for a in "XYZ"]
                p.keyframe_insert("rotation_euler", frame=f)
            track = data.nla_tracks.new()
            track.name, track.mute = clip, True
            track.strips.new(clip, 0, action)
        data.action = None
        p.rotation_euler = (0, 0, 0)
    return clips, speed

def pose(ob):
    """For render.sheet: shows one frame of one clip, or everything at rest."""
    def to(clip, frame):
        for p in movers(ob):
            for t in p.animation_data.nla_tracks: t.mute = t.name != clip
            if all(t.mute for t in p.animation_data.nla_tracks): p.rotation_euler = (0, 0, 0)
        bpy.context.scene.frame_set(frame)
    return to

def finish(ob, meta, moving):
    """Everything after the script has drawn. Returns what is kept about it."""
    split(ob, moving)
    clips, speed = animate(ob, meta["kind"])
    return {"moving": [{**p["move"].to_dict(), "name": p.name, "at": [round(v, 4) for v in p.location]} for p in movers(ob)],
            "clips": {c: last for c, (last, _) in clips.items()}, **({"drive": round(speed, 2)} if speed else {})}

# ---- checks ----

def shapes(ob):
    """Every shape in its place, also those of moving parts."""
    out = checks.parts_of(ob.data)
    for p in movers(ob):
        for s in checks.parts_of(p.data, p.name):
            s.points = s.points + np.array(p.location)
            out.append(s)
    return out

def _base(ob, kind, points):
    rest = [_points(ob), *(_points(p) + np.array(p.location) for p in movers(ob) if p["move"]["move"] != "roll")]
    low, wheels = min(float(p[:, 2].min()) for p in rest), any(p["move"]["move"] == "roll" for p in movers(ob))
    if low < -BASE: return _result("base", False, -low * CM, BASE * CM, "cm", f"it goes {-low * CM:.1f} cm through the floor. Everything has to be at z >= 0")
    if low > BASE and not wheels: return _result("base", False, low * CM, BASE * CM, "cm", f"it has to stand on z = 0, but its lowest point is at z = {low:.3f}")
    # a tree may lean, and the sails of a windmill stick out: then only the middle of what is near the floor has to be right
    foot = points[points[:, 2] <= .1 * points[:, 2].max()]
    x, y = min(((p.min(0) + p.max(0))[:2] / 2 for p in ([points] if kind == "vehicle" else [foot] if kind == "nature" else [foot, points])), key=lambda c: max(abs(c)))
    off, room = max(abs(x), abs(y)), max(.03, (points.max(0) - points.min(0))[:2].max() * .12)
    return _result("base", off <= room, off * CM, room * CM, "cm", f"its middle is at ({x:.2f}, {y:.2f}), but has to be at the origin" if off > room else "it stands on the floor")

def _wheels(ob):
    bad = []
    for p in movers(ob):
        if p["move"]["move"] != "roll": continue
        r, uneven = rolling(p)
        gap = p.location.z - r
        if uneven > ROUND * r: bad.append((uneven / r, f"{p.name} is not round about its axle: its edge is between {(r - uneven / 2) * CM:.0f} and {(r + uneven / 2) * CM:.0f} cm away. Center it on (0, 0, 0) and give it at least 10 sides"))
        elif abs(gap) > max(.01, ROLLS * r): bad.append((abs(gap) / r, f"{p.name} {'hangs above' if gap > 0 else 'sinks into'} the floor by {abs(gap) * CM:.1f} cm. Its radius is {r:.3f}, so its pivot has to be at z = {r:.3f}"))
    return _result("wheels", not bad, len(bad), 0, "wheels", "; ".join(b for _, b in bad) or "every wheel is round and stands on the floor")

def _turned(p, degrees): return _points(p) @ np.array(Matrix.Rotation(math.radians(degrees), 3, p["move"]["axis"])).T + np.array(p.location)

def _hinges(ob, clips):
    bad, trees = [], None
    for p in movers(ob):
        m, away = p["move"], _around(p)
        tri = np.array([_points(p)[list(t.vertices)] for t in _triangles(p)])
        area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        middle = np.average(tri.mean(1), axis=0, weights=area)
        off = np.linalg.norm(np.cross(middle, AXES[m["axis"]])) / max(away.max(), 1e-6)
        if m["move"] == "open" and off < HINGE: bad.append(f"{p.name} turns about its middle. Put `at` on the edge with the hinges, and draw the part to one side of (0, 0, 0)")
        if m["move"] == "spin" and off > MIDDLE: bad.append(f"{p.name} does not turn about its middle, which is {off * away.max() * CM:.0f} cm from the axis {m['axis']}. Move `at` there")
        if m["move"] == "roll": continue
        last, angles = next((last, a[p.name]) for last, a in clips.values() if p.name in a)
        sunk = -min(_turned(p, angles(f))[:, 2].min() for f in range(0, last + 1, 3))
        if sunk > SINK: bad.append(f"{p.name} goes {sunk * CM:.0f} cm through the floor when it moves")
        if m["move"] == "open":
            trees = trees or [s.tree() for s in checks.parts_of(ob.data)]
            at = _turned(p, m["angle"])
            corners = np.concatenate([at, *(at[list(t.vertices)].mean(0)[None] for t in _triangles(p))])
            hidden = np.mean([any(_inside(t, c) > .01 for t in trees) for c in corners])
            if hidden > WALL: bad.append(f"{p.name} is {hidden * 100:.0f}% inside other shapes when it is open. It probably opens to the wrong side: try angle={-m['angle']:g}")
    return _result("moving_parts", not bad, len(bad), 0, "parts", "; ".join(bad) or "every part moves freely")

def _triangles(ob): ob.data.calc_loop_triangles(); return ob.data.loop_triangles

def run_checks(ob, meta, preset):
    kind, parts, all_ = meta["body"], shapes(ob), [ob, *movers(ob)]
    points = np.concatenate([p.points for p in parts])
    longest, tris, budget = np.ptp(points, axis=0).max(), sum(len(_triangles(o)) for o in all_), preset["triangle_budget"]
    low, high = SIZE[kind]
    loose = checks.loose_groups(parts)
    notes = [f"{f'{n} shapes that hold together are' if n > 1 else '1 shape is'} {d:.1f} cm from the rest, closest near ({at[0]:.2f}, {at[1]:.2f}, {at[2]:.2f})" for n, d, at in loose[:4]]
    return [
        _result("size", low <= longest <= high, longest, high, "m", f"the longest side is {longest:.2f} m, from {low} to {high} is possible for a {kind}"),
        _base(ob, kind, points),
        *([_wheels(ob)] if meta.get("wheels") else []),
        *([_hinges(ob, plan(ob, kind)[0])] if len(all_) > 1 else []),
        _result("loose_parts", not loose, len(loose), 0, "groups", "; ".join(notes) or "every part is attached"),
        checks.palette_used(all_, preset["palette"]),
        _result("triangles", tris <= budget, tris, budget, "triangles", f"{tris} of {budget} triangles"),
    ] + ([checks.triangles_used(tris, preset["triangle_target"])] if preset.get("triangle_target") else [])

def size(ob):
    """Width, length from front to back, and height, in meters."""
    return [round(float(v), 2) for v in np.ptp(np.concatenate([p.points for p in shapes(ob)]), axis=0)]

# ---- pictures ----

def shots(clips):
    """Beside a person, then two moments of every clip. Always whole rows of four."""
    out = []
    for clip, last in clips.items():
        a, b, view = {"drive": (2, 6, 60), "spin": (0, last // 5, 20), "open": (last // 2, last, 20), "sway": (last // 4, last * 3 // 4, 0), "aim": (last // 4, last * 3 // 4, 35)}[clip]
        out += [(clip, a, view), (clip, b, view)]
    beside = [("", 0, 0), ("", 0, 35), ("", 0, 180), ("", 0, 90)]
    return beside[:2 + (len(out) + 2) % 4] + out
