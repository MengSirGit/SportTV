"""blender -b --factory-startup --python-exit-code 1 -P tools/build_paddle.py"""
from math import cos, sin, pi
from pathlib import Path

import bpy
from mathutils import Vector

target = Path(__file__).resolve().parents[1] / "game/assets/paddle.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)


def finish(name, rgb, roughness=0.55):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.roughness = roughness
    if not mat.node_tree:
        mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = roughness
    return mat


maple = finish("Maple", (0.81, 0.42, 0.144))
birch = finish("Birch", (0.97, 0.68, 0.345))
walnut = finish("Walnut", (0.235, 0.067, 0.019))
red = finish("Vermilion", (0.96, 0.009, 0.026), 0.55)
black = finish("Graphite", (0.017, 0.021, 0.038))
foam = finish("Sponge", (0.96, 0.245, 0.058))


def layer(name, section, depth, thick, material, bevel=0.0):
    # Profiles in millimetres on the XZ plane, face towards -Y (glTF +Z).
    n = len(section)
    verts = [(x/1000, -y/1000, z/1000)
             for y in (depth, depth + thick) for x, z in section]
    faces = [list(reversed(range(n))), list(range(n, 2*n))]
    for i in range(n):
        j = (i+1) % n
        faces.append((i,j,n+j,n+i))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if bevel:
        edge = obj.modifiers.new("Soft edge", "BEVEL")
        edge.width = bevel/1000
        edge.segments = 4
        edge.harden_normals = True
        obj.modifiers.new("Normals", "WEIGHTED_NORMAL")


# Counter-clockwise silhouette from the right shoulder around the crown.
head = [(76*cos(a), 81*sin(a)) for a in
        [-1.27 + (pi + 2.54)*i/128 for i in range(129)]]
blade = head + [(-14,-89),(-16,-168), (16,-168),(14,-89)]
layer("Core", blade, -1.6, 3.2, birch)
for sign in (-1,1):
    def veneer(name, shape, start, end, mat, radius=0):
        layer(name, shape, start if sign == 1 else -end, end-start, mat, radius)
    veneer("Ply", blade, 1.6, 2.1, walnut)
    veneer("Veneer", blade, 2.1, 3.4, maple, 0.18)
    veneer("Sponge", head, 3.4, 4.9, foam, 0.15)
    veneer("Rubber", head, 4.9, 6.9, red if sign == 1 else black, 0.65)
    # A concave shakehand grip with contrasting inlays on both faces.
    edge = [(13 + 5*((i-12)/14)**2, -76-94*i/26) for i in range(27)]
    grip = [(-x,y) for x,y in edge] + [(x,y) for x,y in reversed(edge)]
    veneer("Handle", grip, 3.4, 12.3, birch, 2.9)
    for x in (-7,7):
        veneer("Inlay", [(x-2,-81),(x-2,-165),(x+2,-165),(x+2,-81)],
               12.28,12.55,walnut,0.1)
    veneer("Maple stripe", [(-4,-80),(-4,-166),(4,-166),(4,-80)],
           12.28,12.55,maple,0.1)

# Grip in blade space (mm). +Y points at the crown, +Z out of the red
# rubber. Build the right hand here and mirror the entire rig for lefties.
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from hands import solid, sculpt, nail, object_for, fit_handle

skin = finish("Skin", (0.93, 0.42, 0.199), 0.67)
plate = finish("Nail", (0.98, 0.532, 0.378), 0.49)
band = finish("Wristband", (0.008, 0.41, 0.49), 0.75)
stripe = finish("Stripe", (0.93, 0.95, 0.88))

# Palm heel, arched metacarpals and the web between index and thumb.
palm = solid([
    (-47,-175,0,5,5),(-47,-172,0,15,13),(-47,-165,0,23,20),(-47,-156,0,26,23),
    (-44,-144,0,28,26),(-41,-129,1,28,28),(-39,-113,2,26,29),
    (-36,-98,3,23,27),(-34,-89,3,18,21),(-33,-84,4,10,15),
    (-32,-81,5,3,6)
],(1,0,0))
# The index extends along the edge of the red rubber with a slight flex
# at both joints. Flatten the pad where it meets the blade.
index = solid([
    (-51,-112,11,6,6),(-44,-102,15,12,12),(-37,-94,18,13,14),(-29,-86,20,12,12),
    (-20,-79,19,10.6,10),(-10,-73,18,9.5,9.5),
    (-4,-70,17.3,10,10),(1,-68,16.7,9.5,9.1),
    (13,-64,16.1,8.5,8.6),(20,-62,15.6,8.9,8.8),
    (25,-61,15.1,8,8.1),(34,-59.5,14.8,8,8),
    (38,-59,15,7,7.5),(41,-58.6,15,4.4,5),(42,-58.5,15,1,1)
],(0,1,0))
# The thumb crosses the neck on the black side, not the three gripping
# fingers. A broad thenar pad blends the opposed thumb into the wrist.
thumb = solid([
    (-50,-144,-4,5,6),(-47,-135,-10,11,11),(-42,-126,-15,14,16),
    (-35,-115,-18,16,19),(-28,-103,-21,14.6,17),(-20,-91,-24,12.6,12),
    (-13,-84,-24.5,11,11),(-8,-79,-24,11.5,11.7),
    (-2,-74,-22,10.6,10),(5,-68,-17.8,11,11.4),
    (10,-65,-16.4,9,9.6),(13,-63,-16.6,6,6),(14.5,-62,-17,2,2)
],(0,0,1))

