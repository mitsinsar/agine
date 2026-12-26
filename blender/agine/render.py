"""Pictures of a built character: turnaround, motion and thumbnail."""
import math, os
import bpy
import numpy as np
from mathutils import Matrix, Vector
from . import bodies

VIEWS = {"front": 0, "three_quarter": 35, "side": 90, "back": 180}
STILLS = [("idle", 0, a) for a in VIEWS.values()]

def _direction(azimuth):
    a = math.radians(-azimuth)
    return Vector((math.sin(a), -math.cos(a), .24)).normalized()        # from the character toward the camera

def setup(scene):
    cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    cam.data.type = "ORTHO"
    scene.collection.objects.link(cam)
    scene.camera = cam
    lights = []
    for energy, turn in ((3.2, (50, 0, -35)), (1.0, (60, 0, 120))):
        light = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        light.data.energy, light.data.angle = energy, .1
        light.rotation_euler = [math.radians(d) for d in turn]
        scene.collection.objects.link(light)
        lights.append((light, light.rotation_euler.to_matrix()))
    world = bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs[0].default_value, background.inputs[1].default_value = (.55, .60, .68, 1), .7
    scene.render.engine = "BLENDER_EEVEE"
    if os.environ.get("GALLIUM_DRIVER") == "llvmpipe": scene.eevee.taa_render_samples = 1      # no graphics card: the usual 64 would take minutes
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    return cam, lights

def _pose(scene, rig, clip, frame):
    if not rig: return                                                  # an item on its own does not move
    if callable(rig): return rig(clip, frame)                           # a car or a house poses itself
    for t in rig.animation_data.nla_tracks: t.mute = t.name != clip
    scene.frame_set(frame)

def _points(scene):
    graph, out = bpy.context.evaluated_depsgraph_get(), []
    for ob in scene.objects:
        if ob.type != "MESH": continue
        e = ob.evaluated_get(graph)
        co = np.empty(len(e.data.vertices) * 3)
        e.data.vertices.foreach_get("co", co)
        m = np.array(e.matrix_world)
        out.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(out)

def _shoot(scene, rig, cam, lights, shots, size, folder):
    """Render shots of (clip, frame, azimuth) at one shared scale, so sizes compare across tiles."""
    boxes = []
    for clip, frame, azimuth in shots:
        _pose(scene, rig, clip, frame)
        turn = _direction(azimuth).to_track_quat("Z", "Y").to_matrix()
        flat = _points(scene) @ np.array(turn)
        boxes.append((turn, flat.min(0), flat.max(0)))
    span = max((hi - lo)[:2].max() for _, lo, hi in boxes) * 1.08
    scene.render.resolution_x = scene.render.resolution_y = size
    cam.data.ortho_scale = span
    path, tiles = os.path.join(folder, "_tile.png"), []
    for (clip, frame, azimuth), (turn, lo, hi) in zip(shots, boxes):
        _pose(scene, rig, clip, frame)
        center = (lo + hi) / 2
        cam.matrix_world = Matrix.Translation(turn @ Vector((center[0], center[1], hi[2] + 5))) @ turn.to_4x4()
        cam.data.clip_end = float(hi[2] - lo[2] + 10)
        for light, base in lights:                                      # light follows the view, so the back is not dark
            light.rotation_euler = (Matrix.Rotation(math.radians(-azimuth), 3, "Z") @ base).to_euler()
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(path, check_existing=False)
        tiles.append(np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4))
        bpy.data.images.remove(im)
    os.remove(path)
    return tiles

def _save(tiles, columns, path):
    rows = [np.concatenate(tiles[i:i + columns], 1) for i in range(0, len(tiles), columns)]
    px = np.concatenate(rows[::-1], 0)
    im = bpy.data.images.new("sheet", px.shape[1], px.shape[0])
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw, im.file_format = path, "PNG"
    im.save()
    bpy.data.images.remove(im)

def sheet(scene, rig, camera, shots, size, columns, folder, name):
    _save(_shoot(scene, rig, *camera, shots, size, folder), columns, os.path.join(folder, name))

def render_all(scene, meta, folder):
    rig, camera = scene.objects["rig"], setup(scene)
    attack, clips = bodies.attack_of(meta), bodies.of(meta).clips
    motion = [(clip, f, az) for clip in ("walk", "run") for f, az in zip((0, clips[clip] // 4, clips[clip] // 2, clips[clip] * 3 // 4), (90, 35, 90, 35))]
    motion += [(attack, f, 35) for f in bodies.ATTACK_FRAMES[attack]]
    sheet(scene, rig, camera, STILLS, 400, 4, folder, "still.png")
    sheet(scene, rig, camera, motion, 400, 4, folder, "motion.png")
    sheet(scene, rig, camera, [("idle", 0, 35)], 512, 1, folder, "thumb.png")
