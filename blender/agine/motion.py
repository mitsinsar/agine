"""The shared animations. Poses are written in leg lengths and solved per build, so one clip fits everyone.

Rotations are about the character's own axes: rx(+) leans a spine forward or swings a limb back,
rz(+) turns to the character's left.
"""
import math
import bpy
from mathutils import Matrix, Vector

FPS = 30
CLIPS = {"idle": 60, "walk": 32, "run": 20}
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

def _leg(b, P, S, s, hips_q, offset):
    L, k = b["leg"], b["leg"] / 2
    fx, fy, fz, pitch, yaw = P["foot" + S]
    # the sole pivots on the toe when the heel lifts, and on the heel when the toe lifts
    ankle = Vector((0, TOE if pitch > 0 else -HEEL, b["ankle"]))
    target = Vector((s * b["hip_x"] + fx * L, fy * L - ankle.y, fz * L)) + rx(pitch) @ ankle
    hips = Vector((0, 0, b["hips_z"]))
    d = hips_q.transposed() @ (target - hips - offset) - (Vector((s * b["hip_x"], 0, b["hip_z"])) - hips)
    bend, short = _two_bone(d.length, k, k)
    down = -math.hypot(d.x, d.z)
    forward = math.atan2(-d.y, -down) + bend / 2
    q = {f"thigh.{S}": ry(math.degrees(math.atan2(-d.x, -d.z))) @ rx(-math.degrees(forward)), f"shin.{S}": rx(math.degrees(bend))}
    q[f"foot.{S}"] = (hips_q @ q[f"thigh.{S}"] @ q[f"shin.{S}"]).transposed() @ rz(yaw) @ rx(pitch)
    return q, short

def solve(b, P):
    """Pose description -> rotation per bone, hips offset, how far a leg fell short (meters)."""
    L = b["leg"]
    offset = Vector(P["move"]) * L
    q = {n: P[n] for n in ("hips", "spine", "chest", "head")}
    short = 0
    for S, s in (("R", -1), ("L", 1)):
        fwd, out, twist, elbow, wrist = P["arm" + S]
        q[f"upper_arm.{S}"] = rx(-fwd) @ ry(-s * out) @ rz(twist)
        q[f"forearm.{S}"], q[f"hand.{S}"] = rx(-elbow), rx(-wrist)
        leg, miss = _leg(b, P, S, s, q["hips"], offset)
        q.update(leg)
        short = max(short, miss)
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

def idle(p, m):
    breath, sway = math.sin(4 * math.pi * p), math.sin(2 * math.pi * p)
    return dict(move=(.018 * sway, 0, -.045 - .006 * m["bounce"] * breath), hips=rz(-6) @ ry(.8 * sway), spine=rx(2 * m["lean"] + .8 * breath),
                chest=rx(-1.6 * breath) @ rz(-2), head=rx(-1 + .8 * breath) @ rz(8 + 3 * sway),
                armR=(14 + breath, 3 + .8 * breath, 0, 34 + 2 * breath, 4), armL=(6 + breath, 4 + .8 * breath, 0, 28 + 2 * breath, 0),
                footL=(.04, -.10, 0, 0, 10), footR=(-.04, .10, 0, 0, -16))

def walk(p, m):
    c, s = math.cos(2 * math.pi * p), math.sin(2 * math.pi * p)
    P = dict(move=(.03 * s, 0, -.075 - .022 * m["bounce"] * math.cos(4 * math.pi * (p - .05))), hips=rz(-7 * c) @ ry(-2.5 * s),
             spine=rx(3 * m["lean"]) @ rz(5 * c), chest=rx(1) @ rz(8 * c), head=rx(-3 * m["lean"]) @ rz(-5 * c),
             armR=(24 * c + 4, 2, 0, 26 + 8 * c, 12), armL=(4 - 24 * c, 2, 0, 26 - 8 * c, 0))
    for S, start, yaw in (("L", 0, 6), ("R", .5, -6)):
        y, z, a = _gait_foot(p + start, GAIT["walk"]["stride"] * m["stride"], GAIT["walk"]["stance"], .11, 18, 32)
        P["foot" + S] = (0, y, z, a, yaw)
    return P

def run(p, m):
    c, s = math.cos(2 * math.pi * (p - .03)), math.sin(2 * math.pi * p)
    lean = m["lean"]
    P = dict(move=(.015 * s, 0, -.115 - .06 * m["bounce"] * math.cos(4 * math.pi * (p - .16))), hips=rx(6 * lean) @ rz(-11 * c),
             spine=rx(7 * lean) @ rz(9 * c), chest=rx(4 * lean) @ rz(13 * c), head=rx(-13 * lean) @ rz(-10 * c),
             armR=(36 * c - 8, 13, 0, 54 + 10 * c, -12), armL=(-40 * c - 6, 6, 0, 78 - 14 * c, 0))
    for S, start, yaw in (("L", 0, 3), ("R", .5, -3)):
        y, z, a = _gait_foot(p + start, GAIT["run"]["stride"] * m["stride"], GAIT["run"]["stance"], .34, 8, 48)
        P["foot" + S] = (0, y - .04, z, a, yaw)
    return P

POSES = {"idle": idle, "walk": walk, "run": run}

# ---- writing clips ----

def _style(style):
    out = dict.fromkeys(STYLE, 1.0)
    for k, v in (style or {}).items():
        if k not in STYLE: raise ValueError(f"unknown motion setting '{k}'. Use: {', '.join(STYLE)}")
        if not .7 <= v <= 1.3: raise ValueError(f"motion setting {k} is {v}, but must be from 0.7 to 1.3")
        out[k] = v
    return out

def _frames(b, clip, m):
    """Solve a whole clip, lowering the hips just enough that no leg has to stretch."""
    n, drop = CLIPS[clip], 0
    while True:
        out = []
        for f in range(n + 1):
            P = POSES[clip](f / n, m)
            P["move"] = (P["move"][0], P["move"][1], P["move"][2] - drop)
            out.append(solve(b, P))
        short = max(x[2] for x in out)
        if short <= 1e-6 or drop >= .3: return out, short
        drop += .01

def animate(armature, b, fit=None, motion=None):
    m = _style(motion)
    data = armature.animation_data_create()
    rest = {x.name: x.matrix_local.to_3x3() for x in armature.data.bones}
    for pb in armature.pose.bones: pb.rotation_mode = "QUATERNION"
    shortfall = {}
    for clip in CLIPS:
        frames, shortfall[clip] = _frames(b, clip, m)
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
        track.mute = True
    data.action = None
    for pb in armature.pose.bones: pb.matrix_basis = Matrix()
    armature["leg_shortfall"] = shortfall
    armature["speeds"] = {k: 2 * g["stride"] * m["stride"] * b["leg"] / (g["stance"] * CLIPS[k] / FPS) for k, g in GAIT.items()}
