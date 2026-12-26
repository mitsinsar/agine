"""Four-legged animals: measurements, the one skeleton they share, and their clips. Faces -Y; left is +X.

Leg bones have the names of the human ones: upper_arm, forearm and hand in front; thigh, shin and foot behind.
Poses are written in leg lengths. rx(+) lowers the front end of anything that points forward, and lifts a tail.
"""
import math
import bpy
from mathutils import Matrix, Vector
from .motion import EASE, _fit, _gait_foot, _keyed, _style, lowered, rx, ry, rz, write_clips

RANGES = {"leg": (.30, .95), "length": (.35, 1.6), "hip_x": (.05, .28), "neck": (.05, .80), "neck_angle": (-20, 85), "head": (.14, .60),
          "tail": (.05, 1.0), "tail_angle": (-80, 80)}
CLIPS = {"idle": 60, "walk": 36, "run": 16, "attack_bite": 38}
GAIT = {"walk": dict(stride=.30, stance=.62), "run": dict(stride=.40, stance=.34)}
FIT = {"stance_width": (0, .08), "neck_lift": (-30, 30)}
FIT_DEFAULT = {"stance_width": 0, "neck_lift": 0}
# joints as (behind the leg's top, height), in leg lengths
BACK = dict(joint=(-.16, .58), ankle=(.10, .26), bends=-1)
FRONT = dict(joint=(.14, .56), ankle=(0, .17), bends=1)

def measure(**given):
    for name, (lo, hi) in RANGES.items():
        if not lo <= given[name] <= hi: raise ValueError(f"{name} is {given[name]}, but must be from {lo} to {hi}")
    L, length = given["leg"], given["length"]
    if length < .9 * L: raise ValueError(f"length {length} is too short for leg {L}: the paws would run into each other. Use at least 0.9 * leg")
    if length > 3.2 * L: raise ValueError(f"length {length} is too long for leg {L}: the legs could not reach the floor in the bite. Use at most 3.2 * leg")
    front, back, spine = -length / 2, length / 2, L * 1.06
    a, t = math.radians(given["neck_angle"]), math.radians(given["tail_angle"])
    neck = (front - .02, spine + .02)
    head = (neck[0] - given["neck"] * math.cos(a), neck[1] + given["neck"] * math.sin(a))
    tail = [(back + .04 + given["tail"] * k / 3 * math.cos(t), spine + given["tail"] * k / 3 * math.sin(t)) for k in range(4)]
    return dict(given, front_y=front, back_y=back, spine_z=spine, neck_at=neck, head_at=head, jaw_at=(head[0] - .22 * given["head"], head[1] - .20 * given["head"]),
                nose_y=head[0] - given["head"], tail_at=tail, shoulder=(front, L), elbow=(front + .14 * L, .56 * L), wrist=(front, .17 * L),
                hip=(back, L), knee=(back - .16 * L, .58 * L), hock=(back + .10 * L, .26 * L), front_paw=front, back_paw=back + .10 * L,
                toe=.10 * L + .05, heel=.04 * L + .01)

def skeleton(b, name):
    ob = bpy.data.objects.new(name, bpy.data.armatures.new(name))
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    edit = ob.data.edit_bones
    def bone(n, head, tail, parent=None, x=0):
        e = edit.new(n)
        e.head, e.tail, e.roll = (x, *head), (x, *tail), 0
        if parent: e.parent = edit[parent]
    z, back, L = b["spine_z"], b["back_y"], b["length"]
    bone("root", (0, 0), (.2, 0))
    bone("hips", (back, z), (back - .25 * L, z), "root")
    bone("spine", (back - .25 * L, z), (back - .62 * L, z), "hips")
    bone("chest", (back - .62 * L, z), (b["front_y"], z), "spine")
    bone("neck", b["neck_at"], b["head_at"], "chest")
    (hy, hz), (jy, jz) = b["head_at"], b["jaw_at"]
    bone("head", (hy, hz), (b["nose_y"], hz), "neck")
    bone("jaw", (jy, jz), (b["nose_y"], jz), "head")
    for k, parent in enumerate(("hips", "tail_1", "tail_2")): bone(f"tail_{k + 1}", b["tail_at"][k], b["tail_at"][k + 1], parent)
    for S, s in (("L", 1), ("R", -1)):
        x = s * b["hip_x"]
        for names, points, paw, parent in ((("upper_arm", "forearm", "hand"), ("shoulder", "elbow", "wrist"), "front_paw", "chest"),
                                           (("thigh", "shin", "foot"), ("hip", "knee", "hock"), "back_paw", "hips")):
            a, j, e = (b[p] for p in points)
            bone(f"{names[0]}.{S}", a, j, parent, x)
            bone(f"{names[1]}.{S}", j, e, f"{names[0]}.{S}", x)
            bone(f"{names[2]}.{S}", e, (b[paw] - b["toe"], .02), f"{names[1]}.{S}", x)
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob

# ---- solving a pose ----

def _angle(y, z): return math.atan2(y, -z)          # 0 is straight down, positive swings back

def _leg(b, foot, s, top, parent, widen, front):
    """Rotations for one leg whose top is at `top` in a parent turned by `parent`, and how far it fell short."""
    L, shape = b["leg"], FRONT if front else BACK
    (jy, jz), (ay, az) = shape["joint"], shape["ankle"]
    upper, lower = (jy * L, (jz - 1) * L), ((ay - jy) * L, (az - jz) * L)
    a, c = math.hypot(*upper), math.hypot(*lower)
    fx, fy, fz, pitch = foot
    pivot = Vector((0, b["toe"] if pitch > 0 else -b["heel"], az * L))      # from the end of the paw it stands on to the ankle
    paw = Vector((s * (b["hip_x"] + widen * L) + fx * L, b["front_paw" if front else "back_paw"] + fy * L - pivot.y, fz * L))
    d = parent.transposed() @ (paw + rx(pitch) @ pivot - top)
    side = ry(math.degrees(math.atan2(-d.x, -d.z)))
    down, reach = math.hypot(d.x, d.z), d.length
    span = max(abs(a - c) * 1.02, min(reach, (a + c) * .998))
    at_top = math.acos(max(-1, min(1, (a * a + span * span - c * c) / (2 * a * span))))
    turn = _angle(d.y, -down) + shape["bends"] * at_top
    y, z = d.y * span / reach - a * math.sin(turn), -down * span / reach + a * math.cos(turn)
    one = math.degrees(turn - _angle(*upper))
    two = math.degrees(_angle(y, z) - _angle(*lower)) - one
    q = [side @ rx(one), rx(two)]
    return [*q, (parent @ q[0] @ q[1]).transposed() @ rx(pitch)], max(0, reach - (a + c))

def solve(b, P, fit):
    L, z, back, length = b["leg"], b["spine_z"], b["back_y"], b["length"]
    offset = Vector(P["move"]) * L
    q = {n: P.get(n, Matrix.Identity(3)) for n in ("hips", "spine", "chest", "neck", "head", "jaw", "tail_1", "tail_2", "tail_3")}
    q["neck"] = rx(-fit["neck_lift"]) @ q["neck"]
    q["head"] = q["head"] @ rx(fit["neck_lift"] * .7)
    hips = q["hips"]
    hips_at = Vector((0, back, z)) + offset
    spine = hips @ q["spine"]
    chest = spine @ q["chest"]
    chest_at = hips_at + hips @ Vector((0, -.25 * length, 0)) + spine @ Vector((0, -.37 * length, 0))
    short = 0
    for S, s in (("R", -1), ("L", 1)):
        x = s * b["hip_x"]
        for names, key, front, top, parent in (
                (("upper_arm", "forearm", "hand"), "front" + S, True, chest_at + chest @ Vector((x, -.38 * length, L - z)), chest),
                (("thigh", "shin", "foot"), "back" + S, False, hips_at + hips @ Vector((x, 0, L - z)), hips)):
            turns, miss = _leg(b, P[key], s, top, parent, fit["stance_width"], front)
            for n, r in zip(names, turns): q[f"{n}.{S}"] = r
            short = max(short, miss)
    return q, offset, short

# ---- clips: phase 0..1 -> pose ----

def _tail(lift, side): return {f"tail_{k}": rx(lift * w) @ rz(side * w) for k, w in ((1, .5), (2, .8), (3, 1))}

def idle(p, m):
    breath, sway = math.sin(4 * math.pi * p), math.sin(2 * math.pi * p)
    look = math.sin(2 * math.pi * p - .6)
    return dict(move=(.012 * sway, 0, -.035 - .006 * m["bounce"] * breath), hips=ry(.8 * sway), spine=rx(.6 * breath), chest=rx(-.6 * breath),
                neck=rx(4 * m["lean"] - 2 * breath) @ rz(9 * look), head=rx(-2 + 1.5 * breath) @ rz(9 * look), jaw=rx(3 + 2 * breath),
                frontL=(0, -.03, 0, 0), frontR=(0, .04, 0, 0), backL=(0, .05, 0, 0), backR=(0, -.05, 0, 0), **_tail(-3, 11 * math.sin(4 * math.pi * p + .5)))

def _paws(p, clip, m, starts, lift, toe_up, push):
    g = GAIT[clip]
    out = {}
    for name, start in starts.items():
        out[name] = (0, *_gait_foot(p + 1 - start, g["stride"] * m["stride"], g["stance"], lift, toe_up, push * (1 if name.startswith("back") else .8)))
    return out

