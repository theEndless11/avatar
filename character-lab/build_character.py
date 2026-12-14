"""Rebuild the CC0-based android bust: Blender --background --python this_file."""
from pathlib import Path
import bpy, bmesh, math, sys
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
SRC, OUT = ROOT / 'source', ROOT / 'output'
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def read_obj(path):
    verts, uvs, faces, groups = [], [], [], []
    group = ''
    for line in path.read_text().splitlines():
        t = line.split()
        if not t: continue
        if t[0] == 'v': verts.append(Vector(tuple(map(float, t[1:4]))))
        elif t[0] == 'vt': uvs.append(tuple(map(float, t[1:3])))
        elif t[0] == 'g': group = t[1]
        elif t[0] == 'f':
            faces.append([(int(p.split('/')[0])-1, int(p.split('/')[1])-1) for p in t[1:]])
            groups.append(group)
    return verts, uvs, faces, groups

base, uv, faces, groups = read_obj(SRC / 'base.obj')
for name in ['face.target', 'body.target']:
    for line in (SRC / name).read_text().splitlines():
        t = line.split()
        if len(t) == 4 and not t[0].startswith('#'):
            base[int(t[0])] += Vector(tuple(map(float,t[1:])))

def world(v): return Vector((v.x * .1, -v.z * .1, (v.y - 3.6) * .1))

def material(name, color, metal=0, rough=.4, texture=None, emit=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Roughness'].default_value = rough
    if texture:
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(texture)); tex.image.pack()
        m.node_tree.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
        if 'eyebrow' in name:
            m.node_tree.links.new(tex.outputs['Alpha'], bs.inputs['Alpha'])
            m.surface_render_method = 'DITHERED'
    if emit:
        bs.inputs['Emission Color'].default_value = (*color,1)
        bs.inputs['Emission Strength'].default_value = emit
    return m

skin = material('Skin', (.48,.29,.21), rough=.48, texture=SRC/'skin.png')
bs = skin.node_tree.nodes.get('Principled BSDF')
bs.inputs['Subsurface Weight'].default_value = .075
bs.inputs['Subsurface Radius'].default_value = (1,.35,.18)
bs.inputs['Subsurface Scale'].default_value = .008
noise = skin.node_tree.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 850
bump = skin.node_tree.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .13; bump.inputs['Distance'].default_value=.00018
skin.node_tree.links.new(noise.outputs['Fac'],bump.inputs['Height']);skin.node_tree.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
cloth = material('Graphite technical fabric',(.016,.023,.03),rough=.69)
metal = material('Titanium',(.20,.25,.28),metal=.82,rough=.27)
dark = material('Recessed seams',(.009,.014,.018),metal=.4,rough=.4)
glow = material('Signal cyan',(.015,.65,1),metal=.25,rough=.22,emit=3)
eyesmat = material('Eyes',(.8,.8,.8),rough=.16,texture=SRC/'brown_eye.png')

def mesh_obj(name, verts, uv, faces, mat):
    used = sorted({p[0] for face in faces for p in face}); remap={v:i for i,v in enumerate(used)}
    mesh=bpy.data.meshes.new(name);mesh.from_pydata([world(verts[i]) for i in used],[],[[remap[p[0]] for p in f] for f in faces]);mesh.update()
    obj=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(obj)
    tex=mesh.uv_layers.new(name='UVMap')
    for poly,face in zip(mesh.polygons,faces):
        poly.use_smooth=True
        for li,p in zip(poly.loop_indices,face):tex.data[li].uv=uv[p[1]]
    mesh.materials.append(mat)
    return obj

