"""Turns a finished .blend into files for one game engine. Runs only the app's own code, and changes nothing in the .blend.

blender -b --factory-startup --disable-autoexec -P blender/export.py -- <blend> <out dir> <engine>
"""
import json, os, struct, sys, traceback
import bpy
import numpy as np
from mathutils import Matrix

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine import items, rig as people, world

GEAR = ("weapon", "shield")
CELL = 8                                # pixels per palette color, so scaling and compression cannot mix neighbors
LOOPS = {"idle", "walk", "run"}
# steps for everyone, then the step about swapping gear, for characters that can hold it
ENGINES = {
    "unity": dict(kind="fbx", gear_inside=True, steps=["Copy this folder into your project's Assets folder.",
        "Select character.fbx, open the Animation tab, and turn on Loop Time for idle, walk and run."],
        gear="""To swap gear, delete or hide weapon_model, then make weapon.fbx from another character a child of the "weapon" bone
   with position and rotation 0 and scale 1. Shields go on the "shield" bone in the same way."""),
    "unreal": dict(kind="fbx", gear_inside=False, note="UNTESTED: this export has not been tried in Unreal yet.", steps=[
        "Import character.fbx as a Skeletal Mesh, with Import Animations on.", "Turn on Loop for idle, walk and run where you play them."],
        gear="""Import weapon.fbx and shield.fbx as Static Meshes. In the skeleton, add a socket to the "weapon" and "shield" bones
   and attach the meshes there."""),
    "godot": dict(kind="glb", gear_inside=True, steps=["Copy this folder into your project. Godot imports it by itself, and idle, walk and run already loop."],
        gear="""To swap gear, hide weapon_model, add a BoneAttachment3D for the "weapon" bone and put weapon.glb from another character
   under it with no offset. Shields go on the "shield" bone in the same way."""),
    "generic": dict(kind="glb", gear_inside=True, steps=["Load character.glb. Loop idle, walk and run."],
        gear="""To swap gear, hide weapon_model and make weapon.glb from another character a child of the "weapon" node with no offset.
   Shields go on the "shield" node in the same way."""),
}

def _steps(profile, can_hold): return _numbered(profile, profile["steps"] + ([profile["gear"]] if can_hold else []))

def _numbered(profile, steps):
    return "\n".join(([profile["note"]] if "note" in profile else []) + [f"{i}. {s}" for i, s in enumerate(steps, 1)])

def _enlarge_palette(objects, out):
    """One larger image with power-of-two sides, and the texture positions moved to match."""
    images = {n.image for o in objects for m in o.data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE"}
    old = images.pop()
    w, h = old.size
    px = np.array(old.pixels[:], dtype=np.float32).reshape(h, w, 4)
    wide = 1
    while wide < w: wide *= 2
    big = np.repeat(np.repeat(np.concatenate([px, np.repeat(px[:, -1:], wide - w, 1)], 1), CELL, 0), CELL, 1)
    im = bpy.data.images.new("palette", wide * CELL, h * CELL)
    im.pixels.foreach_set(big.ravel())
    im.filepath_raw, im.file_format = os.path.join(out, "palette.png"), "PNG"
    im.save()
    for mesh in {o.data for o in objects}:
        for d in mesh.uv_layers[0].data: d.uv.x *= w / wide
    for mat in {m for o in objects for m in o.data.materials}:
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE": n.image, n.interpolation = im, "Closest"

def _select(objects):
    for o in bpy.context.scene.objects: o.select_set(o in objects)
    bpy.context.view_layer.objects.active = objects[0]

def _write(path, objects, animated):
    _select(objects)
    if path.endswith(".glb"):
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_animations=animated,
                                  export_animation_mode="NLA_TRACKS", export_cameras=False, export_lights=False)
        gltf, rest = read_glb(path)
        for s in gltf.get("samplers", []): s["minFilter"] = s["magFilter"] = 9728
        _write_glb(path, gltf, rest)
    else:
        bpy.ops.export_scene.fbx(filepath=path, use_selection=True, object_types={"ARMATURE", "MESH"}, apply_scale_options="FBX_SCALE_ALL",
                                 bake_space_transform=not animated, add_leaf_bones=False, mesh_smooth_type="FACE", path_mode="COPY", embed_textures=True,
                                 bake_anim=animated, bake_anim_use_nla_strips=True, bake_anim_use_all_actions=False,
                                 bake_anim_force_startend_keying=True, bake_anim_simplify_factor=0)

