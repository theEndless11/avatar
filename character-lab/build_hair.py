from pathlib import Path
import hashlib
import json
import struct
import bpy
from mathutils import Vector

ROOT=Path(__file__).resolve().parent
SOURCE=ROOT/'source'
OUTPUT=ROOT/'output/appearance'
OUTPUT.mkdir(exist_ok=True)

def read_obj(path):
    points,coordinates,faces=[],[],[]
    for line in path.read_text().splitlines():
        fields=line.split()
        if not fields: continue
        if fields[0]=='v': points.append(Vector(tuple(map(float,fields[1:4]))))
        elif fields[0]=='vt': coordinates.append(tuple(map(float,fields[1:3])))
        elif fields[0]=='f': faces.append([tuple(int(value)-1 for value in field.split('/')[:2]) for field in fields[1:]])
    return points,coordinates,faces

base,_,_=read_obj(SOURCE/'base.obj')
for filename in ['face.target','body.target']:
    for line in (SOURCE/filename).read_text().splitlines():
        fields=line.split()
        if len(fields)==4 and not fields[0].startswith('#'): base[int(fields[0])]+=Vector(tuple(map(float,fields[1:])))
report={'license':'CC0; source/LICENSE.ASSETS.md','styles':{},'limitations':'Static fitted hair cards; no strand simulation or automatic fit for other identities.'}
for style in ['short01','short02','short03','short04']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    folder=SOURCE/'hair'/style
    points,coordinates,faces=read_obj(folder/(style+'.obj'))
    lines=(folder/(style+'.mhclo')).read_text().splitlines()
    start=next(index for index,line in enumerate(lines) if line.startswith('verts '))+1
    scales=[1.,1.,1.]
    for line in lines[:start]:
        fields=line.split()
        if fields and fields[0] in ['x_scale','y_scale','z_scale']:
            axis='xyz'.index(fields[0][0])
            scales[axis]=abs(base[int(fields[1])][axis]-base[int(fields[2])][axis])/float(fields[3])
    mappings=[line for line in lines[start:] if line.split() and line.split()[0].lstrip('-').isdigit() and len(line.split()) in [1,9]]
    if len(mappings)!=len(points): raise ValueError('Hair fitting map does not match vertex count: '+style)
    for index,line in enumerate(mappings):
        fields=line.split()
        if len(fields)==1: points[index]=base[int(fields[0])].copy()
        else:
            points[index]=sum((base[int(fields[axis])]*float(fields[axis+3]) for axis in range(3)),Vector())+Vector(tuple(float(fields[axis+6])*scales[axis] for axis in range(3)))
    mesh=bpy.data.meshes.new('Hair_'+style)
    mesh.from_pydata([(point.x*.1,-point.z*.1,(point.y-3.6)*.1) for point in points],[],[[index for index,_ in face] for face in faces])
    mesh.update()
    layer=mesh.uv_layers.new(name='UVMap')
    for polygon,face in zip(mesh.polygons,faces):
        polygon.use_smooth=True
        for loop,(_,coordinate) in zip(polygon.loop_indices,face): layer.data[loop].uv=coordinates[coordinate]
    material=bpy.data.materials.new('Hair strands '+style)
    material.use_nodes=True
    shader=material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value=.72
    shader.inputs['Specular IOR Level'].default_value=.25
    texture=material.node_tree.nodes.new('ShaderNodeTexImage')
    texture.image=bpy.data.images.load(str(folder/(style+'_diffuse.png')))
    texture.image.pack()
    material.node_tree.links.new(texture.outputs['Color'],shader.inputs['Base Color'])
    material.node_tree.links.new(texture.outputs['Alpha'],shader.inputs['Alpha'])
    normal_path=folder/(style+'_normal.png')
    if normal_path.exists():
        normal_texture=material.node_tree.nodes.new('ShaderNodeTexImage')
        normal_texture.image=bpy.data.images.load(str(normal_path))
        normal_texture.image.colorspace_settings.name='Non-Color'
        normal_texture.image.pack()
        normal=material.node_tree.nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value=.45
        material.node_tree.links.new(normal_texture.outputs['Color'],normal.inputs['Color'])
        material.node_tree.links.new(normal.outputs['Normal'],shader.inputs['Normal'])
    material.surface_render_method='DITHERED'
    material.use_backface_culling=False
    mesh.materials.append(material)
    hair=bpy.data.objects.new('Hair_'+style,mesh)
    bpy.context.collection.objects.link(hair)
    bpy.context.view_layer.objects.active=hair
    hair.select_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT/(style+'.blend')))
    path=OUTPUT/(style+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_animations=False,export_yup=True)
    data=path.read_bytes()
    length=struct.unpack_from('<I',data,12)[0]
    gltf=json.loads(data[20:20+length])
    for definition in gltf['materials']:
        definition.update(alphaMode='MASK',alphaCutoff=.35,doubleSided=True)
    encoded=json.dumps(gltf,separators=(',',':')).encode()
    encoded+=b' '*((-len(encoded))%4)
    binary=data[20+length:]
    path.write_bytes(struct.pack('<4sII',b'glTF',2,20+len(encoded)+len(binary))+struct.pack('<I4s',len(encoded),b'JSON')+encoded+binary)
    mesh.calc_loop_triangles()
    report['styles'][style]={'vertices':len(points),'triangles':len(mesh.loop_triangles),'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
(OUTPUT/'hair.json').write_text(json.dumps(report,indent=2))
