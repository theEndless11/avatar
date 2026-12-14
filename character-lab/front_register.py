"""Register the imported bust to the supplied frontal camera, without generated views."""
import hashlib
import json
from pathlib import Path
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
source = ROOT.parent/'hy3d-model.glb'
key = hashlib.sha256(source.read_bytes()).hexdigest()[:12]
if key != '824559fa313d':
    raise ValueError('Source landmarks belong to bust 824559fa313d')
out = ROOT/'output/candidate-review'/key/'front-fit'
out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(source))
obj, = [o for o in scene.objects if o.type=='MESH']
bounds = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
center = sum(bounds,Vector())/8
scale = max(obj.dimensions)*1.2/800
def screen(co):
    p = (obj.matrix_world @ co-center)/scale
    return 400+p.x,400-p.z-.03*p.y,-p.y

# Split the imported head from the fused neck, retaining the original scanned scalp.
bm = bmesh.new()
bm.from_mesh(obj.data)
def below(v):
    x,y,z = screen(v.co)
    u = min(1,max(0,(z-59)/70))
    return y > 378+95*u*u*(3-2*u)
bmesh.ops.delete(bm,geom=[v for v in bm.verts if below(v)],context='VERTS')
patches = bmesh.ops.holes_fill(bm,edges=[e for e in bm.edges if e.is_boundary],sides=0)['faces']
bmesh.ops.triangulate(bm,faces=patches)
bm.to_mesh(obj.data)
bm.free()
obj.name = 'Registered head'
bpy.context.view_layer.objects.active = obj
mod = obj.modifiers.new('Surface','SUBSURF')
mod.levels = 2
bpy.ops.object.modifier_apply(modifier=mod.name)
obj.data.remesh_voxel_size = 2.8*scale
bpy.ops.object.voxel_remesh()
mesh = obj.data
coords = np.array([screen(v.co) for v in mesh.vertices])
x,y,z = coords.T
# The source eye, nose and lip locations are read in the 800px inspection camera.
lm = np.array(json.loads((ROOT/'output/female-lab/fit-detections.json').read_text())['reference'])[:,:2]*1440
eyes = lm[[468,473]]
eye_y = eyes[:,1].mean()
target_y = np.interp(y,[y.min(),263,343,385,408,y.max()],
                     [eye_y+(y.min()-263)*np.diff(eyes[:,0])[0]/134,
                      eye_y,lm[1,1],lm[[13,14],1].mean(),lm[17,1],lm[152,1]])
# Visible outside edges of the hair and ears traced on fit-reference.png.
def ramp(t):
    t = np.clip(t,0,1)
    return t*t*(3-2*t)
# The ears end lower than the nose in the reference, but higher in the scan.
ear = ramp((abs(x-375)-98)/43)*ramp((105-z)/55)*ramp((y-241)/75)
target_y += ear*np.interp(y,[230,335,390],[0,40,0])
# Outside the picture retain the imported shape at the eye scale.
outline = np.array([[0,470,910],[35,430,956],[80,395,992],[135,373,1018],
                    [198,365,1036],[265,362,1046],[326,368,1044],[370,372,1032],
                    [380,349,1051],[396,349,1059],[446,357,1053],
                    [500,373,1044],[542,387,1019],[578,399,989],[590,418,957],[608,423,951]])
jaw_l = lm[[132,58,172,136,150,149,176,148,152]]
jaw_r = lm[[361,288,397,365,379,378,400,377,152]]
def edge(v,side):
    curve = jaw_l if side==1 else jaw_r
    return np.interp(v,np.r_[outline[:,0],curve[1:,1]],np.r_[outline[:,side],curve[1:,0]])

def sections(points,levels):
    # Intersect actual triangle edges with horizontal planes. Nearest-vertex
    # sampling otherwise produces a serrated boundary at shallow angles.
    e = np.empty(len(mesh.edges)*2,dtype=np.int32)
    mesh.edges.foreach_get('vertices',e)
    p,q = points[e.reshape(-1,2)].transpose(1,0,2)
    lo,hi = np.minimum(p[:,1],q[:,1]),np.maximum(p[:,1],q[:,1])
    result = []
    for h in levels:
        ids = np.flatnonzero((lo<=h)&(h<hi))
        a,b = p[ids],q[ids]
        col = a[:,0]+(b[:,0]-a[:,0])*(h-a[:,1])/(b[:,1]-a[:,1])
        if len(col):
            result.append((h,col.min(),col.max()))
    return np.array(result)