def read_glb(path):
    with open(path, "rb") as f: b = f.read()
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b[20 + n:]

def _write_glb(path, gltf, rest):
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f: f.write(struct.pack("<4sIIII", b"glTF", 2, 20 + len(text) + len(rest), len(text), 0x4E4F534A) + text + rest)

def _in_bone_space(ob, rig, name, first=Matrix.Identity(4)):
    """A copy of the gear that sits right when it is made a child of the bone without any offset."""
    bone = rig.data.bones[name].matrix_local
    turn = Matrix.Rotation(np.pi / 2, 4, "X")            # undoes the turn from Z up to Y up that both file formats make
    copy = bpy.data.objects.new(ob.name + "_file", ob.data.copy())
    copy.data.transform(turn @ bone.inverted() @ Matrix.Translation(bone.translation) @ first)
    bpy.context.scene.collection.objects.link(copy)
    return copy

def load(path):
    if path.endswith(".glb"): bpy.ops.import_scene.gltf(filepath=path)
    else: bpy.ops.import_scene.fbx(filepath=path)

def verify(path, bones, clips, objects):
    """Load the file again in an empty scene and look for everything that has to be in it."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    load(path)
    name = os.path.basename(path)
    def need(ok, what): 
        if not ok: raise RuntimeError(f"{name} is not complete: {what}")
    found = {o.name for o in bpy.context.scene.objects if o.type == "MESH"}
    need(objects <= found, f"objects {sorted(objects - found)} are missing")
    need(any(im.size[0] and im.size[0] % CELL == 0 for im in bpy.data.images), "the palette is missing")
    rig = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    need(len(rig.data.bones if rig else []) == bones, "bones are missing")
    have = {a.name for a in bpy.data.actions}
    need(all(any(c in a for a in have) for c in clips), f"clips are missing, it has {sorted(have)}")

HOLD = {                                # how to put something that was made on its own into a hand
    "unity": """Make {file} a child of the "{bone}" bone of any character from Agine, with position and rotation 0 and scale 1.""",
    "unreal": """Import {file} as a Static Mesh. In the character's skeleton, add a socket to the "{bone}" bone and attach the mesh there.""",
    "godot": """Under a character's skeleton, add a BoneAttachment3D for the "{bone}" bone, and put {file} under it with no offset.""",
    "generic": """Make {file} a child of the "{bone}" bone of any character from Agine, with no offset.""",
}

def export_item(scene, meta, out, engine):
    """One file: in the space of the bone that holds it, or standing on its own."""
    profile, name, bone = ENGINES[engine], meta["body"], items.slot(meta)
    file, ob = f"{name}.{profile['kind']}", scene.objects["item"]
    _enlarge_palette([ob], out)
    if bone:
        arm = people.skeleton(people.measure(leg=.62, shoulder_x=.25, torso=.44, arm=.56, hip_x=.11), "rig")          # bones point the same way in every build
        copy = _in_bone_space(ob, arm, bone, items.into_hand(meta))
    else:
        copy = ob.copy()
        scene.collection.objects.link(copy)
        copy.matrix_world = Matrix.Identity(4)
    ob.name, copy.name = "original", name
    _write(os.path.join(out, file), [copy], False)
    steps = ["Copy this folder into your project."] if engine != "generic" else []
    steps.append(HOLD[engine].format(file=file, bone=bone) if bone else f"Place {file} in your scene. Its origin is at the bottom, in the middle, so it stands on the floor at height 0.")
    if meta["weapon_type"]: steps.append(f"When a character holds it, play the clip attack_{meta['weapon_type']}, which every human-shaped character has.")
    if bone and name != "shield": steps.append("If the character already has a weapon, hide weapon_model first.")
    elif bone: steps.append("If the character already has a shield, hide shield_model first.")
    with open(os.path.join(out, "info.json"), "w", encoding="utf-8") as f:
        json.dump({"name": meta["name"], "engine": engine, "kind": name, "file": file, **({"attach": bone} if bone else {}), **({"attack": f"attack_{meta['weapon_type']}"} if meta["weapon_type"] else {})}, f, indent=1)
    with open(os.path.join(out, "README.txt"), "w", encoding="utf-8") as f:
        f.write(f"""{meta['name']}, made for {engine.capitalize() if engine != 'generic' else 'any engine that reads GLB'}

{_numbered(profile, steps)}

Colors come from palette.png, which is also inside the model file.
""")
    verify(os.path.join(out, file), 0, set(), {name})

