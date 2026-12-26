"""Build the original SportTV island player. Run with Blender in background mode."""
import sys
from math import sin, cos, pi
from pathlib import Path
from collections import defaultdict

import bpy
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "game" / "assets"
sys.path.insert(0, str(ROOT / "tools"))
from hands import solid, sculpt, nail

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"

# Author in the game's right-handed space (Y up, +Z towards the camera).
def xyz(p):
    return Vector((p[0], -p[2], p[1]))

def color(name, code, rough=.54):
    rgb = [int(code[i:i+2],16)/255 for i in (0,2,4)]
    rgba = tuple(((x+.055)/1.055)**2.4 if x>.04045 else x/12.92 for x in rgb)+(1,)
    m = bpy.data.materials.new(name)
    m.diffuse_color, m.roughness = rgba, rough
    if not m.node_tree:
        m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = rough
    return m

skin=color("Sun tan","F9AB72",.64)
warm=color("Warm cheeks","F28B69")
lip=color("Smile","722F31")
hair=color("Espresso","33202A",.44)
lock=color("Chestnut","522D2A",.42)
glint=color("Sunlit hair","814430",.46)
ink=color("Pupil","181329",.35)
iris=color("Amber","8A4826",.30)
white=color("Ivory","FFFAE9")
navy=color("Deep sea","122448")
blue=color("Marine","164782")
aqua=color("Lagoon","00B7BC")
lime=color("Citrus","D8F94D")
coral=color("Hibiscus","FF4145")
red=color("Berry","BF233D")
sole=color("Outsole","213359")
silver=color("Pearl","D9EAF5")

# Batch by material and moving part, retaining independent pivot objects.
parts={}
data=defaultdict(lambda: ([], []))
def part(name):
    global current
    current=name
    obj=bpy.data.objects.new(name,None)
    obj.empty_display_size=.025
    bpy.context.collection.objects.link(obj)
    parts[name]=obj

def surface(rows,mat,closed=True):
    verts,faces=data[current,mat]
    start=len(verts)
    n=len(rows[0])
    for row in rows:
        verts.extend(map(xyz,row))
    for i in range(len(rows)-1):
        for j in range(n):
            a=start+i*n+j
            b=start+i*n+(j+1)%n
            faces.append((a,a+n,b+n,b))
    if closed:
        end=start+(len(rows)-1)*n
        faces.extend([tuple(range(start,start+n)),tuple(reversed(range(end,end+n)))])

def body(profile,mat,n=28,slant=0):
    rows=[]
    for y,w,d,*offset in profile:
        cx,cz=offset or (0,0)
        rows.append([(cx+w*cos(a), y+slant*w*cos(a),cz+d*sin(a)) for a in [2*pi*i/n for i in range(n)]])
    surface(rows,mat)

def oval(pos,size,mat,angle=0,n=16,m=10):
    x,y,z=pos
    w,h,d=size
    rows=[]
    for i in range(m+1):
        a=(i/m-.5)*(pi-.004)
        row=[]
        for j in range(n):
            b=2*pi*j/n
            dx,dy=w*cos(a)*cos(b),h*sin(a)
            row.append((x+dx*cos(angle)-dy*sin(angle),y+dx*sin(angle)+dy*cos(angle),z+d*cos(a)*sin(b)))
        rows.append(row)
    surface(rows,mat)

def sweep(path,mat,n=10,axis=(0,0,1)):
    rows=[]
    points=[Vector(p[:3]) for p in path]
    for i,p in enumerate(points):
        direction=(points[min(i+1,len(path)-1)]-points[max(0,i-1)]).normalized()
        u=direction.cross(Vector(axis)).normalized()
        v=u.cross(direction)
        r=path[i][3]
        s=path[i][4] if len(path[i])>4 else r
        rows.append([p+u*(r*cos(2*pi*j/n))+v*(s*sin(2*pi*j/n)) for j in range(n)])
    surface(rows,mat)

