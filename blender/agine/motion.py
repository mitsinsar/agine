"""The shared animations. Poses are written in leg lengths and solved per build, so one clip fits everyone.

Rotations are about the character's own axes: rx(+) leans a spine forward or swings a limb back,
rz(+) turns to the character's left.
"""
import math
import bpy
from mathutils import Matrix, Quaternion, Vector
from .rig import PALM

FPS = 30
CLIPS = {"idle": 60, "walk": 32, "run": 20, "attack_one_handed": 42, "attack_heavy": 54, "attack_bow": 60, "attack_unarmed": 36}
ATTACK_FOR = {k: f"attack_{k}" for k in ("one_handed", "heavy", "bow", "unarmed")}
FIT = {"arm_spread": (0, 25), "grip_angle": (-30, 30), "carry_angle": (-40, 40), "stance_width": (0, .08)}
FIT_DEFAULT = {"arm_spread": 8, "grip_angle": 0, "carry_angle": 0, "stance_width": 0}
HEAVY_GAP = .18                         # how far behind the right hand the left one holds a heavy weapon
CLEAR = .01                             # a long weapon stops this far above the ground
GAIT = {"walk": dict(stride=.40, stance=.60), "run": dict(stride=.46, stance=.36)}
STYLE = ("stride", "bounce", "lean")
TOE, HEEL = .215, .11                   # distance from the ankle to each end of the sole

def rx(d): return Matrix.Rotation(math.radians(d), 3, "X")
def ry(d): return Matrix.Rotation(math.radians(d), 3, "Y")
def rz(d): return Matrix.Rotation(math.radians(d), 3, "Z")
def smooth(t): return t * t * (3 - 2 * t)

# ---- solving a pose ----

def _two_bone(d, a, c):
    """Bend angle at the joint between lengths a and c that spans d, and how far d is out of reach."""
    span = min(d, (a + c) * .998)
    return math.pi - math.acos(max(-1, min(1, (a * a + c * c - span * span) / (2 * a * c)))), max(0, d - (a + c))

def _leg(b, P, S, s, hips_q, offset, widen):
    L, k = b["leg"], b["leg"] / 2
    fx, fy, fz, pitch, yaw = P["foot" + S]
    # the sole pivots on the toe when the heel lifts, and on the heel when the toe lifts
    ankle = Vector((0, TOE if pitch > 0 else -HEEL, b["ankle"]))
    target = Vector((s * (b["hip_x"] + widen * L) + fx * L, fy * L - ankle.y, fz * L)) + rx(pitch) @ ankle
    hips = Vector((0, 0, b["hips_z"]))
    d = hips_q.transposed() @ (target - hips - offset) - (Vector((s * b["hip_x"], 0, b["hip_z"])) - hips)
    bend, short = _two_bone(d.length, k, k)
    down = -math.hypot(d.x, d.z)
    forward = math.atan2(-d.y, -down) + bend / 2
    q = {f"thigh.{S}": ry(math.degrees(math.atan2(-d.x, -d.z))) @ rx(-math.degrees(forward)), f"shin.{S}": rx(math.degrees(bend))}
    q[f"foot.{S}"] = (hips_q @ q[f"thigh.{S}"] @ q[f"shin.{S}"]).transposed() @ rz(yaw) @ rx(pitch)
    return q, short

def _hold(up, away):
    """Hand rotation that points a held weapon along `up`, with the arm side facing `away`."""
    y = -Vector(up).normalized()
    z = -Vector(away)
    x = y.cross(z).normalized()
    return Matrix((x, y, x.cross(y))).transposed().to_quaternion()

def _reach(b, s, target, rotation):
    """Arm rotations that put the palm at target (chest axes, from the middle of the shoulders)."""
    a, c = b["arm"] * .52, b["arm"] * .48
    d = target - Vector((s * b["shoulder"][0], 0, 0))
    if rotation: d += rotation @ Vector((0, 0, PALM))       # the wrist sits behind the turned palm
    else: c += PALM
    bend, _ = _two_bone(d.length, a, c)
    elbow = rx(-math.degrees(bend))
    straight = Vector((0, 0, -a)) + elbow @ Vector((0, 0, -c))
    upper = straight.rotation_difference(d).to_matrix()
    return upper, elbow, (upper @ elbow).transposed() @ rotation if rotation else Matrix.Identity(3)

