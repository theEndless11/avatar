"""Create a separate editable neutral-head revision from the retained master."""
from pathlib import Path
import json
import math
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / 'source'
OUTPUT = ROOT / 'output' / 'head-v2'
OUTPUT.mkdir(exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output' / 'aster-master.blend'))
scene = bpy.context.scene
scene.frame_set(1)
for obj in list(scene.objects):
    if obj.name.startswith('Android_') or obj.type in {'LIGHT', 'CAMERA'}:
        bpy.data.objects.remove(obj, do_unlink=True)
    else:
        obj.animation_data_clear()
root = bpy.data.objects.get('Character')
root.scale = (1, 1, 1)
body = bpy.data.objects['Aster_Bust']
if body.data.shape_keys:
    body.data.shape_keys.animation_data_clear()
    for shape in list(body.data.shape_keys.key_blocks)[1:]:
        body.shape_key_remove(shape)


def read_obj(path):
    vertices, coordinates, faces = [], [], []
    for line in path.read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == 'v':
            vertices.append(Vector(tuple(map(float, fields[1:4]))))
        elif fields[0] == 'vt':
            coordinates.append(tuple(map(float, fields[1:3])))
        elif fields[0] == 'f':
            faces.append([tuple(int(value) - 1 for value in field.split('/')[:2]) for field in fields[1:]])
    return vertices, coordinates, faces


base, _, _ = read_obj(SOURCE / 'base.obj')
for filename in ['face.target', 'body.target']:
    for line in (SOURCE / filename).read_text().splitlines():
        fields = line.split()
        if len(fields) == 4 and not fields[0].startswith('#'):
            base[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
vertices, coordinates, faces = read_obj(SOURCE / 'eyes.obj')
lines = (SOURCE / 'eyes.mhclo').read_text().splitlines()
start = next(index for index, line in enumerate(lines) if line.startswith('verts ')) + 1
scales = [1.0, 1.0, 1.0]
for line in lines[:start]:
    fields = line.split()
    if fields and fields[0] in ['x_scale', 'y_scale', 'z_scale']:
        axis = 'xyz'.index(fields[0][0])
        scales[axis] = abs(base[int(fields[1])][axis] - base[int(fields[2])][axis]) / float(fields[3])
for index, line in enumerate(lines[start:start + len(vertices)]):
    fields = line.split()
    if len(fields) == 1:
        vertices[index] = base[int(fields[0])].copy()
    elif len(fields) == 9:
        vertices[index] = sum((base[int(fields[axis])] * float(fields[axis + 3]) for axis in range(3)), Vector()) + Vector(tuple(float(fields[axis + 6]) * scales[axis] for axis in range(3)))

eye_material = bpy.data.materials['Eyes']
eye_shader = eye_material.node_tree.nodes.get('Principled BSDF')
eye_shader.inputs['Roughness'].default_value = .23
eye_texture = next(node for node in eye_material.node_tree.nodes if node.type == 'TEX_IMAGE')
eye_material.node_tree.links.new(eye_texture.outputs['Alpha'], eye_shader.inputs['Alpha'])
eye_material.surface_render_method = 'DITHERED'
eye_material.use_backface_culling = True
eyes = []
for side, sign in [('L', 1), ('R', -1)]:
    original = bpy.data.objects['Eye_' + side]
    bpy.data.objects.remove(original, do_unlink=True)
    selected = [face for face in faces if sum(vertices[index].x for index, _ in face) * sign > 0]
    used = sorted({index for face in selected for index, _ in face})
    remap = {source: target for target, source in enumerate(used)}
    points = [Vector((vertices[index].x * .1, -vertices[index].z * .1, (vertices[index].y - 3.6) * .1)) for index in used]
    center = Vector(tuple((min(point[axis] for point in points) + max(point[axis] for point in points)) / 2 for axis in range(3)))
    mesh = bpy.data.meshes.new('FittedEye_' + side)
    mesh.from_pydata([point - center for point in points], [], [[remap[index] for index, _ in face] for face in selected])
    mesh.update()
    layer = mesh.uv_layers.new(name='UVMap')
    for polygon, face in zip(mesh.polygons, selected):
        polygon.use_smooth = True
        for loop, (_, texture) in zip(polygon.loop_indices, face):
            layer.data[loop].uv = coordinates[texture]
    mesh.materials.append(eye_material)
    eye = bpy.data.objects.new('Eye_' + side, mesh)
    scene.collection.objects.link(eye)
    eye.location = center
    eye.parent = root
    eyes.append(eye)

bpy.context.view_layer.update()
fit = body.shape_key_add(name='EyelidSurfaceFit')
changed = []
for index, vertex in enumerate(body.data.vertices):
    point = vertex.co
    for eye in eyes:
        center = eye.location
        if abs(point.x - center.x) > .020 or abs(point.z - center.z) > .016 or point.y > center.y:
            continue
        origin = Vector((point.x, -.3, point.z)) - center
        hit, location, _, _ = eye.ray_cast(origin, Vector((0, 1, 0)))
        if not hit:
            continue
        surface_depth = (location + center).y - .00035
        adjustment = max(-.002, min(0, surface_depth - point.y))
        if adjustment < 0:
            fit.data[index].co.y += adjustment
            changed.append(abs(adjustment))
fit.value = 1
body['revision_note'] = 'Neutral eye-surface fitting study; no validated blink or speech rig.'
body['source_master'] = 'output/aster-master.blend'

skin = bpy.data.materials['Skin']
shader = skin.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .52
shader.inputs['Subsurface Weight'].default_value = .045
for node in skin.node_tree.nodes:
    if node.type == 'BUMP':
        node.inputs['Strength'].default_value = .06


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


for name, position, energy, size in [('Neutral key', (-.45, -.65, .85), 14, .5), ('Neutral fill', (.5, -.4, .5), 6, .5)]:
    bpy.ops.object.light_add(type='AREA', location=position)
    light = bpy.context.object
    light.name = name
    light.data.energy = energy
    light.data.shape = 'DISK'
    light.data.size = size
    aim(light, (0, -.10, .44))
bpy.ops.object.camera_add(location=(0, -.85, .445))
camera = bpy.context.object
camera.name = 'Head review camera'
camera.data.type = 'ORTHO'
camera.data.ortho_scale = .27
aim(camera, (0, -.09, .445))
scene.camera = camera
scene.world.color = (.18, .18, .18)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 700
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / 'aster-head-v2.blend'))