# Head origin is just above the jaw at the neck joint.
part("Head")
body([(.002,.020,.035,0,.050),(.013,.077,.089,0,.040),
      (.025,.106,.11,0,.035),(.042,.131,.129,0,.025),(.065,.154,.142,0,.017),(.085,.167,.149,0,.014),
      (.136,.185,.160,0,.006),(.205,.19,.167,0,0),
      (.275,.185,.163,0,-.004),(.330,.151,.149,0,-.008),
      (.371,.094,.107,0,-.008),(.386,.030,.045,0,-.006)],skin,40)
for s in (-1,1):
    oval((.184*s,.139,-.005),(.036,.048,.027),skin,-.22*s)
    oval((.198*s,.138,.014),(.014,.025,.008),warm,-.21*s)
    oval((.118*s,.110,.128),(.022,.009,.004),warm,.13*s)
    # Swept tapered eyebrow and a short temple lock.
    sweep([(.034*s,.211,.164,.003),(.051*s,.218,.161,.009),
           (.079*s,.227,.153,.010),(.101*s,.226,.141,.006),
           (.117*s,.217,.132,.001)],hair)
    sweep([(.17*s,.275,.040,.024),(.178*s,.226,.040,.021),
           (.179*s,.189,.045,.014),(.171*s,.143,.053,.002)],hair)
oval((0,.115,.166),(.016,.014,.014),skin)
sweep([(-.041,.081,.155,.001),(-.029,.073,.159,.004),(0,.068,.161,.005),
       (.022,.072,.160,.004),(.039,.082,.155,.002)],lip)
# A fitted two-colour sweatband, twin wave patch at the temple.
body([(.239,.186,.165),(.245,.198,.176),(.258,.201,.179),(.294,.200,.18),
      (.310,.194,.176),(.317,.188,.167)],coral,40,.047)
body([(.251,.201,.179),(.258,.202,.180)],red,40,.047)
body([(.268,.202,.181),(.276,.202,.181)],white,40,.047)
oval((.104,.277,.155),(.032,.029,.012),coral)
for x in (.092,.112):
    sweep([(x-.008,.266,.171,.005),(x+.008,.288,.167,.005)],white)
# Hair volume behind the face and overlapping sculpted locks above the band.
oval((0,.214,-.084),(.199,.173,.120),hair,n=28,m=16)
oval((-.006,.332,-.018),(.212,.115,.194),hair,n=32,m=16)
for s in (-1,1):
    sweep([(.142*s,.321,.025,.052,.096),(.185*s,.322,.004,.043,.076),
           (.207*s,.30,-.032,.027,.040),(.225*s,.272,-.061,.001,.002)],hair,14)
    sweep([(.12*s,.363,-.026,.035,.102),(.172*s,.367,-.034,.039,.081),
           (.197*s,.364,-.048,.018,.045),(.204*s,.365,-.09,.001,.002)],hair,14)
# Asymmetric quiff. Broad ellipses taper towards the lifted tips.
for x,y,z,w,depth,mat in [
    (.126,.329,.082,.045,.055,hair),(.065,.349,.107,.057,.062,lock),
    (-.004,.373,.118,.058,.064,hair),(-.079,.353,.100,.053,.062,lock),
    (-.139,.332,.070,.041,.048,hair)]:
    sweep([(x+.019,y-.034,z-.022,w*.71,depth*.73),
           (x,y,z,w,depth),(x-.019,y+.038,z+.004,w*.97,depth),
           (x-.054,y+.067,z-.002,w*.76,depth*.84),
           (x-.092,y+.087,z-.014,w*.48,depth*.60),
           (x-.122,y+.105,z-.040,w*.018,depth*.035)],mat,16)
for x,y,z in [(.062,.359,.172),(.085,.352,.166),(-.080,.355,.164),(-.012,.380,.183)]:
    sweep([(x,y,z,.001), (x-.012,y+.023,z-.001,.004),
           (x-.040,y+.043,z-.007,.003),(x-.060,y+.052,z-.016,.0005)],glint,8)
