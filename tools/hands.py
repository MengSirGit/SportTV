"""Blender hand sculpt helpers. Inputs are millimetres in the game's Y-up frame."""
from math import cos, sin, pi, sqrt, exp
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def point(p):
    return Vector((p[0], -p[2], p[1])) * .001

def object_for(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj

def solid(rows, across, count=20):
    # Each ring is perpendicular to the local bone. Project a reference
    # tangent onto the ring to keep the knuckle width stable around a bend.
    # Interpolate section centres and radii together. Keep the end rings
    # of the tubing inside the palm instead of rounding with a flat cap.
    smooth = []
    for i in range(len(rows)-1):
        smooth.append(rows[i])
        a, b, c, d = [rows[max(0,min(len(rows)-1, j))] for j in (i-1,i,i+1,i+2)]
        smooth.append(tuple((9*(v+w)-u-x)/16 for u,v,w,x in zip(a,b,c,d)))
    rows = smooth + [rows[-1]]
    spine = [Vector(row[:3]) for row in rows]
    verts, faces = [], []
    for i, (_, _, _, width, depth) in enumerate(rows):
        tangent = (spine[min(i+1,len(rows)-1)]-spine[max(0,i-1)]).normalized()
        v = tangent.cross(Vector(across)).normalized()
        u = v.cross(tangent)
        for j in range(count):
            a = 2*pi*j/count
            verts.append(point(spine[i] + u*(width*cos(a)) + v*(depth*sin(a))))
            if i:
                k, l = i*count+j, i*count+(j+1)%count
                faces.append((k-count, l-count, l, k))
    faces.extend([tuple(reversed(range(count))), tuple(range(len(verts)-count, len(verts)))])
    return verts, faces

def fit_handle(vertex):
    # Press the soft pads against the flared, bevelled grip. Use the same
    # width profile as the handle veneers, allowing for the raised inlays.
    x, z, y = vertex.co * 1000
    if not -170 < y < -76:
        return
    w = 13 + 5*(((-76-y)*26/94-12)/14)**2
    dx, dz = abs(x)-w+2.9, abs(z)-12.5+2.9
    distance = sqrt(max(dx,0)**2 + max(dz,0)**2)
    if distance < 2.9:
        if dx > dz and dz <= 0:
            x = w if x>0 else -w
        elif dx <= 0:
            z = 12.5 if z>0 else -12.5
        else:
            x += (1 if x>0 else -1)*dx*(2.9/distance-1)
            z += (1 if z>0 else -1)*dz*(2.9/distance-1)
        vertex.co = Vector((x,z,y))*.001

def sculpt(name, pieces, skin, voxel, triangles, warmth, fit=None):
    # Union the overlapping volumes into one skin. Keep the undercuts
    # between curled fingers, then retopologise for the mobile renderer.
    verts, faces = [], []
    for points, quads in pieces:
        start = len(verts)
        verts.extend(points)
        faces.extend(tuple(start+i for i in face) for face in quads)
    obj = object_for(name, verts, faces)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    obj.data.remesh_voxel_size = voxel/1000
    obj.data.use_remesh_preserve_volume = False
    bpy.ops.object.voxel_remesh()
    def smooth(n, strength):
        mod = obj.modifiers.new('Blend palm and knuckles', 'SMOOTH')
        mod.iterations, mod.factor = n, strength
        bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth(7, .74)
    mod = obj.modifiers.new('Game surface', 'DECIMATE')
    mod.ratio = min(1, triangles / sum(len(f.vertices)-2 for f in obj.data.polygons))
    bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth(2, .36)
    mesh = obj.data
    if fit:
        for v in mesh.vertices:
            fit(v)
    for f in mesh.polygons:
        f.use_smooth = True
    mesh.update()
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices],
                                [f.vertices[:] for f in mesh.polygons])
    # Soft contact shadows and subtle warm knuckles, evaluated once in
    # local space instead of using a screen-space pass on the TV.
    tint = mesh.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='POINT')
    directions = []
    for i in range(36):
        h = sqrt((i+.5)/36)
        r = sqrt(1-h*h)
        directions.append(Vector((r*cos(i*2.4),r*sin(i*2.4),h)))
    warm = [point(p) for p in warmth]
    z = Vector((0,0,1))
    for v in mesh.vertices:
        rot = z.rotation_difference(v.normal)
        occluded = 0
        for d in directions:
            distance = tree.ray_cast(v.co+v.normal*.00022, rot @ d, .025)[3]
            if distance is not None:
                occluded += 1-distance/.025
        shade = 1-.87*occluded/len(directions)
        blush = exp(-min((v.co-p).length_squared for p in warm)/.00023)
        tint.data[v.index].color = (.93*shade, (.42-.094*blush)*shade**1.32,
                                    (.199-.029*blush)*shade**1.38, 1)
    mat = skin.copy()
    mat.name = name + ' skin'
    nodes = mat.node_tree.nodes
    colors = nodes.new('ShaderNodeVertexColor')
    colors.layer_name = tint.name
    mat.node_tree.links.new(colors.outputs['Color'],nodes.get('Principled BSDF').inputs['Base Color'])
    mesh.materials.clear()
    mesh.materials.append(mat)
    return obj, tree

def nail(tree, name, center, direction, side, length, width, material, parent=None):
    # Project a curved, rounded nail plate directly onto the distal phalanx.
    # Its edge meets the skin and the centre rises less than a millimetre.
    axis = Vector(direction).normalized()
    normal = Vector(side).normalized()
    across = normal.cross(axis).normalized()
    origin = Vector(center)
    verts, faces = [], []
    rings = [(-1,.24),(-.91,.68),(-.70,.92),(-.4,1),(.38,1),
             (.72,.96),(.92,.79),(1,.36)]
    count = 11
    for i,(a,w) in enumerate(rings):
        for j in range(count):
            b = 2*j/(count-1)-1
            p = origin + axis*(length*a*.5) + across*(width*w*b*.5)
            hit, n, _, _ = tree.ray_cast(point(p+normal*17), -point(normal).normalized(), .028)
            if hit is None:
                raise ValueError('Missed nail surface: '+name)
            verts.append(hit+n*(.00012+.00047*(1-b*b)*(1-a*a)))
            if i and j:
                k = len(verts)-1
                faces.append((k-count-1,k-1,k,k-count))
    obj = object_for(name+' nail',verts,faces)
    obj.data.materials.append(material)
    for f in obj.data.polygons:
        f.use_smooth=True
    rim = obj.modifiers.new('Cuticle','SOLIDIFY')
    rim.thickness = .00042
    # Preserve fingertip landmarks in the glTF for grip inspection.
    tip = bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(tip)
    tip.empty_display_size=.003
    tip.location=point(origin)
    tip.parent=parent
    obj.parent=tip
    obj.location=-tip.location
    return obj