def _above_ground(b, P, offset, weapon):
    """Tilt a two-handed weapon up, around the right hand, just enough that no point of it goes through the ground."""
    right, hold = P["hands"]["R"]
    turn, at = Matrix.Identity(3), Vector((0, 0, b["hips_z"])) + offset
    for bone, up in (("hips", b["spine_z"] - b["hips_z"]), ("spine", b["chest_z"] - b["spine_z"]), ("chest", b["shoulder"][1] - b["chest_z"])):
        turn = turn @ P[bone]
        at = at + turn @ Vector((0, 0, up))
    grip, world = at + turn @ right, turn @ hold
    points = [world @ v for v in weapon]
    ahead = world @ Vector((0, -1, 0))
    axis = Vector((ahead.x, ahead.y, 0)).normalized().cross(Vector((0, 0, 1)))
    def lowest(angle): return grip.z + min((Matrix.Rotation(angle, 3, axis) @ v).z for v in points)
    if lowest(0) >= CLEAR: return P
    low, high = 0, math.radians(80)
    for _ in range(12):
        angle = (low + high) / 2
        low, high = (low, angle) if lowest(angle) >= CLEAR else (angle, high)
    tilted = turn.transposed() @ Matrix.Rotation(high, 3, axis) @ world
    left = right + tilted @ hold.transposed() @ (P["hands"]["L"][0] - right)
    return P | {"hands": {"R": (right, tilted), "L": (left, tilted)}}

def solve(b, P, fit, weapon=None):
    """Pose description -> rotation per bone, hips offset, how far a leg fell short (meters)."""
    if weapon and P.get("two_handed"): P = _above_ground(b, P, Vector(P["move"]) * b["leg"], weapon)
    L = b["leg"]
    offset = Vector(P["move"]) * L
    q = {n: P[n] for n in ("hips", "spine", "chest", "head")}
    short = 0
    for S, s in (("R", -1), ("L", 1)):
        fwd, out, twist, elbow, wrist = P.get("arm" + S, (0, 0, 0, 0, 0))
        q[f"upper_arm.{S}"] = rx(-fwd) @ ry(-s * (out + fit["arm_spread"])) @ rz(twist)
        q[f"forearm.{S}"], q[f"hand.{S}"] = rx(-elbow), rx(-wrist - (P.get("wrist_fit", 0) if S == "R" else 0))
        leg, miss = _leg(b, P, S, s, q["hips"], offset, fit["stance_width"])
        q.update(leg)
        short = max(short, miss)
        if S in P.get("hands", {}):
            q[f"upper_arm.{S}"], q[f"forearm.{S}"], q[f"hand.{S}"] = _reach(b, s, *P["hands"][S])
    return q, offset, short

# ---- clips: phase 0..1 -> pose ----

def _gait_foot(p, stride, stance, lift, toe_up, push):
    p %= 1
    if p < stance:
        t = p / stance
        return -stride + 2 * stride * t, 0, push * max(0, (t - .62) / .38) ** 1.4 - toe_up * max(0, 1 - t / .18)
    t = (p - stance) / (1 - stance)
    pitch = push * (1 - smooth(min(1, t / .6))) - toe_up * smooth(max(0, (t - .5) / .5))
    return stride - 2 * stride * smooth(t), lift * math.sin(math.pi * t ** .8), pitch

def idle(p, m, b, fit):
    breath, sway = math.sin(4 * math.pi * p), math.sin(2 * math.pi * p)
    return dict(move=(.018 * sway, 0, -.045 - .006 * m["bounce"] * breath), hips=rz(-6) @ ry(.8 * sway), spine=rx(2 * m["lean"] + .8 * breath),
                chest=rx(-1.6 * breath) @ rz(-2), head=rx(-1 + .8 * breath) @ rz(8 + 3 * sway),
                armR=(14 + breath, 3 + .8 * breath, 0, 34 + 2 * breath, 4), armL=(6 + breath, 4 + .8 * breath, 0, 28 + 2 * breath, 0),
                footL=(.04, -.10, 0, 0, 10), footR=(-.04, .10, 0, 0, -16))