part("Eyes")
for s in (-1,1):
    oval((.074*s,0,.152),(.031,.042,.011),white,.04*s)
    oval((.071*s,.001,.160),(.025,.039,.009),ink)
    oval((.070*s,-.005,.167),(.019,.029,.006),iris)
    oval((.070*s,.003,.171),(.015,.026,.005),ink)
    oval((.070*s-.007,.017,.176),(.007,.009,.003),white,n=10,m=6)

# Jersey origin at hip. Curved racing stripes follow the chest surface.
part("Jersey")
torso=[(.010,.147,.109),(.023,.163,.119),(.052,.167,.121),
       (.13,.153,.112),(.212,.164,.122),(.296,.191,.131),
       (.349,.200,.122),(.382,.187,.112),(.401,.151,.098),(.416,.093,.081)]
body(torso,navy,36)
body([(.073,.165,.122),(.125,.159,.117),(.21,.168,.124),(.296,.195,.135),
      (.349,.204,.125),(.382,.191,.115),(.401,.155,.101),(.415,.095,.084)],aqua,36)
def jersey_band(low,high,material,offset=.003):
    rows=[]
    for mid in (low,high):
        row=[]
        for i in range(48):
            t=2*pi*i/48
            y=mid+.064*cos(t)
            for a,b in zip(torso,torso[1:]):
                if a[0]<=y<=b[0]:
                    f=(y-a[0])/(b[0]-a[0])
                    w=a[1]+(b[1]-a[1])*f+.006+offset
                    d=a[2]+(b[2]-a[2])*f+.006+offset
                    row.append((w*cos(t),y,d*sin(t)))
                    break
        rows.append(row)
    surface(rows,material,False)
jersey_band(.119,.203,blue)
jersey_band(.194,.223,navy,.005)
jersey_band(.225,.235,lime)
body([(.397,.103,.090),(.412,.108,.094),(.428,.083,.075)],navy)
body([(.416,.102,.089),(.424,.093,.084)],white)
body([(.411,.069,.066),(.484,.076,.073)],skin)
for x in (.084,.108):
    sweep([(x-.014,.322,.127,.006),(x+.006,.348,.117,.006)],white)
part("Shorts")
body([(-.112,.132,.088),(-.086,.171,.12),(-.012,.169,.128),
      (.022,.158,.118),(.044,.15,.11)],navy)
# Limb pivots use local +Y along each segment. Bone scale is metres.
for side in ("R","L"):
    part("Sleeve"+side)
    body([(-.050,.025,.024),(-.031,.052,.052),(0,.064,.063),(.086,.053,.050),
          (.156,.046,.046),(.24,.045,.043),(.263,.040,.038),(.282,.018,.019)],skin,18)
    body([(-.055,.014,.016),(-.047,.042,.04),(-.02,.066,.065),(.02,.077,.077),
          (.104,.072,.071),(.15,.063,.065)],navy,20)
    body([(.095,.074,.073),(.116,.071,.071)],blue,20)
    body([(.131,.069,.069),(.148,.066,.067)],lime,20)
    part("Forearm"+side)
    body([(-.031,.018,.018),(-.02,.037,.036),(.015,.046,.045),(.074,.049,.045),
          (.175,.037,.033),(.229,.033,.032),(.252,.033,.032),(.269,.020,.020)],skin,18)
    body([(.164,.034,.036),(.168,.044,.042),(.22,.043,.042),(.224,.038,.038)],coral)
    body([(.187,.045,.043),(.197,.045,.043)],white)
    part("Thigh"+side)
    body([(0,.066,.061),(.176,.064,.065),(.255,.05,.052),
          (.310,.051,.055),(.344,.036,.04)],skin,18)
    body([(-.026,.071,.082),(.064,.091,.11),(.184,.090,.092)],navy,22)
    body([(.146,.092,.099),(.166,.091,.098)],aqua,22)
    part("Shin"+side)
    body([(-.028,.026,.029),(.002,.052,.053),(.084,.055,.05),(.232,.034,.033),
          (.298,.033,.034)],skin,18)
    body([(.162,.048,.045),(.183,.05,.047),(.28,.041,.036),(.309,.038,.034)],white)
    body([(.18,.051,.048),(.193,.051,.047)],blue)
    part("Shoe"+side)
    body([(-.080,.054,.11,0,.038),(-.067,.068,.132,0,.043),
          (-.041,.069,.131,0,.043)],sole)
    body([(-.068,.069,.133,0,.043),(-.052,.071,.134,0,.043),
          (-.038,.069,.13,0,.045)],white)
    body([(-.041,.068,.128,0,.044),(-.011,.067,.123,0,.043),
          (.014,.059,.097,0,.019),(.037,.052,.063,0,-.013)],blue)
    oval((0,-.019,.119),(.063,.034,.060),aqua)
    for i in range(3):
        sweep([(-.033,.027-i*.006,.053+i*.018,.005),(.0,.036-i*.006,.053+i*.018,.005),
               (.033,.027-i*.006,.053+i*.018,.005)],white,8)
    oval((0,.002,-.061),(.055,.030,.026),coral)
