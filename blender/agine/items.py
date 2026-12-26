"""Weapons, shields and other things that are made on their own: how they lie in a hand, and what is checked."""
import numpy as np
from mathutils import Matrix, Vector
from . import bodies, checks, motion, rig
from .checks import CM, SAMPLE, _inside, _result
from .mesh import Model, R, T
from .palette import Palette

KINDS = ("weapon", "shield", "item")
WEAPONS = ("one_handed", "heavy", "bow")
SIZE = {"weapon": (.15, 2.2), "shield": (.2, 1.4), "item": (.03, 3)}        # longest side in meters
GRIP = {"weapon": .045, "item": .05}                                        # how thick what the hand closes around may be
BACK, STRAP, ARM = .10, .13, .075                                           # a shield stays this far out, except for its strap, which has to reach the arm
BASE = .005
FIST, SHOWS = (.05, .07, .055), .6                                         # half the size of a large hand, and how much of a held item has to stick out of it

def slot(meta):
    """The bone it hangs on, or None for something that stands on the floor."""
    return "shield" if meta["body"] == "shield" else "weapon" if meta["held"] else None

def into_hand(meta):
    """From upright, as items are drawn, to how a character's own gear lies: weapons point ahead, shields face outward."""
    return R(90, "Z") if meta["body"] == "shield" else R(90, "X")

def standing(ob, meta):
    """Where to show it: on the floor, and a weapon with its broad side to the front."""
    turn = R(90, "Z") if meta["body"] == "weapon" else Matrix.Identity(4)
    return T(0, 0, -min(v.co.z for v in ob.data.vertices)) @ turn

def _held_at(trees, z):
    """How far the surface is from a point on the grip's axis: positive inside a shape, negative outside all."""
    p = Vector((0, 0, z))
    deep = max(_inside(t, p) for t in trees)
    return deep or -min(t.find_nearest(p)[3] for t in trees)

def _grip(meta, parts):
    trees = [p.tree() for p in parts]
    if meta["body"] == "shield":
        pts = np.concatenate([p.samples() for p in parts])
        near = min(t.find_nearest(Vector((0, 0, 0)))[3] for t in trees)
        far = pts[(pts[:, 1] > -BACK) & (np.linalg.norm(pts, axis=1) > STRAP)]
        if len(far):
            x, y, z = far[far[:, 1].argmax()]
            return _result("grip", False, (y + BACK) * CM, 0, "cm", f"the shield reaches {(y + BACK) * CM:.1f} cm too far back, at ({x:.2f}, {y:.2f}, {z:.2f}), where the arm is. Keep everything but the strap at y <= -{BACK + .02:.2f}")
        return _result("grip", near <= ARM, near * CM, ARM * CM, "cm", f"the closest part is {near * CM:.1f} cm from the origin, where the arm is. Add a strap that reaches in from the back of the shield" if near > ARM else "the strap reaches the arm")
    most = GRIP[meta["body"]]
    for z, hand in ((0, "the hand"), *(((-motion.HEAVY_GAP, "the second hand"),) if meta["weapon_type"] == "heavy" else ())):
        d = _held_at(trees, z)
        if d < -.01: return _result("grip", False, -d * CM, 1, "cm", f"nothing is at (0, 0, {z:g}), where {hand} holds it: the closest part is {-d * CM:.1f} cm away")
        if d > most: return _result("grip", False, d * CM, most * CM, "cm", f"at (0, 0, {z:g}), where {hand} holds it, it is {d * CM:.1f} cm to the surface, too thick to close a hand around. At most {most * CM:g}")
    return _result("grip", True, 0, most * CM, "cm", "it can be held")

def _visible(parts):
    out = total = 0
    for p in parts:
        tri = p.points[np.array(p.tris)]
        area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        total += area.sum()
        out += area[(np.abs(tri.mean(1)) > FIST).any(1)].sum()
    share = out / total
    return _result("visible", share >= SHOWS, share * 100, SHOWS * 100, "%", "enough of it shows" if share >= SHOWS else f"{100 - share * 100:.0f}% of it is hidden in the hand. Make it larger, and put what people should see above z = {FIST[2]:.2f}")

def _base(points):
    low, high = points.min(0), points.max(0)
    x, y = (low + high)[:2] / 2
    off, room = max(abs(x), abs(y)), max(.02, (high - low)[:2].max() * .15)
    if abs(low[2]) > BASE: return _result("base", False, abs(low[2]) * CM, BASE * CM, "cm", f"it has to stand on z = 0, but its lowest point is at z = {low[2]:.3f}")
    return _result("base", off <= room, off * CM, room * CM, "cm", f"its middle is at ({x:.2f}, {y:.2f}), but has to be at the origin" if off > room else "it stands on the floor")

