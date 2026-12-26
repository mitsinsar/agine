"""Between the two processes, or on a finished .blend: gives each object its own version of the preset's colors. Runs only the app's own code.

blender -b --factory-startup --disable-autoexec -P blender/recolor.py -- <blend> <preset dir> <colors as JSON: {"body": {"skin": "7C9A4E"}}>
"""
import json, os, sys, traceback
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine.palette import Palette

PARTS = ("body", "weapon", "shield", "item")

def _objects(scene):
    """(object, the part its colors belong to). The moving parts of a car or house hang on "item" and follow its colors."""
    found = [scene.objects[p] for p in PARTS if p in scene.objects]
    return [(ob, ob.name) for ob in found] + [(c, "item") for ob in found if ob.name == "item" for c in ob.children if c.type == "MESH"]

def recolor(blend, colors, preset_dir):
    """The image gets the preset's columns first, then once more for every object with colors of its own.
    So a column's number modulo the number of colors gives its name, however often a model is painted."""
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: palette = json.load(f)["palette"]
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    names, scene, columns = list(palette), bpy.context.scene, {f"0 {c}": v for c, v in palette.items()}
    n, blocks, nodes = len(names), {}, set()
    objects = _objects(scene)
    for ob, part in objects:
        nodes |= {x for m in ob.data.materials for x in m.node_tree.nodes if x.type == "TEX_IMAGE"}
        own = {c: v for c, v in colors.get(part, {}).items() if c in palette and v.upper() != palette[c].upper()}
        if part in blocks: continue
        blocks[part] = len(columns) // n if own else 0
        if own: columns |= {f"{blocks[part]} {c}": own.get(c, v) for c, v in palette.items()}
    old = {x.image for x in nodes}
    was = next(iter(old)).size[0]
    for ob, part in objects:
        for d in ob.data.uv_layers[0].data: d.uv.x = (blocks[part] * n + int(d.uv.x * was) % n + .5) / len(columns)
    for im in old: im.name = "old"
    new = Palette(columns).image()
    for x in nodes: x.image = new
    for im in old: bpy.data.images.remove(im)
    bpy.ops.wm.save_as_mainfile(filepath=blend)

if __name__ == "__main__":
    blend, preset_dir, text = sys.argv[sys.argv.index("--") + 1:][:3]
    try:
        recolor(os.path.realpath(blend), json.loads(text), os.path.realpath(preset_dir))
        print("AGINE_RECOLORED", flush=True)
    except Exception as e:
        traceback.print_exc()
        print("AGINE_ERROR " + json.dumps({"type": "AppError", "message": f"{type(e).__name__}: {e}", "line": None}), flush=True)
        sys.exit(1)