# Root, proximal joint, middle joint and fingertip each follow the handle
# individually. The little finger ends sooner and wraps lower on the flare.
middle = solid([
    (-49,-115,14,7,8),(-39,-108,20,12,12),(-29,-102,22,13,12),(-19,-97,23,11.6,11.8),
    (-9,-95,23,10,10.5),(5,-93,22.6,10.2,10.1),
    (13,-92,21.2,10.7,10.2),(20,-92,17,10,9.6),
    (24,-93,9,9.5,9.5),(24.5,-94,-3,9.5,9.4),
    (23,-95,-11,9.7,9.5),(20,-95,-17,9.2,9.1),
    (14,-96,-21,9,8.5),(5,-98,-21.4,8.8,8.9),
    (-3,-100,-21.1,8,8.9),(-7,-101,-21,6.3,6.7),(-10,-102,-21,1.6,2)
],(0,1,0))
ring = solid([
    (-51,-134,14,6,6),(-42,-128,19,11,11),(-30,-122,22,11.5,12),(-20,-119,22,11,11),
    (-8,-116,22,9.8,9.8),(5,-114,22,9.5,10),
    (14,-113,20.4,10.4,10.1),(20,-113,16,9.5,9.4),
    (23,-114,9,9,9.4),(23.6,-115,-3,9,9),
    (22,-116,-12,9,8.8),(18,-116,-18,9,8.8),
    (11,-117,-21,8.7,8.6),(3,-119,-21.3,8.6,8.8),
    (-3,-120,-21,7,8.5),(-6,-121,-21,5.8,6),(-8,-122,-21,1.5,1.5)
],(0,1,0))
little = solid([
    (-52,-148,9,6,5),(-45,-145,15,9,10),(-34,-142,19,10,11),(-23,-139,20,10,10),
    (-11,-136,21,8.8,9),(2,-134,21,8.1,8.4),
    (12,-133,20,8.9,8.8),(18,-133,17,8.4,8),
    (22,-134,10,8,8),(23,-135,1,8,8),(22,-135,-9,7.6,7.8),
    (20,-136,-15,7.8,7.9),(15,-136,-19,7,7.5),
    (8,-137,-20,7.5,7.8),(4,-138,-20,7,7.5),(1,-139,-20,5.7,6),(-1,-139,-20,1,1)
],(0,1,0))

hand, surface = sculpt("Palm",[palm,index,thumb,middle,ring,little],skin,.68,14800,
    [(-26,-85,27),(-20,-99,32),(-19,-120,31),(-22,-139,28),(14,-93,28),
     (14,-113,27),(13,-133,27),(36,-59,18),(6,-67,-22),(-18,-88,-36)], fit_handle)
nail(surface,"Index",(33,-59.7,15),(1,.16,0),(0,0,1),12,10.7,plate)
nail(surface,"Thumb",(5,-68,-19),(.81,.59,0),(0,0,-1),13.5,13.3,plate)
nail(surface,"Middle",(-1,-99,-21),(-1,-.23,0),(0,0,-1),11.4,10.5,plate)
nail(surface,"Ring",(0,-119.7,-21),(-1,-.24,0),(0,0,-1),10.4,9.8,plate)
nail(surface,"Little",(6,-137.5,-20),(-1,-.16,0),(0,0,-1),8.3,8.4,plate)

# Kept separate for the live wrist motion.
def sleeve(name, rows, material):
    obj = object_for(name, *solid([(0,-y,0,w,d) for y,w,d in rows], (1,0,0), 32))
    obj.data.materials.append(material)
    for f in obj.data.polygons:
        f.use_smooth=True
    sub = obj.modifiers.new("Smooth contours", "SUBSURF")
    sub.levels = sub.render_levels = 1

sleeve("Forearm", [(-22,9,8),(-16,22,18),(-5,27,22),(6,28,23),
                  (24,31,26),(80,36,31),(165,41,36),(260,46,41)],skin)
sleeve("Cuff",[(10,27,22),(10,34,29),(14,36,31),(46,37,32),
               (50,36,31),(50,30,25)],band)
for start in (16,39):
    sleeve("Trim",[(y,36.4+(y-14)/32,31.4+(y-14)/32)
                   for y in (start,start+1,start+4,start+5)],stripe)

bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB",
                          export_apply=True, export_yup=True, export_cameras=False)
print("Wrote", target, target.stat().st_size, "bytes")