def walk(p, m, b, fit):
    c, s = math.cos(2 * math.pi * p), math.sin(2 * math.pi * p)
    P = dict(move=(.03 * s, 0, -.075 - .022 * m["bounce"] * math.cos(4 * math.pi * (p - .05))), hips=rz(-7 * c) @ ry(-2.5 * s),
             spine=rx(3 * m["lean"]) @ rz(5 * c), chest=rx(1) @ rz(8 * c), head=rx(-3 * m["lean"]) @ rz(-5 * c),
             armR=(24 * c + 4, 2, 0, 26 + 8 * c, 12), armL=(4 - 24 * c, 2, 0, 26 - 8 * c, 0))
    for S, start, yaw in (("L", 0, 6), ("R", .5, -6)):
        y, z, a = _gait_foot(p + start, GAIT["walk"]["stride"] * m["stride"], GAIT["walk"]["stance"], .11, 18, 32)
        P["foot" + S] = (0, y, z, a, yaw)
    return P

def run(p, m, b, fit):
    c, s = math.cos(2 * math.pi * (p - .03)), math.sin(2 * math.pi * p)
    lean = m["lean"]
    P = dict(move=(.015 * s, 0, -.115 - .06 * m["bounce"] * math.cos(4 * math.pi * (p - .16))), hips=rx(6 * lean) @ rz(-11 * c),
             spine=rx(7 * lean) @ rz(9 * c), chest=rx(4 * lean) @ rz(13 * c), head=rx(-13 * lean) @ rz(-10 * c),
             armR=(36 * c - 8, 13, 0, 54 + 10 * c, -12), armL=(-40 * c - 6, 6, 0, 78 - 14 * c, 0))
    for S, start, yaw in (("L", 0, 3), ("R", .5, -3)):
        y, z, a = _gait_foot(p + start, GAIT["run"]["stride"] * m["stride"], GAIT["run"]["stance"], .34, 8, 48)
        P["foot" + S] = (0, y - .04, z, a, yaw)
    return P

def _mix(a, b, t):
    if isinstance(a, tuple): return tuple(_mix(x, y, t) for x, y in zip(a, b))
    return a.slerp(b, t) if isinstance(a, Quaternion) else a + (b - a) * t

EASE = {"smooth": smooth, "hit": lambda t: t * t, "stop": lambda t: 1 - (1 - t) ** 2}

def _keyed(keys, frame):
    """keys: (frame, easing into it, values). Values mix piece by piece."""
    i = max(k for k in range(len(keys) - 1) if keys[k][0] <= frame)
    (f0, _, a), (f1, ease, c) = keys[i], keys[i + 1]
    t = EASE[ease]((frame - f0) / (f1 - f0))
    return {k: _mix(a[k], c[k], t) for k in a}

def _attack(k, foot_yaw, **arms):
    """k: move, turn (hips), lean, twist (spine+chest), look (head), feet L and R as (x, y, z, pitch)."""
    return dict(move=k["move"], hips=rz(k["turn"]), spine=rx(k["lean"] * .5) @ rz(k["twist"] * .4), chest=rx(k["lean"] * .5) @ rz(k["twist"] * .6),
                head=rx(-k["lean"] * .7) @ rz(k["look"]), footL=(*k["L"], foot_yaw[0]), footR=(*k["R"], foot_yaw[1]), **arms)

def _body(move, turn, lean, twist, look, L, R, **more):
    return dict(move=move, turn=turn, lean=lean, twist=twist, look=look, L=L, R=R, **more)

