"""Build an isolated adult female rig diagnostic from upstream topology and weights."""

from pathlib import Path
import hashlib
import json
import math
import struct
import sys
import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from female_gum_fit import fit_lower_gum
from character_profile import build_options, identity_digest
from upper_lip_shape import edge_lift
SOURCE = ROOT / 'source'
DATA = SOURCE / 'female'
PROFILE, OUTPUT = build_options(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [], ROOT)
OUTPUT.mkdir(parents=True, exist_ok=True)


def read_obj(path):
    vertices, uvs, faces, groups = [], [], [], {}
    group = ''
    for line in path.read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == 'v':
            vertices.append(Vector(tuple(map(float, fields[1:4]))))
        elif fields[0] == 'vt':
            uvs.append(tuple(map(float, fields[1:3])))
        elif fields[0] == 'g':
            group = fields[1]
        elif fields[0] == 'f':
            face = [(int(item.split('/')[0]) - 1, int(item.split('/')[1]) - 1) for item in fields[1:]]
            faces.append((group, face))
            groups.setdefault(group, set()).update(item[0] for item in face)
    return vertices, uvs, faces, groups


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
vertices, uvs, faces, groups = read_obj(SOURCE / 'base.obj')
for line in (DATA / 'female.target').read_text().splitlines():
    fields = line.split()
    if len(fields) == 4 and not fields[0].startswith('#'):
        index = int(fields[0])
        delta = Vector(tuple(map(float, fields[1:])))
        if PROFILE['female_target_strength'] != 1.0:
            delta *= PROFILE['female_target_strength']
        vertices[index] += delta
floor = min(vertices[index].y for index in groups['body'])
height = max(vertices[index].y for index in groups['body']) - floor
scale = PROFILE['height_metres'] / height


def world(point):
    return Vector((point.x * scale, -point.z * scale, (point.y - floor) * scale))


def smoothstep(low, high, value):
    amount = max(0., min(1., (value - low) / (high - low)))
    return amount * amount * (3 - 2 * amount)


def material(name, color, roughness=.65, texture=None):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    shader = result.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    if texture:
        node = result.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(texture), check_existing=True)
        node.image.pack()
        result.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    return result


skin = material('Female skin', (.48, .30, .22), texture=SOURCE / 'skin.png')
suit = material('Opaque diagnostic suit surface', (.025, .09, .15))
eyes_material = material('Eye texture', (.8, .8, .8), .2, SOURCE / 'brown_eye.png')


def mesh_object(name, positions, texcoords, polygons, surface):
    used = sorted({item[0] for face in polygons for item in face})
    remap = {original: index for index, original in enumerate(used)}
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([world(positions[index]) for index in used], [],
                    [[remap[item[0]] for item in face] for face in polygons])
    mesh.update()
    uv = mesh.uv_layers.new(name='UVMap')
    for polygon, original in zip(mesh.polygons, polygons):
        polygon.use_smooth = True
        for loop, item in zip(polygon.loop_indices, original):
            uv.data[loop].uv = texcoords[item[1]]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(surface)
    return obj, used


body, used = mesh_object('Female_Surface', vertices, uvs, [face for group, face in faces if group == 'body'], skin)
body.data.materials.append(suit)
for polygon in body.data.polygons:
    center = sum((body.data.vertices[index].co for index in polygon.vertices), Vector()) / len(polygon.vertices)
    if .53 < center.z < 1.38 and abs(center.x) < .23:
        polygon.material_index = 1

definitions = json.loads((DATA / 'rig.default.json').read_text())
weights = json.loads((DATA / 'default_weights.mhw').read_text())['weights']
if len(definitions) != 163:
    raise RuntimeError('Unexpected upstream skeleton; review before rebuilding')
armature = bpy.data.armatures.new('Female full deformation skeleton')
rig = bpy.data.objects.new('FemaleRig', armature)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')


def landmark(specification):
    strategy = specification['strategy']
    if strategy == 'CUBE':
        indices = groups[specification['cube_name']]
    elif strategy == 'MEAN':
        indices = specification['vertex_indices']
    elif strategy == 'VERTEX':
        indices = [specification['vertex_index']]
    else:
        raise ValueError(f'Unsupported fitting strategy: {strategy}')
    return world(sum((vertices[index] for index in indices), Vector()) / len(indices))


