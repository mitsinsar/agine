"""Process 1: turns <job>/character.py into <job>/character.blend. This is the process that runs generated code.

blender -b --factory-startup -P blender/build.py -- <job dir> <preset dir>
"""
import json, os, sys, traceback, types
import bpy
from mathutils import Matrix

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine import bodies, motion
from agine.mesh import Model
from agine.palette import Palette

GEAR = {"weapon": "weapon", "shield": "shield"}         # object name -> bone it hangs on

class CharacterError(Exception):
    def __init__(self, type, message, line=None):
        super().__init__(message)
        self.info = {"type": type, "message": message, "line": line}

def _guard(path, run):
    """Run part of the character script and report failures by their line in it."""
    try:
        return run()
    except CharacterError:
        raise
    except SyntaxError as e:
        raise CharacterError("SyntaxError", e.msg, e.lineno)
    except Exception as e:
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == path]
        text = e.args[0] if isinstance(e, KeyError) and e.args else e
        raise CharacterError(type(e).__name__, f"{text}", lines[-1] if lines else None)

def _load(path):
    module = types.ModuleType("character")
    with open(path, encoding="utf-8") as f: source = f.read()
    _guard(path, lambda: exec(compile(source, path, "exec"), module.__dict__))
    return module

def _check_contract(c, allowed):
    def fail(message): raise CharacterError("ContractError", message)
    for name in ("META", "BUILD"):
        if not isinstance(getattr(c, name, None), dict): fail(f"{name} must be a dict at the top of character.py")
    if not callable(getattr(c, "body", None)): fail("character.py must define body(m, b)")
    if not (isinstance(c.META.get("name"), str) and c.META["name"].strip()): fail('META needs a "name"')
    if not (isinstance(c.META.get("tags"), list) and all(isinstance(t, str) for t in c.META["tags"])): fail('META needs "tags", a list of words')
    name = c.META.get("body", "humanoid")
    if name not in allowed: fail(f'META "body" must be one of: {", ".join(allowed)}')
    ranges = bodies.BODIES[name].ranges
    missing, extra = set(ranges) - set(c.BUILD), set(c.BUILD) - set(ranges)
    if missing or extra: fail(f"BUILD needs exactly: {', '.join(ranges)}. Missing: {sorted(missing)}. Unknown: {sorted(extra)}")
    if name == "quadruped":
        if any(callable(getattr(c, g, None)) for g in GEAR): fail("a four-legged animal cannot hold gear, so remove weapon(m) and shield(m)")
        if c.META.get("weapon_type"): fail('a four-legged animal has no "weapon_type", because it always bites')
        return name
    kind = c.META.get("weapon_type")
    if kind not in motion.ATTACK_FOR: fail(f'META "weapon_type" must be one of: {", ".join(motion.ATTACK_FOR)}')
    armed = callable(getattr(c, "weapon", None))
    if kind != "unarmed" and not armed: fail(f'weapon_type is "{kind}", so character.py must define weapon(m)')
    if kind == "unarmed" and armed: fail('there is a weapon(m), so weapon_type cannot be "unarmed"')
    return name

def build(job, preset_dir):
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: preset = json.load(f)
    if preset_dir not in sys.path: sys.path.insert(0, preset_dir)
    path = os.path.join(job, "character.py")
    c = _load(path)
    name = _check_contract(c, preset.get("bodies", ["humanoid"]))
    kind = bodies.BODIES[name]
    bpy.context.scene.render.fps = motion.FPS
    palette = Palette(preset["palette"], preset["metals"])
    b = _guard(path, lambda: kind.measure(**c.BUILD))
    arm = kind.skeleton(b, "rig")

    m = Model(palette)
    _guard(path, lambda: c.body(m, b))
    _guard(path, lambda: m.to_object("body", arm))
    held = None
    for item, bone in GEAR.items():
        draw = getattr(c, item, None)
        if not callable(draw): continue
        g = Model(palette)
        _guard(path, lambda: draw(g))
        ob = _guard(path, lambda: g.to_object(item))
        if item == "weapon": held = [v.co.copy() for v in ob.data.vertices]
        ob.parent, ob.parent_type, ob.parent_bone = arm, "BONE", bone
        bpy.context.view_layer.update()
        ob.matrix_world = Matrix.Translation(arm.data.bones[bone].head_local)
    _guard(path, lambda: kind.animate(arm, b, getattr(c, "FIT", None), preset.get("motion"), held))
    bpy.context.scene["agine_meta"] = json.dumps({
        "name": c.META["name"].strip(), "tags": c.META["tags"], "body": name, "weapon_type": c.META.get("weapon_type") or "",
        **({"weapon_note": c.META["weapon_note"].strip()[:200]} if isinstance(c.META.get("weapon_note"), str) and c.META["weapon_note"].strip() else {}),
        "preset": preset["name"], "preset_version": preset["version"], "measure": b})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(job, "character.blend"))

def main(build):
    job_dir, preset_path = (os.path.realpath(p) for p in sys.argv[sys.argv.index("--") + 1:][:2])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        build(job_dir, preset_path)
    except CharacterError as e:
        print("AGINE_ERROR " + json.dumps(e.info), flush=True)
        sys.exit(1)
    except Exception as e:
        traceback.print_exc()
        print("AGINE_ERROR " + json.dumps({"type": "AppError", "message": f"{type(e).__name__}: {e}", "line": None}), flush=True)
        sys.exit(1)

if __name__ == "__main__": main(build)