part("Fist")
# Relaxed left fist. Local +Y runs from the wrist towards the knuckles.
# The index is on the thumb side. The little knuckle sits lower, and
# the fingertips curl into the palm behind the visible middle phalanges.
pieces = [solid([
    (0,-20,0,9,8),(0,-14,0,23,20),(0,0,0,30,27),
    (0,19,0,42,30),(0,37,-4,45,28),(0,49,-9,42,24),
    (0,58,-10,33,17),(0,63,-10,19,8),(0,65,-10,4,3)
],(1,0,0))]
knuckles = []
for x, y, radius, curl in [(31,59,12,1),(9,63,12.4,0),
                           (-13,60,11.6,-1),(-33,51,10,-5)]:
    finger = [(x*.63,26,-11,8,8),(x*.89,y-16,-18,radius+2,radius+3),
        (x,y,-20,radius,radius+1),(x,y+9,-13,radius,radius),
        (x,y+13,0,radius*.92,radius),(x*.98,y+12,17+curl,radius,radius),
        (x*.96,y+7,28+curl,radius,radius),(x*.94,y-3,32+curl,radius*.95,radius*.94),
        (x*.92,y-16,30+curl,radius*.9,radius*.94),
        (x*.88,y-23,22+curl,radius*.85,radius*.8),(x*.84,y-24,15,6,6)]
    pieces.append(solid(finger,(1,0,0)))
    knuckles.append((x,y+9,29+curl))
pieces.append(solid([
    (16,4,5,9,8),(25,11,17,16,15),(32,20,26,16,15),
    (33,29,35,14,14),(26,34,43,13,13),(13,37,47,11.7,11),
    (4,39,47,11,11),(-3,40,46,8,8),(-6,40,46,2,2)
],(0,1,0)))
free, palm = sculpt("Free hand",pieces,skin,.94,6700,knuckles+[(1,39,49)])
free.parent=parts["Fist"]
nail(palm,"Free thumb",(5,39,47),(-1,.18,0),(0,0,1),13,13,
     color("Free thumbnail","FBBBA1",.48),parts["Fist"])