for name, definition in definitions.items():
    bone = armature.edit_bones.new(name)
    bone.head = landmark(definition['head'])
    bone.tail = landmark(definition['tail'])
    bone.roll = definition['roll']
    if bone.length < 1e-6:
        raise RuntimeError(f'Degenerate bone: {name}')
for name, definition in definitions.items():
    if definition['parent']:
        armature.edit_bones[name].parent = armature.edit_bones[definition['parent']]
bpy.ops.object.mode_set(mode='OBJECT')

influences = {}
for name, entries in weights.items():
    if name not in definitions:
        raise RuntimeError(f'Unknown weighted bone: {name}')
    for index, weight in entries:
        if weight > 0:
            influences.setdefault(index, []).append((name, weight))
vertex_groups = {name: body.vertex_groups.new(name=name) for name in definitions}
discarded = []
for index, original in enumerate(used):
    entries = sorted(influences.get(original, []), key=lambda entry: entry[1], reverse=True)
    if not entries:
        raise RuntimeError(f'No authored weights for body vertex {original}')
    total = sum(weight for name, weight in entries)
    kept = entries[:4]
    retained = sum(weight for name, weight in kept)
    discarded.append(1 - retained / total)
    for name, weight in kept:
        vertex_groups[name].add([index], weight / retained, 'REPLACE')


def attach(obj):
    modifier = obj.modifiers.new('Authored skeleton weights', 'ARMATURE')
    modifier.object = rig
    obj.parent = rig


attach(body)


def fit_proxy(objfile, clofile):
    positions, texcoords, polygons, unused = read_obj(SOURCE / objfile)
    lines = (SOURCE / clofile).read_text().splitlines()
    start = next(index for index, line in enumerate(lines) if line.startswith('verts ')) + 1
    scales = [1., 1., 1.]
    for line in lines[:start]:
        fields = line.split()
        if fields and fields[0] in ['x_scale', 'y_scale', 'z_scale']:
            axis = 'xyz'.index(fields[0][0])
            scales[axis] = abs(vertices[int(fields[1])][axis] - vertices[int(fields[2])][axis]) / float(fields[3])
    mappings = []
    for index, line in enumerate(lines[start:start + len(positions)]):
        fields = line.split()
        if len(fields) == 1:
            positions[index] = vertices[int(fields[0])].copy()
            mappings.append([(int(fields[0]), 1.)])
        elif len(fields) == 9:
            positions[index] = sum((vertices[int(fields[axis])] * float(fields[axis + 3]) for axis in range(3)), Vector())
            positions[index] += Vector(tuple(float(fields[axis + 6]) * scales[axis] for axis in range(3)))
            mappings.append([(int(fields[axis]), float(fields[axis + 3])) for axis in range(3)])
        else:
            raise ValueError('Unsupported proxy mapping')
    return positions, texcoords, [face for group, face in polygons], mappings


eye_positions, eye_uvs, eye_faces, unused = fit_proxy('eyes-low.obj', 'eyes-low.mhclo')
for side, sign in [('L', 1), ('R', -1)]:
    polygons = [face for face in eye_faces if sum(eye_positions[index].x for index, uv in face) * sign > 0]
    eye, unused = mesh_object(f'Female_Eye_{side}', eye_positions, eye_uvs, polygons, eyes_material)
    eye.vertex_groups.new(name=f'eye.{side}').add(list(range(len(eye.data.vertices))), 1, 'REPLACE')
    attach(eye)


def bind_proxy(obj, indices, mappings, rigid=None):
    for index, original in enumerate(indices):
        blended = {}
        if rigid:
            blended[rigid] = 1.
        else:
            for reference, amount in mappings[original]:
                for name, weight in influences.get(reference, []):
                    blended[name] = blended.get(name, 0.) + max(0., amount) * weight
        kept = sorted(((name, weight) for name, weight in blended.items() if weight > 0),
                      key=lambda item: item[1], reverse=True)[:4]
        total = sum(weight for name, weight in kept)
        if not total:
            raise ValueError(f'Unweighted proxy vertex: {obj.name}/{original}')
        for name, weight in kept:
            group = obj.vertex_groups.get(name)
            if group is None:
                group = obj.vertex_groups.new(name=name)
            group.add([index], weight / total, 'REPLACE')
    attach(obj)


