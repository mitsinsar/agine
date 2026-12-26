"""Process 2 for everything that is made from item.py: checks and pictures of a built .blend. Runs only the app's own code.

blender -b --factory-startup --disable-autoexec -P blender/inspect_item.py -- <blend> <out dir> <preset dir>
"""
import json, os, sys
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine import bodies, items, motion, render, world
import inspect_blend

def inspect(blend, out, preset_dir):
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: preset = json.load(f)
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    scene = bpy.context.scene
    meta, ob = json.loads(scene["agine_meta"]), scene.objects["item"]
    placed = meta["body"] in world.KINDS
    results = (world if placed else items).run_checks(ob, meta, preset)
    big = world.size(ob) if placed else None
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "character.glb"), export_format="GLB", export_yup=True, export_animations=bool(meta.get("clips")), export_animation_mode="NLA_TRACKS", export_cameras=False, export_lights=False)
    camera = render.setup(scene)
    render.sheet(scene, None, camera, [("", 0, a) for a in render.VIEWS.values()], 400, 4, out, "still.png")
    render.sheet(scene, None, camera, [("", 0, 35)], 512, 1, out, "thumb.png")

    scene.render.fps = motion.FPS
    arm, b, _ = items.mannequin()
    poses = arm
    if placed:
        motion.animate(arm, b, None, preset.get("motion"), None)
        ob.location.x = -.45 - max(p.points[:, 0].max() for p in world.shapes(ob))              # beside someone, to see how large it is
        poses, shots = world.pose(ob), world.shots(meta["clips"])
    elif items.slot(meta):
        copy = items.give(ob, meta, arm)
        scene.collection.objects.unlink(ob)
        kind = meta["weapon_type"] or ("unarmed" if meta["body"] == "shield" else "one_handed")
        scene["agine_meta"] = json.dumps({**meta, "body": "humanoid", "weapon_type": kind})
        held = [v.co.copy() for v in copy.data.vertices] if copy.name == "weapon" else None
        bpy.context.view_layer.update()
        copy.matrix_world = items.T(*arm.data.bones[copy.name].head_local)
        motion.animate(arm, b, None, preset.get("motion"), held)
        results.append(items.in_hand(scene))
        attack = motion.ATTACK_FOR[kind]
        shots = [("idle", 0, 0), ("idle", 0, 90), ("walk", 8, 35), ("run", 5, 35)] + [(attack, f, 35) for f in bodies.ATTACK_FRAMES[attack]]
    else:
        ob.matrix_world = items.T(-.4 - ob.dimensions.x / 2, 0, 0) @ ob.matrix_world          # beside someone, to see how large it is
        motion.animate(arm, b, None, preset.get("motion"), None)
        shots = [("idle", 0, 0), ("idle", 0, 35)]
    render.sheet(scene, poses, camera, shots, 400, 4, out, "motion.png")

    report = {"ok": inspect_blend.passed(results), "checks": results, "meta": {**meta, "gear": []}, "triangles": next(c["value"] for c in results if c["id"] == "triangles"),
              **({"size": big, **({"drive": meta["drive"]} if "drive" in meta else {})} if placed else {}),
              "height": big[2] if placed else round(max(v.co.z for v in ob.data.vertices) - min(v.co.z for v in ob.data.vertices), 2)}
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8") as f: json.dump(report, f, indent=1)

if __name__ == "__main__": inspect_blend.main(inspect)
