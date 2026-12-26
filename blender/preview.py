"""A quick look at a script that is still being written: draws what is there so far into <job>/live.glb. Runs generated code, like build.py.

blender -b --factory-startup -P blender/preview.py -- <job dir> <preset dir> <kit dir> character|item <colors as JSON, like recolor.py>

The kit is the one the real build will use, which may be an older one that a preset brought along, so only its plainest parts are used here.
Anything can be missing or wrong in half a script. That is no error: what can be drawn is drawn, and without a shape there is no file.
"""
import ast, json, os, sys, types
import bpy
from mathutils import Matrix

sys.dont_write_bytecode = True

def _parse(lines):
    try: return ast.parse("\n".join(lines) + "\n")
    except (SyntaxError, ValueError, RecursionError, MemoryError): return None

def cut(source):
    """The longest beginning of a script that can run, as (source, tree). Works line by line, so a function or loop keeps its finished statements."""
    lines = source.split("\n")[:-1]                     # the last line has no end yet: `x = 1` may become `x = 10`
    while lines:
        tree = _parse(lines)
        if not tree: lines.pop(); continue
        last = tree
        while getattr(last, "body", None) and isinstance(last.body, list):
            last = (getattr(last, "orelse", None) or last.body)[-1]
            if isinstance(last, ast.While): break       # what ends the loop may not be written yet
        else: return "\n".join(lines) + "\n", tree
        del lines[last.lineno - 1:]
    return "", ast.Module([], [])

def _tried(run):
    """What it returns, or None when it fails: a later preview will have more."""
    try: return run()
    except (Exception, SystemExit) as e: print(f"preview: {type(e).__name__}: {e}")

def _load(source):
    """Runs the top of the script one statement at a time, so that a mistake in one does not lose the others."""
    module = types.ModuleType("character")
    for node in cut(source)[1].body:
        _tried(lambda: exec(compile(ast.Module([node], []), "character.py", "exec"), module.__dict__))
    return module

def _draw(c, name, palettes, *more):
    """The object made of the shapes that came before the first mistake."""
    from agine.mesh import Model
    run = getattr(c, name, None)
    if not callable(run): return
    m = Model(palettes(name))
    _tried(lambda: run(m, *more))
    ob = _tried(lambda: m.to_object(name)) if m.points else None
    for x in (*bpy.data.materials, *bpy.data.images): x.name = f"{name} {x.name}"       # the next object gets its own, because the owner may have painted each differently
    return ob

def _character(c, palettes):
    from agine import rig
    try: from agine.bodies import BODIES
    except ImportError: BODIES = {}                     # a kit from before animals
    meta = c.META if isinstance(getattr(c, "META", None), dict) else {}
    animal = BODIES.get("quadruped") if meta.get("body") == "quadruped" else None
    kind = animal or rig
    b = _tried(lambda: kind.measure(**c.BUILD))
    if not b: return                                    # every shape hangs on these measurements
    _draw(c, "body", palettes, b)
    if animal: return
    gear = [ob for ob in (_draw(c, name, palettes) for name in ("weapon", "shield")) if ob]
    if not gear: return
    arm = rig.skeleton(b, "rig")
    for ob in gear: ob.matrix_world = Matrix.Translation(arm.data.bones[ob.name].head_local)
    bpy.data.objects.remove(arm)

def _item(c, palettes):
    from agine import items
    ob = _draw(c, "item", palettes)
    meta = c.META if isinstance(getattr(c, "META", None), dict) else {}
    if ob: ob.matrix_world = items.standing(ob, {"body": meta.get("kind")})

def preview(job, preset_dir, item=False, colors={}):
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: preset = json.load(f)
    with open(os.path.join(job, "character.py"), encoding="utf-8") as f: source = f.read()
    if preset_dir not in sys.path: sys.path.insert(0, preset_dir)
    from agine.palette import Palette
    (_item if item else _character)(_load(source), lambda name: Palette({**preset["palette"], **colors.get(name, {})}, preset["metals"]))
    if not any(o.type == "MESH" for o in bpy.data.objects): return False
    bpy.ops.export_scene.gltf(filepath=os.path.join(job, "live.glb"), export_format="GLB", export_yup=True, export_animations=False, export_skins=False,
                              export_morph=False, export_cameras=False, export_lights=False)
    return True

def main():
    *folders, kind, colors = sys.argv[sys.argv.index("--") + 1:][:5]
    job, preset_dir, kit = map(os.path.realpath, folders)
    sys.path.insert(0, kit)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    preview(job, preset_dir, kind == "item", json.loads(colors))

if __name__ == "__main__": main()