def mouth_depth_shading(obj, front_light, back_light):
    colors = obj.data.color_attributes.new(name='MouthDepth', type='FLOAT_COLOR', domain='POINT')
    depths = [vertex.co.y for vertex in obj.data.vertices]
    front, back = min(depths), max(depths)
    for vertex, color in zip(obj.data.vertices, colors.data):
        depth = (vertex.co.y - front) / max(back - front, 1e-6)
        amount = depth * depth * (3 - 2 * depth)
        light = front_light * (1 - amount) + back_light * amount
        color.color = (light, light, light, 1)
    obj.data.color_attributes.active_color = colors
    surface = obj.data.materials[0]
    nodes = surface.node_tree.nodes
    if not nodes.get('MouthDepth'):
        attribute = nodes.new('ShaderNodeVertexColor')
        attribute.name = 'MouthDepth'
        attribute.layer_name = 'MouthDepth'
        texture = next(node for node in nodes if node.type == 'TEX_IMAGE')
        multiply = nodes.new('ShaderNodeMixRGB')
        multiply.blend_type = 'MULTIPLY'
        multiply.inputs[0].default_value = 1
        surface.node_tree.links.new(texture.outputs['Color'], multiply.inputs[1])
        surface.node_tree.links.new(attribute.outputs['Color'], multiply.inputs[2])
        surface.node_tree.links.new(multiply.outputs[0], nodes.get('Principled BSDF').inputs['Base Color'])


dental = material('Dental texture', (.7, .65, .55), .35, SOURCE / 'mouth/teeth_base/teeth.png')
enamel = material('Female enamel', (.72, .68, .59), .24)
enamel.node_tree.nodes.get('Principled BSDF').inputs['Coat Weight'].default_value = .18
enamel.node_tree.nodes.get('Principled BSDF').inputs['Coat Roughness'].default_value = .2
positions, coordinates, polygons, mappings = fit_proxy('mouth/teeth_base/teeth_base.obj', 'mouth/teeth_base/teeth_base.mhclo')
lower = [sum(weight for reference, weight in mapping if reference in groups['helper-lower-teeth']) > .5 for mapping in mappings]
for name, is_lower, bone in [('Female_UpperTeeth', False, 'head'), ('Female_LowerTeeth', True, 'jaw')]:
    selected = [face for face in polygons if (sum(lower[index] for index, uv in face) > len(face) / 2) == is_lower]
    obj, indices = mesh_object(name, positions, coordinates, selected, dental)
    bind_proxy(obj, indices, mappings, bone)
    mouth_depth_shading(obj, .8, .16)
    neighbors = [set() for vertex in obj.data.vertices]
    for edge in obj.data.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    remaining, crowns = set(range(len(neighbors))), set()
    while remaining:
        component = {remaining.pop()}
        queue = list(component)
        for current in queue:
            added = neighbors[current] & remaining
            remaining.difference_update(added)
            component.update(added)
            queue.extend(added)
        if len(component) == 63:
            crowns.update(component)
    if len(crowns) != 16 * 63:
        raise ValueError('Dental topology changed; review enamel assignment')
    obj.data.materials.append(enamel)
    for polygon in obj.data.polygons:
        if all(index in crowns for index in polygon.vertices):
            polygon.material_index = 1
    obj['enamel_crown_count'] = 16

tongue_material = material('Tongue texture', (.4, .1, .13), .42, SOURCE / 'mouth/tongue01/tongue01_diffuse.png')
positions, coordinates, polygons, mappings = fit_proxy('mouth/tongue01/tongue01.obj', 'mouth/tongue01/tongue01.mhclo')
tongue, indices = mesh_object('Female_Tongue', positions, coordinates, polygons, tongue_material)
bind_proxy(tongue, indices, mappings)
mouth_depth_shading(tongue, .48, .10)
tongue.shape_key_add(name='Basis')
back = min(positions[index].z for index in indices)
front = max(positions[index].z for index in indices)
for name in ['TongueLift', 'TongueRetract', 'TongueLower']:
    shape = tongue.shape_key_add(name=name)
    for index, original in enumerate(indices):
        tip = max(0., min(1., (positions[original].z - back) / max(front - back, 1e-6))) ** 2
        if name == 'TongueLift':
            shape.data[index].co.z += .003 * tip
            shape.data[index].co.x *= 1 - .06 * tip
        elif name == 'TongueRetract':
            shape.data[index].co.y += .0025 * tip
            shape.data[index].co.z -= .0005 * tip
            shape.data[index].co.x *= 1 - .04 * tip
        else:
            shape.data[index].co.z -= .003 * smoothstep(.055, .080, -shape.data[index].co.y)

