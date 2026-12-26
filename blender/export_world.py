"""Buildings, nature, vehicles and props for one engine: a plain mesh, or with moving parts the way each engine can play them. Called by export.py."""
import json, math, os
import bpy
from mathutils import Matrix, Quaternion, Vector
import export
from agine import world

# How code turns one part. FBX files hang every part on a bone, and a bone's own Y runs along its axis.
TURN = {
    "unity": "In a script, turn the object with the part's name about its own Y axis, for example transform.Rotate(0, degrees, 0). It moves its _model along.",
    "unreal": "In the Animation Blueprint, turn the bone with the part's name about its own Y axis with a Transform (Modify) Bone node. For a drivable car, give the wheel bones to a Chaos vehicle.",
    "godot": "In a script, turn the node with the part's name, for example rotate_object_local(Vector3.{AXIS}, angle). Its origin is the pivot.",
    "generic": "In code, turn the node with the part's name about the axis in the list. Its origin is the pivot.",
}
START = {
    "unity": "Copy this folder into your project's Assets folder, and drag {file} into the scene.", "unreal": "Import {file} as a Skeletal Mesh, with Import Animations on. Every moving part is a bone.",
    "godot": "Copy this folder into your project and put {file} into a scene.", "generic": "Load {file}.",
}
LOOP = {
    "unity": "Select {file}, open the Animation tab, and turn on Loop Time for {loops}.", "unreal": "Turn on Loop for {loops} where you play the clips.",
    "godot": "These clips loop by themselves: {loops}.", "generic": "Loop these clips: {loops}.",
}
STILL = START | {"unreal": "Import {file} as a Static Mesh."}
DOES = {"roll": "rolls", "spin": "turns", "open": "opens", "sway": "sways", "aim": "aims"}
# glTF and the engines that read it here have Y up: a Blender axis keeps its line but changes its name
Y_UP = {"X": "X", "Y": "Z", "Z": "Y"}

def _rig(ob, parts, kind, engine):
    """A skeleton with a bone for the body and one for each part, with the same clips. Returns it and the meshes on it."""
    joined = engine == "unreal"
    clips, _ = world.plan(ob, kind)
    arm = bpy.data.objects.new("Armature" if joined else kind, bpy.data.armatures.new(kind))          # Unreal drops an object with this name instead of adding a bone for it
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    root = arm.data.edit_bones.new("root")
    root.head, root.tail = (0, 0, 0), (0, 0, .2)
    for p in parts:
        b = arm.data.edit_bones.new(p.name)
        b.head = p.location
        b.tail = p.location + .2 * Vector(world.AXES[p["move"]["axis"]])
        b.parent = root
    bpy.ops.object.mode_set(mode="OBJECT")
    data = arm.animation_data_create()
    for clip, (last, angles) in clips.items():
        data.action = action = bpy.data.actions.new(clip)
        for p in parts:
            pb = arm.pose.bones[p.name]
            pb.rotation_mode = "QUATERNION"
            was = None
            for f in range(last + 1):
                q = Quaternion((0, 1, 0), math.radians(angles[p.name](f)) if p.name in angles else 0)
                if was: q.make_compatible(was)
                pb.rotation_quaternion = was = q
                pb.keyframe_insert("rotation_quaternion", frame=f)
        track = data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 0, action)
    data.action = None
    for pb in arm.pose.bones: pb.matrix_basis = Matrix()
    places = {o.name: o.matrix_world.copy() for o in (ob, *parts)}
    for p in parts: p.animation_data_clear()
    if joined:
        for o in (ob, *parts):
            o.vertex_groups.new(name="root" if o == ob else o.name).add(range(len(o.data.vertices)), 1, "REPLACE")
            o.parent = None
            o.matrix_world = places[o.name]
        export._select([ob, *parts])
        with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob, *parts]): bpy.ops.object.join()
        ob.name, ob.parent = f"{kind}_model", arm
        ob.modifiers.new("Armature", "ARMATURE").object = arm
        return arm, [ob]
    for o in (ob, *parts):
        bone, place = "root" if o == ob else o.name, places[o.name]
        o.parent, o.parent_type, o.parent_bone = arm, "BONE", bone
        bpy.context.view_layer.update()
        o.matrix_world = place
        o.name = f"{kind if o == ob else bone}_model"
    return arm, [ob, *parts]