_READY = _body((0, 0, -.09), -12, 4, -8, 16, (.05, -.18, 0, 0), (-.05, .20, 0, 0), armR=(22, 4, 0, 48, 8), armL=(18, 6, 0, 50, 0))
ONE_HANDED = [
    (0, "smooth", _READY),
    (4, "smooth", _body((-.01, .03, -.12), -20, -1, -16, 28, (.05, -.17, .02, -2), (-.05, .21, 0, 0), armR=(54, 38, -22, 50, -6), armL=(30, 7, 0, 56, 0))),
    (9, "smooth", _body((-.03, .07, -.15), -28, -7, -26, 40, (.05, -.16, .05, -6), (-.05, .22, 0, 0), armR=(112, 42, -28, 66, -8), armL=(46, 8, 0, 62, 0))),
    (14, "smooth", _body((-.03, .08, -.16), -32, -10, -30, 46, (.05, -.24, .10, -12), (-.05, .22, 0, 0), armR=(146, 26, -10, 90, -14), armL=(54, 10, 0, 58, 0))),
    (18, "hit", _body((.02, -.14, -.20), 14, 16, 18, -14, (.05, -.46, 0, 0), (-.05, .24, 0, 20), armR=(74, 2, 0, 16, -58), armL=(-8, 14, 0, 56, 0))),
    (21, "stop", _body((.02, -.17, -.24), 22, 24, 26, -22, (.05, -.46, 0, 0), (-.05, .24, 0, 26), armR=(36, -4, 0, 12, -32), armL=(-20, 16, 0, 60, 0))),
    (27, "smooth", _body((.02, -.16, -.23), 20, 21, 23, -20, (.05, -.46, 0, 0), (-.05, .24, 0, 24), armR=(32, -3, 0, 16, -28), armL=(-16, 15, 0, 58, 0))),
    (36, "smooth", _body((0, -.04, -.13), -4, 8, 0, 6, (.05, -.28, .05, -6), (-.05, .21, 0, 4), armR=(26, 3, 0, 42, -4), armL=(8, 9, 0, 52, 0))),
    (42, "smooth", _READY)]

def attack_one_handed(p, m, b, fit):
    k = _keyed(ONE_HANDED, p * 42)
    return _attack(k, (8, -28), armR=k["armR"], armL=k["armL"])

_GUARD = _body((0, 0, -.12), -18, 6, -10, 24, (.06, -.17, 0, 0), (-.06, .19, 0, 0), armR=(38, 2, 0, 108, 0), armL=(52, 0, 0, 96, 0))
UNARMED = [
    (0, "smooth", _GUARD),
    (8, "smooth", _body((-.01, .06, -.16), -30, 2, -22, 40, (.06, -.17, 0, 0), (-.06, .19, 0, 0), armR=(12, 6, 0, 122, 0), armL=(60, 0, 0, 92, 0))),
    (12, "hit", _body((.01, -.14, -.18), 24, 12, 26, -30, (.06, -.36, 0, 0), (-.06, .20, 0, 26), armR=(94, -10, 0, 6, 0), armL=(34, 4, 0, 112, 0))),
    (17, "stop", _body((.01, -.15, -.18), 26, 13, 28, -32, (.06, -.36, 0, 0), (-.06, .20, 0, 28), armR=(92, -10, 0, 8, 0), armL=(32, 4, 0, 112, 0))),
    (26, "smooth", _body((0, -.05, -.14), 0, 8, 4, 6, (.06, -.26, .04, -4), (-.06, .20, 0, 6), armR=(48, 0, 0, 96, 0), armL=(46, 1, 0, 102, 0))),
    (36, "smooth", _GUARD)]

def attack_unarmed(p, m, b, fit):
    k = _keyed(UNARMED, p * 36)
    return _attack(k, (6, -30), armR=k["armR"], armL=k["armL"])

def _swing(axis):
    """Orientation of a heavy weapon pointing along axis, keeping its striking face down the swing."""
    y = -Vector(axis).normalized()
    x = (Vector((1, 0, 0)) - y * y.x).normalized()
    return Matrix((x, y, x.cross(y))).transposed().to_quaternion()