tongue['fit_width_scale'] = .85
tongue['fit_retraction_metres'] = .004
for shape in tongue.data.shape_keys.key_blocks:
    for point in shape.data:
        point.co.x *= tongue['fit_width_scale']
        point.co.y += tongue['fit_retraction_metres'] * smoothstep(.055, .090, -point.co.y)
for vertex, point in zip(tongue.data.vertices, tongue.data.shape_keys.key_blocks['Basis'].data):
    vertex.co = point.co
tongue.data.update()
tongue['surface_groove_metres'] = .0008
surface_offsets = []
for index, vertex in enumerate(tongue.data.vertices):
    point = vertex.co.copy()
    top = smoothstep(.25, .85, vertex.normal.z)
    region = smoothstep(.070, .090, -point.y) * (1 - smoothstep(.120, .126, -point.y))
    groove = .0008 * math.exp(-((point.x / .0035) ** 2))
    rounding = .0009 * min(1., (point.x / .020) ** 2)
    displacement = -(groove + rounding) * top * region
    surface_offsets.append(displacement)
    for shape in tongue.data.shape_keys.key_blocks:
        shape.data[index].co.z += displacement
    vertex.co.z += displacement
tongue.data.update()
tongue['surface_max_displacement_metres'] = max(abs(offset) for offset in surface_offsets)

facial_proxies = []
for name, objfile, clofile, texture, rigid in [
    ('Female_Brows', 'eyebrow001.obj', 'eyebrow001.mhclo', 'eyebrow001.png', None),
    ('Female_Hair', 'hair/short02/short02.obj', 'hair/short02/short02.mhclo', 'hair/short02/short02_diffuse.png', 'head'),
]:
    surface = material(name, (.08, .04, .02), .8, SOURCE / texture)
    shader = surface.node_tree.nodes.get('Principled BSDF')
    image_node = next(node for node in surface.node_tree.nodes if node.type == 'TEX_IMAGE')
    surface.node_tree.links.new(image_node.outputs['Alpha'], shader.inputs['Alpha'])
    surface.surface_render_method = 'DITHERED'
    surface.use_backface_culling = False
    positions, coordinates, polygons, mappings = fit_proxy(objfile, clofile)
    obj, indices = mesh_object(name, positions, coordinates, polygons, surface)
    bind_proxy(obj, indices, mappings, rigid)
    if name == 'Female_Brows':
        facial_proxies.append((obj, indices, mappings))

body.shape_key_add(name='Basis')
def mouth_mask(point):
    return math.exp(-((point.x / .36) ** 4) - (((point.y - 6.23) / .16) ** 4)) * max(0., min(1., (point.z - 1.12) / .18))


def seal_strength(original):
    lip_weights = dict(influences.get(original, []))
    return (lip_weights.get('oris01', 0.) - lip_weights.get('oris05', 0.)) * mouth_mask(vertices[original])


lower_lip = definitions['oris01']['tail']['vertex_index']
upper_lip = definitions['oris05']['tail']['vertex_index']
upper_border = definitions['oris06']['tail']['vertex_index']
upper_half_width = abs(vertices[definitions['oris03.L']['tail']['vertex_index']].x)
seal_denominator = seal_strength(lower_lip) - seal_strength(upper_lip)
if seal_denominator < .1:
    raise RuntimeError('Lip closure landmarks lack sufficient opposing weights')