def walk(p, m):
    """Left hind, left fore, right hind, right fore."""
    c, s, twice = math.cos(2 * math.pi * p), math.sin(2 * math.pi * p), math.cos(4 * math.pi * (p - .1))
    return dict(move=(.018 * s, 0, -.05 - .014 * m["bounce"] * twice), hips=rz(4 * c) @ ry(-2 * s), spine=rz(-4 * c), chest=rz(-4 * math.cos(2 * math.pi * (p - .25))) @ ry(2 * s),
                neck=rx(7 * m["lean"] + 4 * twice) @ rz(3 * c), head=rx(-6 * m["lean"] - 3 * twice), jaw=rx(3),
                **_paws(p, "walk", m, {"backL": 0, "frontL": .25, "backR": .5, "frontR": .75}, .10, 8, 26), **_tail(2 * twice, 9 * s))

def run(p, m):
    """Gallop: both hind legs, both front legs, then a moment in the air with all four gathered."""
    w = 2 * math.pi
    tuck = 13 * math.cos(w * (p - .94))
    nose = 5 * m["bounce"] * math.sin(w * (p - .06))
    return dict(move=(0, 0, -.09 + .055 * m["bounce"] * math.cos(w * (p - .94))), hips=rx(-tuck - nose), spine=rx(1.2 * tuck), chest=rx(.5 * tuck),
                neck=rx(9 * m["lean"] - .4 * tuck + .5 * nose), head=rx(-7 * m["lean"] + .1 * tuck + .5 * nose), jaw=rx(9),
                **_paws(p, "run", m, {"backL": 0, "backR": .11, "frontL": .44, "frontR": .56}, .24, 6, 40), **_tail(12 + .7 * tuck, 0))

def _key(move, body, neck, head, jaw, shake, front, back, tail):
    """front and back: (y, z, pitch) of both paws at that end."""
    return dict(move=move, body=body, neck=neck, head=head, jaw=jaw, shake=shake, front=front, back=back, tail=tail)

_READY = _key((0, 0, -.05), 0, 4, -2, 3, 0, (0, 0, 0), (0, 0, 0), 0)
BITE = [
    (0, "smooth", _READY),
    (9, "smooth", _key((0, .13, -.17), 5, 16, -16, 4, 0, (0, 0, 0), (0, 0, 0), 10)),
    (12, "smooth", _key((0, .02, -.10), -9, 6, -16, 36, 0, (-.12, .12, 14), (0, 0, 8), 16)),
    (15, "hit", _key((0, -.26, -.10), -2, -4, -4, 42, 0, (-.30, 0, 0), (0, 0, 30), 20)),
    (17, "stop", _key((0, -.28, -.13), 3, 10, 6, 2, 0, (-.30, 0, 0), (0, 0, 34), 18)),
    (20, "smooth", _key((0, -.24, -.15), 4, 14, 4, 2, 20, (-.30, 0, 0), (0, 0, 28), 14)),
    (24, "smooth", _key((0, -.21, -.15), 4, 14, 4, 2, -20, (-.30, 0, 0), (0, 0, 24), 12)),
    (28, "smooth", _key((0, -.16, -.12), 2, 10, 0, 3, 6, (-.30, 0, 0), (0, 0, 16), 8)),
    (33, "smooth", _key((0, -.05, -.08), -3, 5, -2, 3, 0, (-.13, .10, 10), (0, 0, 4), 4)),
    (38, "smooth", _READY)]

def attack_bite(p, m, room=1):
    """room: 1 for a long-legged animal, less when the body is long and close to the floor, so it dips and tilts less."""
    k = _keyed(BITE, p * CLIPS["attack_bite"])
    down = lambda angle: angle * room if angle > 0 else angle
    k.update(move=(k["move"][0], k["move"][1], k["move"][2] * room), body=down(k["body"]), neck=down(k["neck"]), head=down(k["head"]))
    out = dict(move=k["move"], hips=rx(k["body"]), neck=rx(k["neck"]) @ rz(.4 * k["shake"]), head=rx(k["head"]) @ rz(.6 * k["shake"]) @ ry(.5 * k["shake"]), jaw=rx(k["jaw"]), **_tail(k["tail"], 0))
    for end in ("front", "back"):
        for S, d in (("L", .02), ("R", -.02)): out[end + S] = (0, k[end][0] + d, *k[end][1:])
    return out

POSES = dict(idle=idle, walk=walk, run=run, attack_bite=attack_bite)

def animate(armature, b, fit=None, motion=None, weapon=None):
    m, fit = _style(motion), _fit(fit, FIT, FIT_DEFAULT)
    room = min(1, 1.35 * b["leg"] / b["length"]) ** 1.5
    def frames(clip):
        def solved(p, drop):
            P = attack_bite(p, m, room) if clip == "attack_bite" else POSES[clip](p, m)
            P["move"] = (P["move"][0], P["move"][1], P["move"][2] - drop)
            return solve(b, P, fit)
        return lowered(CLIPS[clip], solved)
    write_clips(armature, CLIPS, frames, GAIT, m, b)
