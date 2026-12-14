"""Fit a side-safe bust from the pre-projection geometry and portrait camera."""
from pathlib import Path
import bpy
import numpy as np
from math import radians, sin, cos
from mathutils import Vector

root = Path(__file__).resolve().parent
base = root/'output/candidate-review/824559fa313d'
out = base/'front-fit'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(base/'hair-fit/clean-bust.glb'))
scene = bpy.context.scene
head = bpy.data.objects['Imported face']
# Keep the separate temple ring from the calibrated scan.
photo = bpy.data.images.load(str(root/'preview/fit-reference.png'),check_existing=True)
side = bpy.data.images.load(str(root/'preview/bust-hair-source.png'),check_existing=True)

def ramp(t):
    t = np.clip(t,0,1)
    return t*t*(3-2*t)

def sample(image,x,y):
    w,h = image.size
    raw = np.empty(w*h*4,dtype=np.float32)
    image.pixels.foreach_get(raw)
    c = raw.reshape(h,w,4)[h-1-np.clip(y.astype(int),0,h-1),np.clip(x.astype(int),0,w-1),:3]
    return np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4)

def points(obj):
    return np.array([obj.matrix_world @ v.co for v in obj.data.vertices])

def coords(p):
    return 397.378+340.8*p[:,0],393.305-340.8*(p[:,2]+.03*p[:,1]),6.05-340.8*p[:,1]

def write(obj,xyz):
    inv = obj.matrix_world.inverted()
    obj.data.vertices.foreach_set('co',np.asarray([inv @ Vector(v) for v in xyz],dtype=np.float32).flatten())
    obj.data.update()

# Use the pre-registration surface. Join the split material seam before
# smoothing, keeping the scan's depth and the continuous jaw underside.
import bmesh
bm = bmesh.new()
bm.from_mesh(head.data)
bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
bm.to_mesh(head.data)
bm.free()
mesh = head.data
p = points(head)
x,y,d = coords(p)
edges = np.empty(len(mesh.edges)*2,dtype=np.int32)
mesh.edges.foreach_get('vertices',edges)
dst = edges.reshape(-1,2)[:,::-1].flatten()
degree = np.maximum(1,np.bincount(edges,minlength=len(p)))
# Undo previous cheek offsets, tapering the correction to zero at the lips.
soft = ramp((abs(x-355)-49)/48)*np.exp(-((y-349)/64)**2)*ramp((d-12)/78)
p[:,0] -= np.sign(x-355)*soft*np.where(x>355,9,6)/340.8
p[:,1] += soft*6/340.8
weight = ramp((y-325)/72)*ramp((175-d)/60)
for i in range(18):
    for axis in p.T:
        axis += .6*weight*(np.bincount(edges,weights=axis[dst],minlength=len(axis))/degree-axis)
write(head,p)
x,y,d = coords(p)
# Calibrate the front to eye centers, nasal tip, mouth and chin.
u = np.interp(y,[80,263,343,385,470],[695,672,660,668,667])+(x-np.interp(y,[80,263,343,385,470],[372,357,344,349,354]))*1.99
v = np.interp(y,[60,113,263,343,385,408,470],[-60,54,375,540,654,712,836])
# Only expose the source on the front surface. Use a broad transition before
# grazing angles, nose/ear occlusion, or the lower edge of the photograph.
normal = np.array([head.matrix_world.to_3x3() @ vert.normal for vert in mesh.vertices])
front = ramp((d-58)/79)*ramp((y-94)/53)*ramp((471-y)/29)
front *= ramp((u-405)/77)*ramp((963-u)/83)
front *= ramp((-normal[:,1]+.05)/.58)
# Keep the eye/lip region detailed even over concave surfaces.
front = np.maximum(front,ramp((d-110)/26)*ramp((y-160)/34)*ramp((439-y)/37)*ramp((122-abs(x-352))/30))
# The optical mark is a single feature, never wrapped around the temple.
front *= 1-ramp((458-u)/22)*ramp((63-abs(v-285))/18)
front *= ramp((np.interp(v,[555,660,736,801,842],[961,912,845,774,700])-u)/55)
front *= ramp((u-np.interp(v,[555,660,736,801,842],[415,445,500,571,625]))/50)
skin = np.array([.57,.258,.181])[None,:]*(.56+.47*ramp((x-223)/280))[:,None]
skin *= (.70+.3*ramp((d+46)/130))[:,None]
skin *= (1-.33*ramp((y-388)/72)*ramp((150-d)/65))[:,None]
# Ear detail on a lateral UV island, mirrored on the unseen side.
right = x>370
earD = d-np.where(right,19,-15)
earY = (y-283)
ear = ramp((abs(x-375)-124)/23)*ramp((57-abs(earD))/25)*ramp((61-abs(earY))/17)
earColor = sample(side,386+earD*.76,477+earY*1.04)
skin += (earColor*np.array([1.18,1.27,1.38])-skin)*ear[:,None]*.82
neckColor = np.array([.42,.179,.112])[None,:]*(.65+.48*ramp((x-232)/278))[:,None]*.55
skin += (neckColor-skin)*(ramp((y-307)/62)*ramp((70-d)/64))[:,None]
colors = skin+(sample(photo,u,v)-skin)*front[:,None]