body=mesh_obj('Aster_Bust',base,uv,[f for f,g in zip(faces,groups) if g=='body'],skin)
bm=bmesh.new();bm.from_mesh(body.data)
bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),plane_co=(0,0,.1),plane_no=(0,0,1),clear_inner=True,dist=.00001)
bm.to_mesh(body.data);bm.free()
body.data.materials.append(cloth)
bpy.context.view_layer.objects.active=body;body.select_set(True)
sub=body.modifiers.new('Surface refinement','SUBSURF');sub.levels=1
bpy.ops.object.modifier_apply(modifier=sub.name)
bm=bmesh.new();bm.from_mesh(body.data)
bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),plane_co=(0,0,.11),plane_no=(0,0,1),clear_inner=True,dist=.00001)
bmesh.ops.holes_fill(bm,edges=[e for e in bm.edges if e.is_boundary and all(abs(v.co.z-.11)<.0001 for v in e.verts)],sides=0)
bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),plane_co=(0,0,.325),plane_no=(0,0,1),dist=.00001)
bm.to_mesh(body.data);bm.free()
for p in body.data.polygons:
    if sum(body.data.vertices[i].co.z for i in p.vertices)/len(p.vertices)<.325:p.material_index=1
body.select_set(False)

def fitted(name,objfile,clofile,mat):
    vs,uvs,fs,_=read_obj(SRC/objfile)
    lines=(SRC/clofile).read_text().splitlines(); start=next(i for i,l in enumerate(lines) if l.startswith('verts '))+1
    scales=[1.,1.,1.]
    for line in lines[:start]:
        t=line.split()
        if t and t[0] in ['x_scale','y_scale','z_scale']:
            axis='xyz'.index(t[0][0]);scales[axis]=abs(base[int(t[1])][axis]-base[int(t[2])][axis])/float(t[3])
    for i,line in enumerate(lines[start:start+len(vs)]):
        t=line.split()
        if len(t)==1: vs[i]=base[int(t[0])].copy()
        elif len(t)==9:
            vs[i]=sum((base[int(t[j])]*float(t[j+3]) for j in range(3)),Vector())+Vector(tuple(float(t[6+j])*scales[j] for j in range(3)))
    return vs,uvs,fs

ev,eu,ef=fitted('eyes','eyes-low.obj','eyes-low.mhclo',eyesmat)
eye_objects=[]
for side,sign in [('L',1),('R',-1)]:
    fs=[f for f in ef if sum(ev[i].x for i,_ in f)*sign>0]
    eye=mesh_obj('Eye_'+side,ev,eu,fs,eyesmat)
    lo=Vector(tuple(min(v.co[i] for v in eye.data.vertices) for i in range(3)))
    hi=Vector(tuple(max(v.co[i] for v in eye.data.vertices) for i in range(3)))
    center=(lo+hi)/2
    for v in eye.data.vertices:v.co-=center
    eye.location=center;eye_objects.append(eye)
    print('EYE',side,list(center),list(hi-lo),flush=True)

if (SRC/'eyebrow001.obj').exists():
    browmat=material('eyebrows',(.08,.04,.025),rough=.8,texture=SRC/'eyebrow001.png')
    vs,uvs,fs=fitted('brows','eyebrow001.obj','eyebrow001.mhclo',browmat)
    mesh_obj('Eyebrows',vs,uvs,fs,browmat)

body.shape_key_add(name='Basis')
blink=body.shape_key_add(name='Blink')
for eye in eye_objects:
    cx,cy,cz=eye.location
    rx=max(abs(v.co.x) for v in eye.data.vertices)
    rz=max(abs(v.co.z) for v in eye.data.vertices)
    ry=max(abs(v.co.y) for v in eye.data.vertices)
    for v,k in zip(body.data.vertices,blink.data):
        x,y,z=v.co;dx=(x-cx)/(rx*1.15);dz=(z-cz)/(rz*1.6)
        if abs(dx)<1 and abs(dz)<1 and y<cy-.003:
            weight=(1-abs(dx)**4)*max(0,1-abs(dz)**2)
            k.co.z=z+(cz-z)*weight
            surface=cy-ry*math.sqrt(max(.02,1-((x-cx)/rx)**2-((k.co.z-cz)/rz)**2))-.001
            k.co.y=min(y,surface)

def tube(name,points,radius,mat):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=radius;c.bevel_resolution=3
    s=c.splines.new('POLY');s.points.add(len(points)-1)
    for p,v in zip(s.points,points):p.co=(*v,1)
    o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.data.materials.append(mat)
    bpy.context.view_layer.objects.active=o;o.select_set(True);bpy.ops.object.convert(target='MESH');o.select_set(False)
    return o

