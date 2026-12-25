"""Humanoid measurements and the one skeleton layout every humanoid shares. Faces -Y; left is +X."""
import bpy

RANGES = {"leg": (.35, .85), "shoulder_x": (.18, .42), "torso": (.32, .60), "arm": (.42, .70), "hip_x": (.08, .19)}
ANKLE, PALM = .13, .065

def measure(leg, shoulder_x, torso, arm, hip_x):
    for name, value in dict(leg=leg, shoulder_x=shoulder_x, torso=torso, arm=arm, hip_x=hip_x).items():
        lo, hi = RANGES[name]
        if not lo <= value <= hi: raise ValueError(f"{name} is {value}, but must be from {lo} to {hi}")
    if shoulder_x > .75 * arm:
        raise ValueError(f"shoulder_x {shoulder_x} is too wide for arm {arm}: the hands could not meet. Keep it under 0.75 * arm")
    hip = ANKLE + leg
    hips = hip + .06
    neck = hips + .08 + torso
    shoulder = neck - .08
    return dict(leg=leg, ankle=ANKLE, hip_x=hip_x, hip_z=hip, hips_z=hips, spine_z=hips + .08, chest_z=hips + .08 + torso * .42,
                neck_z=neck, shoulder=(shoulder_x, shoulder), elbow_z=shoulder - arm * .52, wrist_z=shoulder - arm,
                knee_z=ANKLE + leg / 2, arm=arm)

def skeleton(b, name):
    ob = bpy.data.objects.new(name, bpy.data.armatures.new(name))
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    edit = ob.data.edit_bones
    def bone(n, head, tail, parent=None):
        e = edit.new(n)
        e.head, e.tail, e.roll = head, tail, 0
        if parent: e.parent = edit[parent]
    bone("root", (0, 0, 0), (0, .2, 0))
    bone("hips", (0, 0, b["hips_z"]), (0, 0, b["spine_z"]), "root")
    bone("spine", (0, 0, b["spine_z"]), (0, 0, b["chest_z"]), "hips")
    bone("chest", (0, 0, b["chest_z"]), (0, 0, b["neck_z"]), "spine")
    bone("neck", (0, 0, b["neck_z"]), (0, 0, b["neck_z"] + .05), "chest")
    bone("head", (0, 0, b["neck_z"] + .05), (0, 0, b["neck_z"] + .42), "neck")
    for S, s in (("L", 1), ("R", -1)):
        x, z = s * b["shoulder"][0], b["shoulder"][1]
        bone(f"upper_arm.{S}", (x, 0, z), (x, 0, b["elbow_z"]), "chest")
        bone(f"forearm.{S}", (x, 0, b["elbow_z"]), (x, 0, b["wrist_z"]), f"upper_arm.{S}")
        bone(f"hand.{S}", (x, 0, b["wrist_z"]), (x, 0, b["wrist_z"] - .12), f"forearm.{S}")
        h = s * b["hip_x"]
        bone(f"thigh.{S}", (h, 0, b["hip_z"]), (h, 0, b["knee_z"]), "hips")
        bone(f"shin.{S}", (h, 0, b["knee_z"]), (h, 0, b["ankle"]), f"thigh.{S}")
        bone(f"foot.{S}", (h, 0, b["ankle"]), (h, -.18, b["ankle"]), f"shin.{S}")
    x = b["shoulder"][0]
    bone("weapon", (-x, 0, b["wrist_z"] - PALM), (-x, -.2, b["wrist_z"] - PALM), "hand.R")
    mid = (b["elbow_z"] + b["wrist_z"]) / 2
    bone("shield", (x, 0, mid), (x + .15, 0, mid), "forearm.L")
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob
