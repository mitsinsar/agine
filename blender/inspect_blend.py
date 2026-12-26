"""Process 2: checks and pictures of a built .blend. Runs only the app's own code.

blender -b --factory-startup --disable-autoexec -P blender/inspect_blend.py -- <blend> <out dir> <preset dir>
"""
import json, os, sys, traceback
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine import checks, render

def passed(results): return all(c["ok"] or c["warn_only"] for c in results)

def inspect(blend, out, preset_dir):
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: preset = json.load(f)
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    scene = bpy.context.scene
    meta = json.loads(scene["agine_meta"])
    results = checks.run_checks(scene, preset["triangle_budget"], preset["palette"], preset.get("triangle_target"))
    rig, body = scene.objects["rig"], scene.objects["body"]
    scene.frame_set(0)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "character.glb"), export_format="GLB", export_animation_mode="NLA_TRACKS",
                              export_yup=True, export_cameras=False, export_lights=False)
    render.render_all(scene, meta, out)
    meta["gear"] = [n for n in ("weapon", "shield") if n in scene.objects]
    report = {
        "ok": passed(results), "checks": results, "meta": meta,
        "triangles": next(c["value"] for c in results if c["id"] == "triangles"),
        "height": round(max(v.co.z for v in body.data.vertices), 2), "speeds": rig["speeds"].to_dict()}
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8") as f: json.dump(report, f, indent=1)

def main(inspect):
    blend_path, out_dir, preset_path = (os.path.realpath(p) for p in sys.argv[sys.argv.index("--") + 1:][:3])
    try:
        inspect(blend_path, out_dir, preset_path)
    except Exception as e:
        traceback.print_exc()
        print("AGINE_ERROR " + json.dumps({"type": "AppError", "message": f"{type(e).__name__}: {e}", "line": None}), flush=True)
        sys.exit(1)

if __name__ == "__main__": main(inspect)