def export_world(scene, meta, out, engine):
    kind, profile, ob = meta["body"], export.ENGINES[engine], scene.objects["item"]
    parts, clips, file = world.movers(ob), meta["clips"], f"{kind}.{profile['kind']}"
    export._enlarge_palette([ob, *parts], out)
    ob.matrix_world = Matrix.Identity(4)
    scene.frame_set(0)                                      # the pose of this frame becomes the rest pose in the file
    loops = [c for c in clips if c in world.LOOPS]
    names, bones = {kind, *(p.name for p in parts)}, 0
    if not parts or profile["kind"] == "glb":
        ob.name = kind
        for p in parts:
            for t in p.animation_data.nla_tracks:
                t.mute = False
                if engine == "godot" and t.name in loops: t.name = t.strips[0].name = t.name + "-loop"
        export._write(os.path.join(out, file), [ob, *parts], bool(parts))
    else:
        bones = len(parts) + 1
        arm, meshes = _rig(ob, parts, kind, engine)
        names = {m.name for m in meshes}
        export._write(os.path.join(out, file), [arm, *meshes], True)

    fbx = profile["kind"] == "fbx"
    def about(p):
        axis = "Y" if fbx else Y_UP[p["axis"]]
        x, y, z = p["at"]
        # where the pivot is in the engine: meters, and the engine's own up and front
        return {"name": p["name"], "does": DOES[p["move"]], "clip": world.clip_of(kind, p["move"]), "axis": axis, "pivot": [round(v, 3) for v in ((x, z, -y) if engine in ("godot", "generic") else (-x, z, -y) if engine == "unity" else (x * 100, y * 100, z * 100))],
                **({"degrees": abs(p["angle"])} if p["move"] in ("open", "aim", "sway") else {})}
    moving, words = [about(p) for p in meta["moving"]], {"file": file, "loops": " and ".join(filter(None, [", ".join(loops[:-1]), *loops[-1:]]))}
    steps = [s.format(**words) for s in ([START[engine], *([LOOP[engine]] if loops else [])] if parts else [STILL[engine]])]
    steps.append("It stands on the floor at height 0, and its origin is at the bottom, in the middle.")
    if "drive" in meta: steps.append(f"The clip drive turns the wheels in place: your game moves the vehicle. At normal playback speed they fit {meta['drive']:.2f} meters per second, so play it at your speed divided by {meta['drive']:.2f}.")
    if "open" in clips: steps.append("The clip open plays once and ends open. Play it backwards to close." + (" It opens everything at the same time." if sum(p["move"] == "open" for p in meta["moving"]) > 1 else ""))
    if parts: steps.append(TURN[engine].replace("{AXIS}", {"X": "RIGHT", "Y": "UP", "Z": "BACK"}[moving[0]["axis"]]))
    with open(os.path.join(out, "info.json"), "w", encoding="utf-8") as f:
        json.dump({"name": meta["name"], "engine": engine, "kind": kind, "file": file, **({"clips": list(clips), "loops": loops, "parts": moving} if parts else {}), **({"speeds": {"drive": meta["drive"]}} if "drive" in meta else {})}, f, indent=1)
    table = "\n".join(f"- {p['name']}: {p['does']} about its {p['axis']} axis" + (f", up to {p['degrees']:g} degrees" if "degrees" in p else "") + f", in the clip {p['clip']}" for p in moving)
    with open(os.path.join(out, "README.txt"), "w", encoding="utf-8") as f:
        f.write(f"""{meta['name']}, made for {engine.capitalize() if engine != 'generic' else 'any engine that reads GLB'}

{export._numbered(profile, steps)}
{f'''
Moving parts:
{table}
''' if parts else ''}
Colors come from palette.png, which is also inside the model file.
""")
    export.verify(os.path.join(out, file), bones, set(clips), names)