def run_checks(ob, meta, preset):
    parts = checks.parts_of(ob.data)
    points = np.concatenate([p.points for p in parts])
    sides, tris, budget = np.ptp(points, axis=0), len(ob.data.loop_triangles), preset["triangle_budget"]
    low, high = SIZE[meta["body"]]
    loose = checks.loose_groups(parts)
    notes = [f"{f'{n} shapes that hold together are' if n > 1 else '1 shape is'} {d:.1f} cm from the rest, closest near ({at[0]:.2f}, {at[1]:.2f}, {at[2]:.2f})" for n, d, at in loose[:4]]
    return [
        _result("size", low <= sides.max() <= high, sides.max(), high, "m", f"the longest side is {sides.max():.2f} m, from {low} to {high} is possible"),
        _base(points) if slot(meta) is None else _grip(meta, parts),
        _result("loose_parts", not loose, len(loose), 0, "groups", "; ".join(notes) or "every part is attached"),
        checks.palette_used([ob], preset["palette"]),
        _result("triangles", tris <= budget, tris, budget, "triangles", f"{tris} of {budget} triangles"),
    ] + ([_visible(parts)] if meta["body"] == "item" and slot(meta) else []) + ([checks.triangles_used(tris, preset["triangle_target"])] if preset.get("triangle_target") else [])

# ---- somebody to hold it ----

def mannequin():
    """A plain grey person of average build, to show how large something is and how it lies in the hand."""
    b = rig.measure(leg=.62, shoulder_x=.25, torso=.44, arm=.56, hip_x=.11)
    arm = rig.skeleton(b, "rig")
    m = Model(Palette({"light": "B9BEC6", "dark": "8B929C"}), "mannequin_")
    m.loft([(b["hip_z"] - .04, .13, .10), (b["spine_z"], .13, .10), (b["chest_z"] + .08, .18, .12), (b["neck_z"] - .04, .20, .11), (b["neck_z"], .08, .07)], "light", "chest", sides=10, p=2.6)
    m.loft([(b["neck_z"] - .02, .05, .05), (b["neck_z"] + .08, .05, .05)], "dark", "neck")
    m.loft([(b["neck_z"] + .05, .08, .09), (b["neck_z"] + .12, .12, .13), (b["neck_z"] + .26, .125, .135), (b["neck_z"] + .33, .07, .08)], "light", "head", sides=10)
    for S, s in (("L", 1), ("R", -1)):
        x, h, elbow, knee = s * b["shoulder"][0], s * b["hip_x"], {f"upper_arm.{S}": .5, f"forearm.{S}": .5}, {f"thigh.{S}": .5, f"shin.{S}": .5}
        m.loft([(b["wrist_z"] - .02, .036, .04, x, 0, f"forearm.{S}"), (b["elbow_z"], .045, .045, x, 0, elbow), (b["shoulder"][1] - .03, .058, .058, x, 0, f"upper_arm.{S}"), (b["shoulder"][1] + .05, .03, .03, x, 0, f"upper_arm.{S}")], "light", sides=8)
        m.block((.075, .085, .13), "dark", f"hand.{S}", T(x, 0, b["wrist_z"] - rig.PALM), c=.02)
        m.loft([(b["ankle"] - .03, .05, .055, h, 0, f"shin.{S}"), (b["knee_z"], .062, .065, h, 0, knee), (b["hip_z"] + .02, .085, .09, h, 0, f"thigh.{S}")], "light", sides=8)
        m.block((.12, .325, .11), "dark", f"foot.{S}", T(h, -.0525, .055), c=.02, top=(.8, .7))
    return arm, b, m.to_object("body", arm)

def give(ob, meta, arm):
    """A copy of the item on the mannequin's bone, where a character's own gear would be."""
    name = slot(meta)
    copy = ob.copy()
    copy.data = ob.data.copy()
    copy.data.transform(into_hand(meta))
    copy.name = name
    ob.users_collection[0].objects.link(copy)
    copy.parent, copy.parent_type, copy.parent_bone = arm, "BONE", name
    return copy

def in_hand(scene):
    """How it goes with the shared animations. Characters differ, so this is only for information."""
    bad = [c for c in checks._motion_checks(checks.Character(scene)) if c["id"] in ("gear_body", "gear_floor") and not c["ok"]]
    return _result("in_hand", not bad, len(bad), 0, "checks", "in the hand of a person of average build, " + "; ".join(c["detail"] for c in bad) if bad else "it goes well with the animations", warn_only=True)