levels = np.arange(0,842,2)
old = sections(np.column_stack((x,target_y)),levels)
left,right = [np.interp(target_y,old[:,0],old[:,i]) for i in (1,2)]
l,r = edge(target_y,1),edge(target_y,2)
# Piecewise monotone warp. Lock the actual eye and mouth anchors, fading to
# normalized breadth toward the upper and lower silhouette.
fraction = (x-left)/np.maximum(1,right-left)
target_x = l+fraction*(r-l)
for sy,src,dst,spread in [(263,[290,424],eyes[:,0],53),
                         (343,[344],[lm[1,0]],29),
                         (385,[293,406],lm[[61,291],0],30)]:
    a = np.interp(sy,y[np.argsort(y)],target_y[np.argsort(y)])
    row = old[np.argmin(abs(old[:,0]-a))]
    anchors = (np.asarray(src)-row[1])/(row[2]-row[1])
    dest = (np.asarray(dst)-edge(a,1))/(edge(a,2)-edge(a,1))
    corrected = np.interp(fraction,np.r_[0,anchors,1],np.r_[0,dest,1])
    amount = np.clip(1-abs(y-sy)/spread,0,1)
    target_x += (corrected-fraction)*(r-l)*amount**2*(3-2*amount)
# The portrait crops the top. Keep off-frame vertices above the crop.
blend = np.clip((target_y+55)/55,0,1)
target_x = blend*target_x+(1-blend)*(690+(x-376)*np.diff(eyes[:,0])[0]/134)
# Confine silhouette corrections to the outside. A change in ear width must
# never pull the bridge of the nose sideways at that scanline.
centerline = np.interp(y,[70,200,263,343,385,470],[374,363,357,344,349,354])
refcenter = np.interp(y,[70,200,263,343,385,470],[690,682,eyes[:,0].mean(),lm[1,0],lm[[61,291],0].mean(),lm[152,0]])
core = refcenter+(x-centerline)*np.interp(y,[70,263,385,470],[2,abs(eyes[1,0]-eyes[0,0])/134,abs(lm[291,0]-lm[61,0])/113,2])
mask = ramp((abs(fraction-.5)-.27)/.22)
target_x = core*(1-mask)+target_x*mask
final = np.column_stack((target_x,target_y,z))
edges = np.empty(2*len(mesh.edges),dtype=np.int32)
mesh.edges.foreach_get('vertices',edges)
src,dst = edges,edges.reshape(-1,2)[:,::-1].flatten()
degree = np.maximum(np.bincount(src,minlength=len(x)),1)
relax = .68*np.maximum.reduce([mask,ramp((310-target_y)/175),ramp((target_y-700)/110)])
for step in range(48):
    for axis in final.T:
        avg = np.bincount(src,weights=axis[dst],minlength=len(x))/degree
        axis += (avg-axis)*(.65 if step<3 else relax)
# Fit the residual only in the outer band and diffuse the displacement along
# the edge, avoiding sharp steps where the ear ends and the cheek begins.
final[:,1] += (lm[152,1]-final[:,1].max())*ramp((final[:,1]-750)/85)
for iteration in range(3):
    current = sections(final,levels)
    h = current[:,0]
    vx,vy = final[:,:2].T
    for side in (1,2):
        residual = edge(h,side)-current[:,side]
        residual = np.convolve(np.pad(residual,(4,4),mode='edge'),np.array([1,2,3,4,5,4,3,2,1])/25,'valid')
        boundary = np.interp(vy,h,current[:,side])
        influence = ramp(1-abs(vx-boundary)/69)*ramp((vy+19)/29)*ramp((842-vy)/21)
        vx += np.interp(vy,h,residual)*influence*.85
check = sections(final,levels)
report = []
for h,a,b in check:
    report.append(dict(y=int(h),left=float(a),right=float(b),
                       goal_left=float(edge(h,1)),goal_right=float(edge(h,2))))