seal_vector = (vertices[upper_lip] - vertices[lower_lip]) / seal_denominator
shape_names = ['Smile', 'LipPucker', 'LipStretch', 'LipSeal', 'BrowRaise', 'BrowFrown', 'UpperLipRaise', 'UpperInnerLip', 'LowerLipRoll', 'LipFunnel']
for name in shape_names:
    shape = body.shape_key_add(name=name)
    for index, original in enumerate(used):
        point = vertices[original]
        mouth = mouth_mask(point)
        corner = math.exp(-(((abs(point.x) - .23) / .13) ** 2) - (((point.y - 6.23) / .16) ** 2)) * max(0., min(1., (point.z - 1.05) / .2))
        brow = sum(weight for bone, weight in influences.get(original, []) if bone.startswith('oculi01'))
        displacement = Vector()
        if name == 'Smile':
            displacement = Vector((math.copysign(.035, point.x), .045, -.008)) * corner
        elif name == 'LipPucker':
            displacement = Vector((-point.x * .24, 0., .055)) * mouth
            authored = dict(influences.get(original, []))
            opposition = authored.get('oris01', 0.) - authored.get('oris05', 0.)
            displacement.y += .0008 / scale * opposition * mouth
        elif name == 'LipStretch':
            displacement = Vector((point.x * .16, 0., -.015)) * mouth
            authored = dict(influences.get(original, []))
            opposition = authored.get('oris01', 0.) - authored.get('oris05', 0.)
            displacement.y += .0004 / scale * opposition * mouth
        elif name == 'LowerLipRoll':
            lower = dict(influences.get(original, [])).get('oris01', 0.)
            region = lower * mouth * (1 - smoothstep(.12, .28, abs(point.x)))
            displacement = Vector((0, .002 / scale, -.0008 / scale)) * region
        elif name == 'LipFunnel':
            region = mouth * smoothstep(.08, .22, abs(point.x))
            displacement = Vector((-math.copysign(.002 / scale, point.x), 0, .001 / scale)) * region
        elif name == 'LipSeal':
            displacement = seal_vector * seal_strength(original)
        elif name == 'UpperLipRaise':
            displacement.y = .025 * dict(influences.get(original, [])).get('oris05', 0.) * mouth
        elif name == 'UpperInnerLip':
            authored = dict(influences.get(original, []))
            upper = min(1., sum(authored.get(bone, 0.) for bone in ['oris05', 'oris03.L', 'oris03.R']))
            region = upper * (1 - smoothstep(.10, .26, abs(point.x)))
            region *= smoothstep(6.08, 6.16, point.y) * (1 - smoothstep(6.24, 6.46, point.y))
            region *= smoothstep(1.20, 1.32, point.z) * (1 - smoothstep(1.44, 1.49, point.z))
            displacement.y = .003 / scale * region
            displacement.y += edge_lift(vertices[original], vertices[upper_lip], vertices[upper_border],
                                        upper_half_width, upper) / scale
        elif name == 'BrowRaise':
            displacement.y = .075 * brow
        elif name == 'BrowFrown':
            displacement = Vector((-point.x * .045, -.035, 0)) * brow
        shape.data[index].co += Vector((displacement.x, -displacement.z, displacement.y)) * scale

for side, sign in [('L', 1), ('R', -1)]:
    shape = body.shape_key_add(name=f'Blink{side}')
    for index, original in enumerate(used):
        point = vertices[original]
        weights_here = dict(influences.get(original, []))
        upper = weights_here.get(f'orbicularis03.{side}', 0.)
        lower_lid = weights_here.get(f'orbicularis04.{side}', 0.)
        if point.x * sign > 0:
            shape.data[index].co.z += (-.105 * upper + .055 * lower_lid) * scale
    shape_names.append(f'Blink{side}')

for side, sign in [('L', 1), ('R', -1)]:
    for family in ['CheekRaise', 'LidTighten']:
        name = f'{family}{side}'
        shape = body.shape_key_add(name=name)
        for index, original in enumerate(used):
            point = vertices[original]
            if point.x * sign <= 0:
                continue
            weights_here = dict(influences.get(original, []))
            if family == 'CheekRaise':
                region = min(1., weights_here.get(f'risorius03.{side}', 0.) + weights_here.get(f'levator06.{side}', 0.)) * (1 - mouth_mask(point))
                displacement = Vector((sign * .005, .02, .012)) * region
            else:
                lower_lid = weights_here.get(f'orbicularis04.{side}', 0.)
                upper_lid = weights_here.get(f'orbicularis03.{side}', 0.)
                displacement = Vector((0, .012 * lower_lid - .006 * upper_lid, 0))
            shape.data[index].co += Vector((displacement.x, -displacement.z, displacement.y)) * scale
        shape_names.append(name)