for (key,material),(verts,faces) in data.items():
    mesh=bpy.data.meshes.new(key+" "+material.name)
    mesh.from_pydata(verts,[],faces)
    mesh.materials.append(material)
    for poly in mesh.polygons:
        poly.use_smooth=True
    obj=bpy.data.objects.new(mesh.name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent=parts[key]

# Put the asset in a playable three-quarter stance in Blender and neutral
# local axes in the GLB. In the browser all pivots are driven by the rig.
def place(key,pos,end=None):
    obj=parts[key]
    obj.location=xyz(pos)
    if end:
        direction=xyz(end)-xyz(pos)
        obj.rotation_mode="QUATERNION"
        obj.rotation_quaternion=Vector((0,0,1)).rotation_difference(direction.normalized())
    return obj
def rotate(obj,axis,angle):
    obj.rotation_mode="QUATERNION"
    obj.rotation_quaternion=Matrix.Rotation(angle,4,xyz(axis)).to_quaternion()
place("Jersey",(0,.636,0))
place("Shorts",(0,.636,0))
place("Head",(0,1.075,.042))
place("Eyes",(0,1.233,.042))
for s,side in [(-1,"R"),(1,"L")]:
    knee=(s*.212,.346,.095)
    ankle=(s*.262,.08,-.022)
    place("Thigh"+side,(s*.088,.614,0),knee)
    place("Shin"+side,knee,ankle)
    rotate(place("Shoe"+side,ankle),(0,1,0),s*.3)
    shoulder=(s*.175,.995,0)
    elbow=(s*.348,.835,.118)
    hand=(-.263,.968,.316) if s<0 else (.285,.967,.324)
    place("Sleeve"+side,shoulder,elbow)
    place("Forearm"+side,elbow,hand)
    if s>0: place("Fist",hand,(.252,1.021,.363))

target=ASSETS/"island-player.glb"
bpy.ops.export_scene.gltf(filepath=str(target),export_format="GLB",export_apply=True,
                         export_yup=True,export_cameras=False,export_texcoords=False)
print("Wrote",target,target.stat().st_size,"bytes")

# Use the same shakehand grip as the player for the editable studio pose.
before=set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(ASSETS/"paddle.glb"))
grip=bpy.data.objects.new("Shakehand",None)
bpy.context.collection.objects.link(grip)
for obj in set(bpy.data.objects)-before-{grip}:
    if obj.name.startswith(("Forearm","Cuff","Trim")):
        bpy.data.objects.remove(obj,do_unlink=True)
    elif not obj.parent:
        obj.parent=grip
rotate(grip,(0,0,1),.84)
grip.scale=(1.21,)*3
grip.location=xyz((-.263,.968,.316))-grip.rotation_quaternion @ xyz((-.047,-.157,0))*1.21

# Soft studio lighting for a full-body inspection independent of the court.
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.001))
floor=bpy.context.object
floor.name="Studio floor"
floor.data.materials.append(color("Oyster","CDE7F3"))
def aim(obj,target):
    obj.rotation_euler=(xyz(target)-obj.location).to_track_quat('-Z','Y').to_euler()
for pos,energy,size,rgb in [((-2,3,3),190,3,(1,.85,.72)),((2.5,2,2),120,2,(.81,.91,1)),((1,2.5,-1.8),200,2,(1,.89,.75))]:
    bpy.ops.object.light_add(type='AREA',location=xyz(pos))
    light=bpy.context.object
    light.data.energy,light.data.size,light.data.color=energy,size,rgb
    aim(light,(0,.9,0))
bpy.ops.object.camera_add(location=xyz((.87,1.45,4.6)))
scene.camera=bpy.context.object
scene.camera.data.type='ORTHO'
scene.camera.data.ortho_scale=1.85
aim(scene.camera,(0,.79,.08))
scene.world=bpy.data.worlds.new("Sky")
scene.world.color=(.45,.52,.61)
scene.render.engine='CYCLES'
scene.cycles.samples=12
scene.cycles.use_denoising=True
scene.render.resolution_x,scene.render.resolution_y=840,1000
scene.render.resolution_percentage=100
scene.render.filepath="//island-player.png"
scene.render.image_settings.file_format="PNG"
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active
        space.region_3d.view_perspective='CAMERA'
        space.overlay.show_overlays=False
        space.shading.color_type="MATERIAL"
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"tools"/"island-player.blend"),compress=True)
if "--preview" in sys.argv:
    scene.render.filepath=str(ROOT/"docs"/"island-player.png")
    bpy.ops.render.render(write_still=True)