bpy.ops.object.select_all(action='DESELECT')
temporary = []
graph = bpy.context.evaluated_depsgraph_get()
for obj in list(scene.objects):
    if obj.type != 'MESH':
        continue
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), depsgraph=graph)
    export = bpy.data.objects.new(obj.name + '_Static', mesh)
    scene.collection.objects.link(export)
    export.matrix_world = obj.matrix_world.copy()
    export.select_set(True)
    temporary.append(export)
bpy.ops.export_scene.gltf(filepath=str(OUTPUT / 'aster-head-v2.glb'), export_format='GLB', use_selection=True, export_animations=False, export_morph=False, export_yup=True)
for obj in temporary:
    mesh = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)
report = {'revision': 'head-v2', 'fitted_lid_vertices': len(changed), 'maximum_lid_offset_metres': max(changed, default=0), 'eye_vertices': {eye.name: len(eye.data.vertices) for eye in eyes}, 'limitations': ['Neutral-only fitting study, not final anatomy approval.', 'Original base head proportions retained.', 'No validated blink or speech shapes.', 'Skin detail remains procedural in Blender and is not baked into GLB.']}
(OUTPUT / 'revision.json').write_text(json.dumps(report, indent=2))
for name, angle in [('front', 0), ('quarter', math.pi / 4), ('side', math.pi / 2)]:
    camera.location = (math.sin(angle) * .8, -.09 - math.cos(angle) * .8, .445)
    aim(camera, (0, -.09, .445))
    scene.render.filepath = str(OUTPUT / (name + '.png'))
    bpy.ops.render.render(write_still=True)
print('HEAD_REVISION_COMPLETE', json.dumps(report), flush=True)