shape = body.shape_key_add(name='JawCheekCorrective')
for index, original in enumerate(used):
    point = vertices[original]
    weights_here = dict(influences.get(original, []))
    region = min(1., sum(weights_here.get(f'risorius03.{side}', 0.) for side in ['L', 'R'])) * (1 - mouth_mask(point))
    displacement = Vector((-math.copysign(.01, point.x), -.012, -.006)) * region
    shape.data[index].co += Vector((displacement.x, -displacement.z, displacement.y)) * scale
shape_names.append('JawCheekCorrective')

body_indices = {original: index for index, original in enumerate(used)}
for obj, indices, mappings in facial_proxies:
    obj.shape_key_add(name='Basis')
    for name in shape_names:
        shape = obj.shape_key_add(name=name)
        source_shape = body.data.shape_keys.key_blocks[name]
        for index, original in enumerate(indices):
            for reference, amount in mappings[original]:
                if reference in body_indices:
                    body_index = body_indices[reference]
                    delta = source_shape.data[body_index].co - body.data.vertices[body_index].co
                    shape.data[index].co += delta * amount

gum_fit = fit_lower_gum(body, bpy.data.objects['Female_LowerTeeth'], rig)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start = 1
scene.frame_end = 91
rig.animation_data_create()
diagnostics = {
    'Neutral': {},
    'Elbow bend': {'lowerarm01.L': (0, .6), 'lowerarm01.R': (0, .6)},
    'Forearm twist': {'lowerarm01.L': (1, .3), 'lowerarm02.L': (1, .3),
                      'lowerarm01.R': (1, -.3), 'lowerarm02.R': (1, -.3)},
    'Finger curl': {f'finger{finger}-{segment}.{side}': (0, .32)
                    for side in ['L', 'R'] for finger in range(2, 6) for segment in range(1, 4)},
    'Jaw opening': {'jaw': (0, .12)},
    'Knee bend': {'lowerleg01.L': (0, .25), 'lowerleg01.R': (0, .25)},
    'Neck turn': {'neck01': (1, .1), 'neck02': (1, .1), 'neck03': (1, .1)},
}
for title, channels in diagnostics.items():
    action = bpy.data.actions.new(title)
    rig.animation_data.action = action
    for frame in range(1, 92, 3):
        amount = math.sin((frame - 1) / 90 * math.pi) ** 2
        for pose in rig.pose.bones:
            pose.rotation_mode = 'XYZ'
            pose.rotation_euler = (0, 0, 0)
            if pose.name in channels:
                axis, angle = channels[pose.name]
                pose.rotation_euler[axis] = angle * amount
            pose.keyframe_insert(data_path='rotation_euler', frame=frame)
    track = rig.animation_data.nla_tracks.new()
    track.name = title
    track.strips.new(title, 1, action)
    track.mute = True
rig.animation_data.action = None
for pose in rig.pose.bones:
    pose.rotation_euler = (0, 0, 0)
