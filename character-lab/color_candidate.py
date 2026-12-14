"""Front study for the 824559fa313d bust. Run in Blender background mode."""
import hashlib
import sys
from pathlib import Path
import bpy
from mathutils import Vector
from bisect import bisect_right

root = Path(__file__).resolve().parent
source = root.parent / 'hy3d-model.glb'
key = hashlib.sha256(source.read_bytes()).hexdigest()[:12]
if key != '824559fa313d':
    raise ValueError('The UV landmarks belong to the December bust only')
output = root / 'output/candidate-review' / key
output.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene = bpy.context.scene
obj, = [item for item in scene.objects if item.type == 'MESH']
mesh = obj.data
corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
center = sum(corners, Vector()) / 8
size = max(obj.dimensions)
portrait = bpy.data.images.load(str(root / 'preview/fit-reference.png'))
material = bpy.data.materials.new('Warm portrait')
material.use_nodes = True
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .82
shader.inputs['Specular IOR Level'].default_value = .08
texture = nodes.new('ShaderNodeTexImage')
texture.image = portrait
multiply = nodes.new('ShaderNodeMixRGB')
multiply.blend_type = 'MULTIPLY'
multiply.inputs[0].default_value = 1
attribute = nodes.new('ShaderNodeVertexColor')
attribute.layer_name = 'Tint'
material.node_tree.links.new(attribute.outputs[0],multiply.inputs[2])
material.node_tree.links.new(texture.outputs[0], multiply.inputs[1])
material.node_tree.links.new(multiply.outputs[0],shader.inputs['Base Color'])
mesh.materials.append(material)
uv = mesh.uv_layers.new(name='Portrait')

def interp(x, xs, ys):
    i = max(0,min(len(xs)-2,bisect_right(xs,x)-1))
    t = max(0,min(1,(x-xs[i])/(xs[i+1]-xs[i])))
    return ys[i]*(1-t)+ys[i+1]*t

# Screen-space landmark rows in the original 800 px orthographic review.
rows = [70,116,180,231,263,305,343,365,385,408,432,467]
left = [266,236,224,224,228,234,242,251,260,272,288,328]
right = [488,510,523,520,510,496,486,475,464,450,420,384]
mid = [370,364,360,357,354,348,345,348,349,350,352,355]

def project(x,y,depth):
    if y < 401 or (y < 471 and depth > .07 and x < 455):
        if depth < -.03 or y < 97:
            return 497+(x-370)*.32, 19+(y%24)*.5
        l,r,c = [interp(y,rows,values) for values in (left,right,mid)]
        if x > r and 233 < y < 337:
            return 1000+min(38,(x-r)*.78), interp(y,[233,335],[385,536])
        u = interp(x,[l,c-64,c,c+70,r],[393,531,665,809,985])
        v = interp(y,rows,[5,48,185,302,376,470,540,601,650,707,766,829])
        if 363 < y < 414 and abs(x-349)<65:
            # Keep the smile narrow on this closed mouth.
            v = interp(y,[363,382,389,414],[595,634,671,723])
        u = min(u,interp(v,[0,46,110,550,670,742,790,829],[830,905,980,935,886,831,775,710]))
        u = max(u,interp(v,[0,55,170,513,640,720,793,829],[531,462,400,407,461,502,576,630]))
        return u,v
    tail_y = [397,440,490,546,610,677,738]
    a = interp(y,tail_y,[465,460,423,392,380,370,384])
    b = interp(y,tail_y,[499,548,562,516,492,500,474])
    if a<x<b and (depth>.03 or y<490):
        v = interp(y,tail_y,[767,822,899,996,1130,1288,1420])
        u = interp(v,[767,900,1000,1130,1288,1420],[931,973,881,819,832,851])
        return u+(x-a)/(b-a)*100-50,v
    if y < interp(x,[245,289,341,440,500],[505,534,553,539,488]) or x<92+(y-635)*.56 or x>702-(y-541)*.38:
        return 695+(x-365)*.18,906+(y-485)*.26
    return 310+x*.38,1130+y*.26

coords = []
colors = mesh.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
mesh.color_attributes.active_color = colors
for vertex in mesh.vertices:
    p = obj.matrix_world @ vertex.co - center
    u,v = project(400+800*p.x/(size*1.2),400-800*(p.z+.03*p.y)/(size*1.2),-p.y)
    coords.append((u/1440,1-v/1440))
    gain = interp(u,[400,550,680,800,970],[1.28,1.14,.94,.82,.67]) if v<838 else 1
    colors.data[vertex.index].color = (min(1,gain),min(1,gain*.81),min(1,gain*.68),1)
for loop in mesh.loops:
    uv.data[loop.index].uv = coords[loop.vertex_index]
for poly in mesh.polygons:
    poly.use_smooth = True
    # Split UVs where the chin meets the neck and the crown meets the hairline.
    group = list(poly.loop_indices)
    for boundary in (836, 29):
        values = [uv.data[i].uv.copy() for i in group]
        low = [v for v in values if (1-v.y)*1440 < boundary]
        if len(low) in (1,2) and max(v.x for v in values)-min(v.x for v in values) > .035:
            keep = low if len(low)==2 else [v for v in values if v not in low]
            for i,v in zip(group,values):
                if v not in keep:
                    uv.data[i].uv = (keep[0]+keep[1])*.5
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
clean = '--clean' in sys.argv
fit = '--fit-hair' in sys.argv
refine = '--refine' in sys.argv or fit
if refine:
    clean = True
    output = output / ('hair-fit' if fit else 'contour')
    output.mkdir(exist_ok=True)
if clean:
    sys.path.insert(0, str(root))
    from bust_parts import rebuild
    rebuild(obj, center, size, portrait, project, interp, refine, output if fit else None)
    bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output/('clean-bust.glb' if clean else 'warm-bust.glb')),use_selection=True)
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
background = scene.world.node_tree.nodes['Background']
background.inputs[0].default_value = (.68,.68,.68,1)
path = scene.world.node_tree.nodes.new('ShaderNodeLightPath')
mix = scene.world.node_tree.nodes.new('ShaderNodeMixRGB')
mix.inputs[1].default_value = (.68,.68,.68,1)
mix.inputs[2].default_value = (.055,.048,.045,1)
scene.world.node_tree.links.new(path.outputs['Is Camera Ray'],mix.inputs[0])
scene.world.node_tree.links.new(mix.outputs[0],background.inputs[0])
for offset,power in [((1,-2,1),15),((-1,-1,2),29)]:
    bpy.ops.object.light_add(type='AREA', location=center+Vector(offset)*size)
    light = bpy.context.object
    light.data.energy = power*size*size
    light.data.size = size*2
    light.rotation_euler = (center-light.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=center+Vector((0,-3,.09))*size)
scene.camera = camera = bpy.context.object
camera.rotation_euler = (center-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = size*1.2
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.view_settings.view_transform = 'Standard'
scene.view_settings.exposure = -.32
scene.render.resolution_x = scene.render.resolution_y = 1000
if clean:
    from math import sin,cos,radians
    scene.render.resolution_x = scene.render.resolution_y = 720 if '--draft' in sys.argv else 1100
    scene.cycles.samples = 3 if '--draft' in sys.argv else 10
for angle in ([0,-35,35,80,-80,160] if refine else [0,35,-35,160] if clean else [0]):
    camera.location = center+Vector((sin(radians(angle)),-cos(radians(angle)),.03))*size*3
    camera.rotation_euler = (center-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str(output/(f'clean{angle}.png' if clean else 'warm.png'))
    bpy.ops.render.render(write_still=True)