(out/'outline.json').write_text(json.dumps(report,indent=1))
image = bpy.data.images.load(str(ROOT/'preview/fit-reference.png'))
assert tuple(image.size)==(1440,1440)
mat = bpy.data.materials.new('Front camera | original light')
mat.use_nodes = True
nodes = mat.node_tree.nodes
nodes.clear()
tex = nodes.new('ShaderNodeTexImage')
tex.image = image
tex.extension = 'EXTEND'
emit = nodes.new('ShaderNodeEmission')
output = nodes.new('ShaderNodeOutputMaterial')
mat.node_tree.links.new(tex.outputs[0],emit.inputs[0])
mat.node_tree.links.new(emit.outputs[0],output.inputs[0])
clay = bpy.data.materials.new('Unobserved surface')
clay.diffuse_color = (.14,.105,.083,1)
def place(part,points):
    data = part.data
    data.materials.clear()
    data.materials.append(mat)
    data.materials.append(clay)
    part.parent = None
    part.matrix_world.identity()
    uv = data.uv_layers.active or data.uv_layers.new()
    for vert,(u,v,d) in zip(data.vertices,points):
        vert.co = ((u-720)/720,-d/360,(720-v)/720)
    for loop in data.loops:
        u,v,_ = points[loop.vertex_index]
        uv.data[loop.index].uv = u/1440,1-v/1440
    data.update()
    if part.name.startswith('Ponytail'):
        data.flip_normals()
    for f in data.polygons:
        f.use_smooth = True
        f.material_index = int(f.center.y>.195 or f.center.z>1.006)

place(obj,final)
# Keep only the body from the previous assembly. The hair, face and temple
# detail come exclusively from the scan and front portrait in this study.
before = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=str(out.parent/'contour/clean-bust.glb'))
pieces = []
for part in set(scene.objects)-before:
    if part.type=='MESH' and part.name.startswith(('Boat neck','Neck','Shoulder','Ponytail')):
        pieces.append(part)
    else:
        bpy.data.objects.remove(part,do_unlink=True)
body = [np.array([screen(v.co) for v in part.data.vertices]) for part in pieces]
# Body outline traced independently so it cannot change jaw width.
body_shape = np.array([[510,496,881],[700,498,902],[757,506,978],[825,509,1068],
                       [898,505,1086],[953,479,1250],[973,424,1390],[997,394,1460],
                       [1090,245,1510],[1185,104,1520],[1270,137,1530],[1440,145,1540]])
for part,points in zip(pieces,body):
    u,v,d = points.T
    v[:] = np.interp(v,[318,383,445,495,540,595,732,770],[510,678,775,899,1002,1180,1460,1530])
    u[:] = 700+(u-387)*(2.38+.49*ramp((v-875)/122))
    if part.name.startswith('Ponytail'):
        u[:] = np.interp(v,[510,690,765,885,1010,1160,1300,1440],[830,863,942,982,879,827,840,855])+(u-np.interp(v,[510,690,765,885,1010,1160,1300,1440],[680,751,820,960,876,800,820,790]))*.78
    if part.name.startswith('Boat neck'):
        v -= 42*ramp((u-909)/191)*ramp((1100-v)/127)
    lo = np.interp(v,body_shape[:,0],body_shape[:,1])
    hi = np.interp(v,body_shape[:,0],body_shape[:,2])
    u[:] = np.clip(u,lo,hi)+.025*(u-np.clip(u,lo,hi))
    if part.name.startswith('Ponytail'):
        d[:] = np.maximum(d,0)+5
    place(part,points)
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.05,.05,.05)
bpy.ops.object.camera_add(location=(0,-4,0))
cam = scene.camera = bpy.context.object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2
cam.rotation_euler = (-cam.location).to_track_quat('-Z','Y').to_euler()
cam.name = 'Portrait camera'
scene.render.resolution_x = scene.render.resolution_y = 1440
bpy.ops.export_scene.gltf(filepath=str(out/'registered.glb'),export_format='GLB',export_cameras=True)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 3
scene.cycles.use_denoising = False
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
def render(name):
    cam.rotation_euler = (-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str(out/(name+'.png'))
    bpy.ops.render.render(write_still=True)
render('front')
for part in [obj,*pieces]:
    part.data.materials[0] = clay
bpy.ops.object.light_add(type='AREA',location=(1,-3,3))
light = bpy.context.object
light.data.energy = 420
light.data.size = 4
light.rotation_euler = (-light.location).to_track_quat('-Z','Y').to_euler()
scene.cycles.samples = 6
scene.cycles.use_denoising = True
render('clay')
cam.location = (-2.35,-3.24,0)
render('clay-angle')
