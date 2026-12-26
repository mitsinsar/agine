"""Process 1 for a weapon, shield, item, building, piece of nature, vehicle or prop: turns <job>/character.py, a copy of Claude's item.py, into <job>/character.blend.

blender -b --factory-startup -P blender/build_item.py -- <job dir> <preset dir>
"""
import ast, json, os, sys
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agine import items, world
from agine.mesh import Model
from agine.palette import Palette
import build as person

def _check_contract(c, path):
    def fail(message, line=None): raise person.CharacterError("ContractError", message, line)
    with open(path, encoding="utf-8") as f: tree = ast.parse(f.read())
    for n in ast.walk(tree):                            # a character that holds this gets it inside a function, where these do not work
        if isinstance(n, ast.ImportFrom) and any(a.name == "*" for a in n.names): fail("import the names you need instead of import *", n.lineno)
        if isinstance(n, ast.Global): fail("item.py cannot use global", n.lineno)
        if isinstance(n, ast.ImportFrom) and n.module == "__future__": fail("item.py cannot import from __future__", n.lineno)
    meta = getattr(c, "META", None)
    if not isinstance(meta, dict): fail("META must be a dict at the top of item.py")
    if not callable(getattr(c, "item", None)): fail("item.py must define item(m)")
    if not (isinstance(meta.get("name"), str) and meta["name"].strip()): fail('META needs a "name"')
    if not (isinstance(meta.get("tags"), list) and all(isinstance(t, str) for t in meta["tags"])): fail('META needs "tags", a list of words')
    kind = meta.get("kind")
    if kind not in items.KINDS + world.KINDS: fail(f'META "kind" must be one of: {", ".join(items.KINDS + world.KINDS)}')
    if kind == "weapon" and meta.get("weapon_type") not in items.WEAPONS: fail(f'META "weapon_type" of a weapon must be one of: {", ".join(items.WEAPONS)}')
    if kind == "item" and not isinstance(meta.get("held"), bool): fail('META needs "held": True for something a character holds in the hand, False for something that stands on the floor')
    return {
        "name": meta["name"].strip(), "tags": meta["tags"], "body": kind, "held": kind in items.KINDS and (kind != "item" or meta["held"]), "weapon_type": meta["weapon_type"] if kind == "weapon" else "",
        **({"weapon_note": meta["weapon_note"].strip()[:200]} if isinstance(meta.get("weapon_note"), str) and meta["weapon_note"].strip() else {}),
    }

def build(job, preset_dir):
    with open(os.path.join(preset_dir, "preset.json"), encoding="utf-8") as f: preset = json.load(f)
    path = os.path.join(job, "character.py")
    c = person._load(path)
    meta = _check_contract(c, path)
    m = Model(Palette(preset["palette"], preset["metals"]))
    person._guard(path, lambda: c.item(m))
    ob = person._guard(path, lambda: m.to_object("item"))
    if meta["body"] in world.KINDS:
        def fail(message): raise person.CharacterError("ContractError", message)
        meta |= world.contract(c.META, m.moving, fail)
        meta |= person._guard(path, lambda: world.finish(ob, c.META, m.moving))
    elif m.moving: raise person.CharacterError("ContractError", f"a {meta['body']} has no moving parts, so draw everything without m.part")
    if meta["body"] not in world.KINDS: ob.matrix_world = items.standing(ob, meta)          # only for show: the points themselves stay where the hand needs them
    bpy.context.scene["agine_meta"] = json.dumps({**meta, "preset": preset["name"], "preset_version": preset["version"]})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(job, "character.blend"))

if __name__ == "__main__": person.main(build)