# at: right hand, x in shoulder widths, y and z in comfortable reaches. axis: where the weapon points.
_HEAVY_READY = _body((0, 0, -.10), -10, 5, -8, 14, (.07, -.18, 0, 0), (-.07, .20, 0, 0), at=(-.20, -.84, -.28), axis=_swing((-.35, -.15, .92)))
HEAVY = [
    (0, "smooth", _HEAVY_READY),
    (16, "smooth", _body((-.03, .09, -.17), -24, -8, -24, 34, (.07, -.20, .05, -6), (-.07, .22, 0, 0), at=(-.38, -.62, .34), axis=_swing((-.55, .25, .80)))),
    (22, "smooth", _body((-.03, .11, -.18), -28, -12, -28, 40, (.07, -.26, .10, -10), (-.07, .22, 0, 0), at=(-.36, -.60, .42), axis=_swing((-.52, .42, .75)))),
    (27, "hit", _body((.02, -.15, -.24), 10, 20, 12, -10, (.07, -.48, 0, 0), (-.07, .24, 0, 22), at=(-.05, -.95, -.05), axis=_swing((.02, -.92, -.10)))),
    (30, "stop", _body((.02, -.19, -.30), 16, 34, 16, -14, (.07, -.48, 0, 0), (-.07, .24, 0, 30), at=(.02, -.88, -.30), axis=_swing((.08, -.86, -.42)))),
    (38, "smooth", _body((.02, -.18, -.29), 15, 32, 15, -13, (.07, -.48, 0, 0), (-.07, .24, 0, 29), at=(.02, -.88, -.30), axis=_swing((.08, -.88, -.40)))),
    (48, "smooth", _body((0, -.05, -.15), -4, 12, 0, 6, (.07, -.28, .05, -6), (-.07, .21, 0, 5), at=(-.20, -.90, -.40), axis=_swing((-.20, -.50, .55)))),
    (54, "smooth", _HEAVY_READY)]

def attack_heavy(p, m, b, fit):
    k = _keyed(HEAVY, p * 54)
    sx = b["shoulder"][0]
    comfort = .95 * math.sqrt((b["arm"] + PALM) ** 2 - (sx + .05) ** 2)
    right = Vector((k["at"][0] * sx, k["at"][1] * comfort, k["at"][2] * comfort))
    hold = k["axis"].to_matrix() @ rx(-fit["grip_angle"])
    left = right + hold @ Vector((0, HEAVY_GAP, 0))
    return _attack(k, (10, -30), two_handed=True, hands={"R": (right, hold), "L": (left, hold)})

# bow hands are placed in the character's facing, not the chest's, so the shot goes straight ahead.
# at: right hand; gap: from the right hand to the left one. `draw` blends toward the solved full draw.
_BOW_READY = _body((0, 0, -.08), 10, 3, 10, -16, (.05, .16, 0, 0), (-.05, -.16, 0, 0), draw=0.0, at=(.0, -.40, -.20), gap=(.05, .08, 0), hold=_hold((-.55, -.15, .82), (0, -1, -.2)))
_AIM = dict(at=(.12, -.42, .02), gap=(0, .10, 0), hold=_hold((0, 0, 1), (0, -1, 0)))
_DRAWN = _body((0, .02, -.10), 34, -2, 28, -58, (.05, .20, 0, 0), (-.05, -.22, 0, 0), draw=1.0, **_AIM)
BOW = [
    (0, "smooth", _BOW_READY),
    (12, "smooth", _body((0, 0, -.09), 28, 1, 20, -44, (.05, .18, 0, 0), (-.05, -.22, .0, 0), draw=0.0, **_AIM)),
    (30, "smooth", _DRAWN),
    (38, "smooth", _DRAWN),
    (41, "stop", {**_DRAWN, "gap": (.05, .16, .02), "lean": -4}),
    (48, "smooth", {**_DRAWN, "gap": (.05, .14, 0)}),
    (60, "smooth", _BOW_READY)]

