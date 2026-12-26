"""Render both sides of the exported grip with the foreground wrist attached."""
from math import pi
from pathlib import Path

import bpy
from mathutils import Vector, Quaternion

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
wrist = Vector((-.047, 0, -.157))
for side in (1, -1):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(root/'game/assets/paddle.glb'))
    rotation = Quaternion((0,1,0), side*.15) @ Quaternion((0,0,1), .11 if side==1 else pi-.11)
    center = Vector((-side*.082, 0, .102))
    for obj in set(bpy.data.objects)-before:
        if obj.parent:
            continue
        obj.rotation_mode = 'QUATERNION'
        if obj.name.startswith(('Forearm', 'Cuff', 'Trim')):
            obj.location = center + rotation @ wrist
            obj.rotation_quaternion = Quaternion((0,1,0), side*.25) @ Quaternion((1,0,0), -.36)
        else:
            obj.location = center + rotation @ obj.location
            obj.rotation_quaternion = rotation @ obj.rotation_quaternion

for pos, power, size, tint in [
    ((-.32,-.42,.35),6,.38,(1,.88,.76)),
    ((.38,-.32,.12),3,.42,(.76,.88,1)),
    ((.08,.26,.23),6,.29,(.85,.95,1)),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy, light.data.size, light.data.color = power, size, tint
    light.rotation_euler = (-light.location).to_track_quat('-Z','Y').to_euler()

bpy.ops.object.camera_add(location=(0,-1,-.014), rotation=(pi/2,0,0))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = .425
scene.world = bpy.data.worlds.new('Sky')
if not scene.world.node_tree:
    scene.world.use_nodes = True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.016,.049,.09,1)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1280, 620
scene.render.resolution_percentage = 100
scene.render.filepath = str(root/'docs'/'hand-grip.png')
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)