scene.frame_set(1)
bpy.context.view_layer.update()
report = {
    'status': 'Rig foundation and diagnostic motions; not a finished realistic character',
    'heightMetres': PROFILE['height_metres'], 'bones': len(definitions), 'bodyVertices': len(used),
    'characterProfile': PROFILE,
    'profileSha256': identity_digest(PROFILE),
    'topologyIdentity': {
        'source': 'source/base.obj',
        'sourceSha256': hashlib.sha256((SOURCE / 'base.obj').read_bytes()).hexdigest(),
        'bodyVertexOrderAndFacesSha256': identity_digest({
            'sourceVertexIndices': used,
            'faces': [list(polygon.vertices) for polygon in body.data.polygons],
        }),
        'bodyVertices': len(used),
        'bodyFaces': len(body.data.polygons),
    },
    'bodyRestGeometrySha256': identity_digest([list(vertex.co) for vertex in body.data.vertices]),
    'weightedBones': sum(bool(body.vertex_groups[name]) and any(name == bone for original in used for bone, weight in influences.get(original, [])) for name in definitions),
    'maximumDiscardedWeightFraction': max(discarded),
    'averageDiscardedWeightFraction': sum(discarded) / len(discarded),
    'weightPolicy': 'Authored MakeHuman weights, strongest four normalized per vertex; no heat auto-skinning',
    'diagnosticClips': list(diagnostics),
    'facialShapes': shape_names,
    'tongueShapes': {'TongueLift': 'Up to 3 mm tip-weighted lift with 6 percent tip taper', 'TongueRetract': 'Up to 2.5 mm tip-weighted retraction, 0.5 mm downward curl and 4 percent tip taper',
                     'TongueLower': 'Up to 3 mm broad lowering during opening, suppressed by tongue-tip lift'},
    'mouthShading': {'method': 'Vertex-color depth attenuation; artistic cavity shading, not dynamic occlusion',
                     'teethFrontBack': [.8, .16], 'tongueFrontBack': [.48, .10]},
    'tongueFit': {'widthScale': .85, 'frontRetractionMetres': .004,
                  'surfaceGrooveMetres': .0008,
                  'method': 'Symmetric proxy fit; preserves weights and topology, not a contact solver'},
    'lowerGumFit': gum_fit,
    'lipClosure': {'method': 'Fit opposing weighted center-lip landmarks in height and depth; not full lip-surface collision',
                   'lowerLandmark': lower_lip, 'upperLandmark': upper_lip,
                   'restGapMetres': (world(vertices[upper_lip]) - world(vertices[lower_lip])).length},
    'facialShapeStatus': 'Procedural starting shapes; not FACS-validated or collision-corrected',
    'upperLipEdge': {'maximumAdditionalLiftMetres': .001,
                     'landmarks': {'edge': upper_lip, 'border': upper_border},
                     'method': 'Identity-local tapered edge lift and front-bulge trough fill in UpperInnerLip; inactive at full speech seal'},
    'attachments': ['Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue', 'Female_Brows', 'Female_Hair'],
    'boneNames': list(definitions),
    'sources': {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest()
                for path in [SOURCE / 'base.obj', DATA / 'female.target', DATA / 'rig.default.json', DATA / 'default_weights.mhw',
                             SOURCE / 'mouth/manifest.json', SOURCE / 'hair/manifest.json', SOURCE / 'skin.png']},
    'limitations': ['No nerve simulation or muscle solver', 'No learned facial correctives or validated FACS rig',
                    'Identity profiles vary source target strength and height; not anatomically calibrated',
                    'Procedural facial and suit masks remain fixed and require validation for each identity',
                    'Static fitted hair cards; opaque suit is a surface material, not clothing geometry',
                    'Captured motion is generated separately by retarget_female_motion.mjs; no foot/contact solver',
                    'Diagnostic angles are not anatomical limits or natural gestures',
                    'Skinning and facial contact still need visual validation'],
}
(OUTPUT / 'rig-report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / 'female-lab.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUTPUT / 'female-lab.glb'), export_format='GLB',
                          export_animations=True, export_animation_mode='NLA_TRACKS',
                          export_vertex_color='ACTIVE',
                          export_skins=True, export_all_influences=False, export_force_sampling=True)
glb_path = OUTPUT / 'female-lab.glb'
data = glb_path.read_bytes()
json_length = struct.unpack_from('<I', data, 12)[0]
document = json.loads(data[20:20 + json_length])
for surface in document['materials']:
    if surface.get('name') in ['Female_Hair', 'Female_Brows']:
        surface.update(alphaMode='MASK', alphaCutoff=.35, doubleSided=True)
encoded = json.dumps(document, separators=(',', ':')).encode()
encoded += b' ' * (-len(encoded) % 4)
binary = data[20 + json_length:]
glb_path.write_bytes(struct.pack('<4sII', b'glTF', 2, 20 + len(encoded) + len(binary))
                     + struct.pack('<I4s', len(encoded), b'JSON') + encoded + binary)
print(json.dumps({key: value for key, value in report.items() if key not in ['boneNames', 'sources']}, indent=2))