def attack_bow(p, m, b, fit):
    k = _keyed(BOW, p * 60)
    P = _attack(k, (24, -10))
    chest = P["hips"] @ P["spine"] @ P["chest"]
    shoulder = chest @ Vector((-b["shoulder"][0], 0, 0))
    x, _, z = k["at"]
    reach = .96 * b["arm"] + PALM
    far = shoulder.y - math.sqrt(max(.01, reach ** 2 - (x - shoulder.x) ** 2 - (z - shoulder.z) ** 2))
    drawn = Vector((x, far, z))
    right = Vector(k["at"]).lerp(drawn, k["draw"])
    left = right + Vector(k["gap"]) + Vector((0, (-.22 - far) * k["draw"], 0))
    turn = chest.transposed()
    return P | {"hands": {"R": (turn @ right, turn @ k["hold"].to_matrix()), "L": (turn @ left, None)}}

POSES = dict(idle=idle, walk=walk, run=run, attack_one_handed=attack_one_handed, attack_heavy=attack_heavy, attack_bow=attack_bow, attack_unarmed=attack_unarmed)

# ---- writing clips ----

def _style(style):
    out = dict.fromkeys(STYLE, 1.0)
    for k, v in (style or {}).items():
        if k not in STYLE: raise ValueError(f"unknown motion setting '{k}'. Use: {', '.join(STYLE)}")
        if not .7 <= v <= 1.3: raise ValueError(f"motion setting {k} is {v}, but must be from 0.7 to 1.3")
        out[k] = v
    return out

def _fit(fit, limits=FIT, default=FIT_DEFAULT):
    out = dict(default)
    for k, v in (fit or {}).items():
        if k not in limits: raise ValueError(f"unknown fit setting '{k}'. Use: {', '.join(limits)}")
        lo, hi = limits[k]
        if not lo <= v <= hi: raise ValueError(f"fit setting {k} is {v}, but must be from {lo} to {hi}")
        out[k] = v
    return out

def lowered(n, solved):
    """Solve a whole clip, lowering the hips just enough that no leg has to stretch. solved(phase, drop) -> (rotations, offset, shortfall)."""
    drop = 0
    while True:
        out = [solved(f / n, drop) for f in range(n + 1)]
        short = max(x[2] for x in out)
        if short <= 1e-6 or drop >= .3: return out, short
        drop += .01

def _frames(b, clip, m, fit, weapon):
    def solved(p, drop):
        P = POSES[clip](p, m, b, fit)
        P["move"] = (P["move"][0], P["move"][1], P["move"][2] - drop)
        P["wrist_fit"] = fit["grip_angle" if clip.startswith("attack") else "carry_angle"]
        return solve(b, P, fit, weapon)
    return lowered(CLIPS[clip], solved)

def animate(armature, b, fit=None, motion=None, weapon=None):
    """weapon: its points relative to the grip, business end toward -Y, so long ones do not swing through the ground."""
    m, fit = _style(motion), _fit(fit)
    write_clips(armature, CLIPS, lambda clip: _frames(b, clip, m, fit, weapon), GAIT, m, b)

def write_clips(armature, clips, frames_of, gait, m, b):
    data = armature.animation_data_create()
    rest = {x.name: x.matrix_local.to_3x3() for x in armature.data.bones}
    for pb in armature.pose.bones: pb.rotation_mode = "QUATERNION"
    shortfall = {}
    for clip in clips:
        frames, shortfall[clip] = frames_of(clip)
        action = bpy.data.actions.new(clip)
        data.action = action
        previous = {}
        for f, (q, offset, _) in enumerate(frames):
            for bone, mat in q.items():
                pb = armature.pose.bones[bone]
                quat = (rest[bone].transposed() @ mat @ rest[bone]).to_quaternion()
                if bone in previous: quat.make_compatible(previous[bone])
                previous[bone] = quat
                pb.rotation_quaternion = quat
                pb.keyframe_insert("rotation_quaternion", frame=f)
            hips = armature.pose.bones["hips"]
            hips.location = rest["hips"].transposed() @ offset
            hips.keyframe_insert("location", frame=f)
        track = data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 0, action)
        track.mute = clip != "idle"        # with every track muted, Blender stops updating the pose
    data.action = None
    for pb in armature.pose.bones: pb.matrix_basis = Matrix()
    armature["leg_shortfall"] = shortfall
    armature["speeds"] = {k: 2 * g["stride"] * m["stride"] * b["leg"] / (g["stance"] * clips[k] / FPS) for k, g in gait.items()}