def export(blend, out, engine):
    profile = ENGINES[engine]
    kind = profile["kind"]
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    scene = bpy.context.scene
    meta = json.loads(scene["agine_meta"])
    if meta.get("body") in items.KINDS: return export_item(scene, meta, out, engine)
    if meta.get("body") in world.KINDS:
        import export_world                             # here, because it needs this file too
        return export_world.export_world(scene, meta, out, engine)
    rig, body = scene.objects["rig"], scene.objects["body"]
    gear = {n: scene.objects[n] for n in GEAR if n in scene.objects}
    speeds = rig["speeds"].to_dict()
    scene.frame_set(0)
    _enlarge_palette([body, *gear.values()], out)
    files = {}
    for n, ob in gear.items():
        copy = _in_bone_space(ob, rig, ob.parent_bone)
        ob.name, copy.name = f"{n}_model", n
        files[f"{n}.{kind}"] = copy
    for b in rig.data.bones: b.name = b.name.replace(".", "_")
    if engine == "unreal": rig.name = "Armature"            # Unreal drops an object with this name instead of adding a bone for it
    clips = [t.name for t in rig.animation_data.nla_tracks]
    for t in rig.animation_data.nla_tracks:
        t.mute = False
        if engine == "godot" and t.name in LOOPS: t.name = t.strips[0].name = t.name + "-loop"
    inside = [rig, body, *(gear.values() if profile["gear_inside"] else [])]
    checks = [(f"character.{kind}", len(rig.data.bones), set(clips), {o.name for o in inside if o.type == "MESH"})]
    for f, ob in files.items():
        checks.append((f, 0, set(), {ob.name}))
        _write(os.path.join(out, f), [ob], False)
    _write(os.path.join(out, f"character.{kind}"), inside, True)

    info = {"name": meta["name"], "engine": engine, "speeds": speeds, "clips": clips, "loops": sorted(LOOPS & set(clips)), "attach": {n: n for n in gear}}
    if any(c.startswith("attack_") for c in clips): info["attack"] = f"attack_{meta.get('weapon_type') or 'bite'}"
    with open(os.path.join(out, "info.json"), "w", encoding="utf-8") as f: json.dump(info, f, indent=1)
    with open(os.path.join(out, "README.txt"), "w", encoding="utf-8") as f:
        f.write(f"""{meta['name']}, made for {engine.capitalize() if engine != 'generic' else 'any engine that reads GLB'}

{_steps(profile, 'weapon' in rig.data.bones)}

Animations play in place: your game moves the character. At normal playback speed the feet match the ground at
walk: {speeds['walk']:.2f} meters per second
run: {speeds['run']:.2f} meters per second

Colors come from palette.png, which is also inside the model files.
""")
    for f, bones, wanted, objects in checks: verify(os.path.join(out, f), bones, wanted, objects)

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:][:3]
    try:
        export(os.path.realpath(args[0]), os.path.realpath(args[1]), args[2])
        print("AGINE_EXPORTED", flush=True)
    except Exception as e:
        traceback.print_exc()
        print("AGINE_ERROR " + json.dumps({"type": "AppError", "message": f"{e}", "line": None}), flush=True)
        sys.exit(1)