def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    ns = m.node_tree.nodes
    ns.clear()
    output = ns.new('ShaderNodeOutputMaterial')
    return m,ns,output

m,ns,output = material('Frontal portrait')
tex = ns.new('ShaderNodeTexImage')
tex.image = photo
em = ns.new('ShaderNodeBsdfPrincipled')
em.inputs['Roughness'].default_value = .88
em.inputs['Specular IOR Level'].default_value = .05
m.node_tree.links.new(tex.outputs[0],em.inputs[0])
m.node_tree.links.new(em.outputs[0],output.inputs[0])
sideMat,ns,output = material('Temple cheeks and ears')
lit = ns.new('ShaderNodeBsdfPrincipled')
lit.inputs['Roughness'].default_value = .88
lit.inputs['Specular IOR Level'].default_value = .05
vc = ns.new('ShaderNodeVertexColor')
vc.layer_name = 'Complexion'
sideMat.node_tree.links.new(vc.outputs[0],lit.inputs[0])
sideMat.node_tree.links.new(lit.outputs[0],output.inputs[0])
mesh.materials.clear()
mesh.materials.append(m)
mesh.materials.append(sideMat)
for attr in list(mesh.color_attributes):
    mesh.color_attributes.remove(attr)
attr = mesh.color_attributes.new(name='Complexion',type='FLOAT_COLOR',domain='POINT')
uv = mesh.uv_layers.active or mesh.uv_layers.new()
for face in mesh.polygons:
    face.material_index = int(any(front[j]<.999 for j in face.vertices))
    face.use_smooth = True
for loop in mesh.loops:
    j = loop.vertex_index
    uv.data[loop.index].uv = u[j]/1440,1-v[j]/1440
for item,col in zip(attr.data,colors):
    item.color = (*col,1)
# Keep the portrait primitive from multiplying its pixels by vertex colors.
corner = mesh.color_attributes.new(name='Portrait boundary',type='FLOAT_COLOR',domain='CORNER')
for face in mesh.polygons:
    for i in face.loop_indices:
        corner.data[i].color = (*colors[mesh.loops[i].vertex_index],1) if face.material_index else (1,1,1,1)
vc.layer_name = corner.name
mesh.color_attributes.remove(mesh.color_attributes['Complexion'])
mesh.update()
# Restore the original continuous clothing, collar and wrapped ponytail, with
# separate UVs. They receive no projected pixels from the frontal image.
bpy.ops.export_scene.gltf(filepath=str(out/'profile.glb'),export_format='GLB')
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.62,.62,.62)
bpy.ops.object.camera_add(location=(0,-5,0))
cam = scene.camera = bpy.context.object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.4
bpy.ops.object.light_add(type='AREA')
lamp = bpy.context.object
lamp.data.energy = 75
lamp.data.size = 5
scene.render.engine = 'CYCLES'
scene.cycles.samples = 3
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 620
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
for angle in [298,82,0,180]:
    t = radians(angle)
    cam.location = Vector((5*sin(t),-5*cos(t),0))
    lamp.location = Vector((2*sin(t)+2*cos(t),-2*cos(t)+2*sin(t),3))
    for part in [cam,lamp]:
        part.rotation_euler = (-part.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str(out/f'profile{angle}.png')
    bpy.ops.render.render(write_still=True)