def front(x,z):
    hit,loc,normal,index=body.ray_cast(Vector((x,-1,z)),Vector((0,1,0)))
    return loc+Vector((0,-.00065,0)) if hit else None

bpy.context.view_layer.update()
for side in [1,-1]:
    points=[]
    for j in range(60):
        t=j/59;x=side*(.060+.007*math.sin(t*math.pi)-.009*t);z=.490-.095*t
        p=front(x,z)
        if p is not None:points.append(p)
    if points:tube('Android_Seam_'+str(side),points,.00055,dark)

loc=front(.055,.493)
if loc is not None:
    for radius,minor,mat,name in [(.006,.001,metal,'Android_TempleHousing'),(.0044,.00065,glow,'Android_TempleLight')]:
        pts=[]
        for t in range(81):
            p=front(loc.x+radius*math.cos(t*math.tau/80),loc.z+radius*math.sin(t*math.tau/80))
            if p is not None:pts.append(p+Vector((0,-.001,0)))
        tube(name,pts,minor,mat)
else: raise RuntimeError('Temple indicator must intersect the head')

for z,rad,mat in [(.325,.0018,metal),(.321,.00065,glow)]:
    pts=[]
    for i in range(97):
        a=i*math.tau/96
        # fitted cross-section of the garment neckline
        origin=Vector((math.cos(a),math.sin(a),z));direction=Vector((-math.cos(a),-math.sin(a),0))
        hit,p,n,_=body.ray_cast(origin,direction)
        if hit:pts.append(p+n*.0007)
    if pts:tube('Android_Collar_'+str(z),pts,rad,mat)

# A subtle breathing loop is portable to glTF; blinking remains a named morph.
root=bpy.data.objects.new('Character',None);bpy.context.collection.objects.link(root)
for o in list(bpy.context.scene.objects):
    if o!=root:o.parent=root
for frame,scale in [(1,1),(61,1.004),(121,1)]:
    root.scale=(1,1,scale);root.keyframe_insert(data_path='scale',frame=frame)
root.animation_data.action.name='Breathing'
for frame,value in [(1,0),(84,0),(87,1),(91,0),(121,0)]:
    blink.value=value;blink.keyframe_insert(data_path='value',frame=frame)
body.data.shape_keys.animation_data.action.name='Blink'
scene=bpy.context.scene;scene.frame_end=121;scene.render.fps=30;scene.frame_set(1)

# Export only character objects, in metres with glTF's standard Y-up conversion.
for o in scene.objects:o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'aster-android.glb'),export_format='GLB',use_selection=True,export_animations=True,export_morph=True,export_yup=True)
for o in scene.objects:
    if o.name.startswith('Android_'):o.select_set(False)
bpy.ops.export_scene.gltf(filepath=str(OUT/'aster-human.glb'),export_format='GLB',use_selection=True,export_animations=True,export_morph=True,export_yup=True)

def aim(obj,target):obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
def light(name,pos,energy,color,size):
    bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.name=name;o.data.energy=energy;o.data.color=color;o.data.shape='DISK';o.data.size=size;aim(o,(0,0,.30))
light('Large soft key',(.45,-.65,.9),18,(1,.83,.72),.55)
light('Cool fill',(-.5,-.35,.45),6,(.48,.72,1),.45)
light('Rim',(.3,.35,.65),24,(.24,.65,1),.35)
bpy.ops.object.camera_add(location=(.5,-1.45,.55));cam=bpy.context.object;aim(cam,(0,-.015,.345));cam.data.type='ORTHO';cam.data.ortho_scale=.57;scene.camera=cam
scene.world.color=(.12,.12,.12)
scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
scene.render.resolution_x=1000;scene.render.resolution_y=1100;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.film_transparent=True
scene.view_settings.view_transform='AgX'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'aster-master.blend'))
scene.render.filepath=str(OUT/'aster-preview.png')
if '--skip-render' not in sys.argv:bpy.ops.render.render(write_still=True)
print('BUILD_COMPLETE',flush=True)
