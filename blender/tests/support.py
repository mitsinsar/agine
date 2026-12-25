import bpy

COLORS = {"red": "B63A32", "blue": "2F5D9B", "steel": "A9B4C2"}

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def simple_armature(bones=("hips", "head")):
    ob = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for i, name in enumerate(bones):
        e = ob.data.edit_bones.new(name)
        e.head, e.tail = (0, 0, i), (0, 0, i + 1)
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob

def signed_volume(me):
    me.calc_loop_triangles()
    v = me.vertices
    return sum(v[a].co.dot(v[b].co.cross(v[c].co)) for a, b, c in (t.vertices for t in me.loop_triangles)) / 6
