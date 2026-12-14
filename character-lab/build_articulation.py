"""Build a separate, locally editable silent articulation diagnostic."""
from pathlib import Path
from collections import deque
import json
import math
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / 'source'
OUTPUT = ROOT / 'output' / 'articulation'
OUTPUT.mkdir(exist_ok=True)
sys.path.insert(0, str(ROOT))
from lip_surface import build_lip_surfaces, edge_contact_checks, lip_loop
from mouth_finish import finish_dental_materials, bake_cavity_occlusion
from tongue_fit import fit_tongue_to_enamel, fit_tongue_to_lower_gums, add_tongue_shapes
from gum_fit import fit_posterior_gingiva
from eyelid_shapes import add_eyelid_shapes
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output/head-v2/aster-head-v2.blend'))
scene = bpy.context.scene
scene.frame_set(1)
body = bpy.data.objects['Aster_Bust']
graph = bpy.context.evaluated_depsgraph_get()
body.data = bpy.data.meshes.new_from_object(body.evaluated_get(graph), depsgraph=graph)
topology = bmesh.new()
topology.from_mesh(body.data)
bmesh.ops.remove_doubles(topology, verts=list(topology.verts), dist=.000001)
topology.to_mesh(body.data)
topology.free()
body.shape_key_add(name='Basis')


def smooth(low, high, value):
    amount = max(0, min(1, (value - low) / (high - low)))
    return amount * amount * (3 - 2 * amount)


def read_obj(path):
    vertices, uvs, faces, groups = [], [], [], []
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
            faces.append([tuple(int(value) - 1 for value in field.split('/')[:2]) for field in fields[1:]])
            groups.append(group)
    return vertices, uvs, faces, groups


base, _, base_faces, base_groups = read_obj(SOURCE / 'base.obj')
lower_helpers = {index for face, group in zip(base_faces, base_groups) if group == 'helper-lower-teeth' for index, _ in face}
for filename in ['face.target', 'body.target']:
    for line in (SOURCE / filename).read_text().splitlines():
        fields = line.split()
        if len(fields) == 4 and not fields[0].startswith('#'):
            base[int(fields[0])] += Vector(tuple(map(float, fields[1:])))


def fitted_asset(folder, basename):
    vertices, uvs, faces, _ = read_obj(SOURCE / 'mouth' / folder / (basename + '.obj'))
    lines = (SOURCE / 'mouth' / folder / (basename + '.mhclo')).read_text().splitlines()
    start = next(index for index, line in enumerate(lines) if line.startswith('verts ')) + 1
    scales = [1., 1., 1.]
    for line in lines[:start]:
        fields = line.split()
        if fields and fields[0] in ['x_scale', 'y_scale', 'z_scale']:
            axis = 'xyz'.index(fields[0][0])
            scales[axis] = abs(base[int(fields[1])][axis] - base[int(fields[2])][axis]) / float(fields[3])
    lower = []
    for index, line in enumerate(lines[start:start + len(vertices)]):
        fields = line.split()
        if len(fields) == 1:
            vertices[index] = base[int(fields[0])].copy()
            lower.append(int(fields[0]) in lower_helpers)
        else:
            references = [int(value) for value in fields[:3]]
            vertices[index] = sum((base[reference] * float(fields[axis + 3]) for axis, reference in enumerate(references)), Vector()) + Vector(tuple(float(fields[axis + 6]) * scales[axis] for axis in range(3)))
            lower.append(sum(float(fields[axis + 3]) for axis, reference in enumerate(references) if reference in lower_helpers) > .5)
    return [Vector((point.x * .1, -point.z * .1, (point.y - 3.6) * .1)) for point in vertices], uvs, faces, lower


def material(name, color, roughness, texture=None):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = result.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    if texture:
        node = result.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(texture))
        node.image.pack()
        result.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    return result


def mesh_object(name, vertices, uvs, faces, assigned_material):
    used = sorted({index for face in faces for index, _ in face})
    mapping = {source: target for target, source in enumerate(used)}
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([vertices[index] for index in used], [], [[mapping[index] for index, _ in face] for face in faces])
    mesh.update()
    layer = mesh.uv_layers.new(name='UVMap')
    for polygon, face in zip(mesh.polygons, faces):
        polygon.use_smooth = True
        for loop, (_, uv) in zip(polygon.loop_indices, face):
            layer.data[loop].uv = uvs[uv]
    mesh.materials.append(assigned_material)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


enamel = material('Dental anatomy', (.7, .65, .55), .32, SOURCE / 'mouth/teeth_base/teeth.png')
tongue_material = material('Tongue anatomy', (.4, .1, .13), .6, SOURCE / 'mouth/tongue01/tongue01_diffuse.png')
vertices, uvs, faces, lower = fitted_asset('teeth_base', 'teeth_base')
upper_faces = [face for face in faces if sum(lower[index] for index, _ in face) < len(face) / 2]
lower_faces = [face for face in faces if sum(lower[index] for index, _ in face) >= len(face) / 2]
assert upper_faces and lower_faces
upper_teeth = mesh_object('UpperDentalArch', vertices, uvs, upper_faces, enamel)
lower_teeth = mesh_object('LowerDentalArch', vertices, uvs, lower_faces, enamel)
vertices, uvs, faces, _ = fitted_asset('tongue01', 'tongue01')
tongue = mesh_object('Tongue', vertices, uvs, faces, tongue_material)
for obj in [lower_teeth, tongue]:
    for vertex in obj.data.vertices:
        vertex.co.z -= .0015

upper_incisors = [vertex.co for vertex in upper_teeth.data.vertices if abs(vertex.co.x) < .009 and vertex.co.y < -.140]
lower_incisors = [vertex.co for vertex in lower_teeth.data.vertices if abs(vertex.co.x) < .009 and vertex.co.y < -.140]
assert upper_incisors and lower_incisors
dental_fit = {
    'neutral_front_incisor_vertical_overlap_mm': (max(point.z for point in lower_incisors) - min(point.z for point in upper_incisors)) * 1000,
    'upper_front_depth_blender_m': min(point.y for point in upper_incisors),
    'lower_front_depth_blender_m': min(point.y for point in lower_incisors),
    'method': 'Central anterior vertices only; not a full occlusal or collision assessment.',
    'geometry_adjustment': 'Lower arch and tongue translated down 1.5 mm in the neutral fixture; tooth proportions unchanged.',
    'lower_arch_vertical_offset_mm': -1.5,
}
dental_materials = finish_dental_materials([upper_teeth, lower_teeth])
tongue_fit = fit_tongue_to_enamel(tongue, lower_teeth)
tongue_gum_fit = fit_tongue_to_lower_gums(tongue, lower_teeth)
tongue_articulation = add_tongue_shapes(tongue)

points = [vertex.co.copy() for vertex in body.data.vertices]
region = {index for index, point in enumerate(points) if abs(point.x) < .04 and .374 < point.z < .412 and point.y < -.125}
neighbors = {index: set() for index in region}
for edge in body.data.edges:
    first, second = edge.vertices
    if first in region and second in region:
        neighbors[first].add(second)
        neighbors[second].add(first)


def distances(is_lower):
    seeds = [index for index in region if points[index].y < -.156 and (points[index].z < .389 if is_lower else points[index].z > .395)]
    result = {index: 0 for index in seeds}
    queue = deque(seeds)
    while queue:
        current = queue.popleft()
        for neighbor in neighbors[current]:
            if neighbor not in result:
                result[neighbor] = result[current] + 1
                queue.append(neighbor)
    return result


lower_distance, upper_distance = distances(True), distances(False)
lower_labels = {index: max(0, min(1, .5 + (upper_distance[index] - lower_distance[index]) / 4)) for index in region if index in lower_distance and index in upper_distance}
jaw_weights = []
for index, point in enumerate(points):
    baseline = 1 - smooth(.389, .410, point.z)
    influence = smooth(.374, .381, point.z) * (1 - smooth(.402, .412, point.z)) * (1 - smooth(.030, .040, abs(point.x)))
    lower = baseline * (1 - influence) + lower_labels.get(index, baseline) * influence
    weight = lower * smooth(.325, .365, point.z) * (1 - smooth(.050, .087, abs(point.x))) * smooth(.025, .12, -point.y)
    jaw_weights.append(weight)

adjacency = [set() for _ in points]
for edge in body.data.edges:
    first, second = edge.vertices
    adjacency[first].add(second)
    adjacency[second].add(first)
for _ in range(6):
    previous = jaw_weights[:]
    for index, connected in enumerate(adjacency):
        if connected and .365 < points[index].z < .425:
            jaw_weights[index] = previous[index] * .5 + sum(previous[neighbor] for neighbor in connected) / len(connected) * .5

corner_arc, _ = lip_loop(body.data)
corner_indices = [corner_arc[0], corner_arc[-1]]
corner_weights_before = [jaw_weights[index] for index in corner_indices]
for index, point in enumerate(points):
    distance = min((point - points[corner]).length for corner in corner_indices)
    support = math.exp(-((distance / .006) ** 4))
    jaw_weights[index] = jaw_weights[index] * (1 - support) + .3 * support

bpy.ops.object.select_all(action='DESELECT')
armature = bpy.data.armatures.new('ArticulationSkeleton')
rig = bpy.data.objects.new('ArticulationRig', armature)
scene.collection.objects.link(rig)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
head = armature.edit_bones.new('Head')
head.head = (0, 0, .35)
head.tail = (0, 0, .45)
pivot = Vector((0, -.075, .430))
jaw = armature.edit_bones.new('Jaw')
jaw.head = pivot
jaw.tail = pivot + Vector((0, 0, .03))
jaw.parent = head
bpy.ops.object.mode_set(mode='OBJECT')
rig.show_in_front = True
rig.pose.bones['Jaw'].rotation_mode = 'XYZ'


def bind(obj, weights):
    obj.vertex_groups.clear()
    head_group = obj.vertex_groups.new(name='Head')
    jaw_group = obj.vertex_groups.new(name='Jaw')
    for index, weight in enumerate(weights):
        if weight < 1:
            head_group.add([index], 1 - weight, 'REPLACE')
        if weight > 0:
            jaw_group.add([index], weight, 'REPLACE')
    modifier = obj.modifiers.new('Portable jaw skinning', 'ARMATURE')
    modifier.object = rig
    modifier.use_deform_preserve_volume = False


bind(body, jaw_weights)
bind(upper_teeth, [0] * len(upper_teeth.data.vertices))
bind(lower_teeth, [1] * len(lower_teeth.data.vertices))
bind(tongue, [1] * len(tongue.data.vertices))


def skin_matrix(weight, angle):
    rotation = Matrix.Rotation(angle, 4, 'X')
    transform = Matrix.Translation(pivot) @ rotation @ Matrix.Translation(-pivot)
    return Matrix(tuple(tuple((1 - weight) * (1 if row == column else 0) + weight * transform[row][column] for column in range(4)) for row in range(4)))


def lip_falloff(point):
    return math.exp(-((point.x / .032) ** 4) - (((point.z - .3915) / .0085) ** 4)) * smooth(.138, .155, -point.y)


upper_rim, lower_rim, gum_anchors = build_lip_surfaces(body, points, adjacency, jaw_weights, skin_matrix)
contact_pairs = [(upper_rim[0], lower_rim[0]), (upper_rim[-1], lower_rim[-1])]

for name in ['LipStretch', 'UpperLipRaise', 'LowerLipDepress', 'Smile']:
    shape = body.shape_key_add(name=name)
    for index, point in enumerate(points):
        mouth = lip_falloff(point)
        lower = lower_labels.get(index, 1 - smooth(.390, .394, point.z))
        if name == 'LipStretch':
            shape.data[index].co += Vector((point.x * .16, .0008, 0)) * mouth
        elif name == 'UpperLipRaise':
            shape.data[index].co.z += .003 * mouth * (1 - lower)
        elif name == 'LowerLipDepress':
            shape.data[index].co.z -= .003 * mouth * lower
        else:
            corner = math.exp(-(((abs(point.x) - .025) / .012) ** 2) - (((point.z - .392) / .012) ** 2)) * smooth(.12, .15, -point.y)
            shape.data[index].co += Vector((math.copysign(.002, point.x), 0, .003)) * corner

body['articulation_status'] = 'Technical diagnostic; seeded shapes require sculpt review, not anatomical certification.'
rig['jaw_angle_limit'] = .18
rig['lip_seal_knots'] = [0., .09, .18]
for name in ['jaw', 'seal', 'pucker', 'stretch', 'upper', 'lower', 'smile', 'tongueLift', 'tongueRetract']:
    rig[name] = 0.
    rig.id_properties_ui(name).update(min=0., max=1., soft_min=0., soft_max=1.)


def driver(curve, expression, properties):
    curve.driver.type = 'SCRIPTED'
    curve.driver.expression = expression
    for name in properties:
        variable = curve.driver.variables.new()
        variable.name = name
        variable.targets[0].id = rig
        variable.targets[0].data_path = '["' + name + '"]'


driver(rig.pose.bones['Jaw'].driver_add('rotation_euler', 0), 'jaw * 0.18', ['jaw'])
for shape, control in [('TongueTipLift', 'tongueLift'), ('TongueRetract', 'tongueRetract')]:
    driver(tongue.data.shape_keys.key_blocks[shape].driver_add('value'), control, [control])
for name, expression, properties in [
    ('LipSeal_0', 'seal * max(0, 1 - jaw * 2)', ['seal', 'jaw']),
    ('LipSeal_1', 'seal * (1 - abs(jaw * 2 - 1))', ['seal', 'jaw']),
    ('LipSeal_2', 'seal * max(0, jaw * 2 - 1)', ['seal', 'jaw']),
    ('LipSealSmile_0', 'seal * smile * max(0, 1 - jaw * 2)', ['seal', 'smile', 'jaw']),
    ('LipSealSmile_1', 'seal * smile * (1 - abs(jaw * 2 - 1))', ['seal', 'smile', 'jaw']),
    ('LipSealSmile_2', 'seal * smile * max(0, jaw * 2 - 1)', ['seal', 'smile', 'jaw']),
    ('LipPucker', 'pucker * (1 - seal) * max(0, 1 - jaw * 2)', ['pucker', 'seal', 'jaw']),
    ('LipPucker_1', 'pucker * (1 - seal) * (1 - abs(jaw * 2 - 1))', ['pucker', 'seal', 'jaw']),
    ('LipPucker_2', 'pucker * (1 - seal) * max(0, jaw * 2 - 1)', ['pucker', 'seal', 'jaw']),
    ('LipStretch', 'stretch * (1 - seal)', ['stretch', 'seal']),
    ('UpperLipRaise', 'upper * (1 - seal)', ['upper', 'seal']), ('LowerLipDepress', 'lower * (1 - seal)', ['lower', 'seal']),
    ('Smile', 'smile * (1 - seal)', ['smile', 'seal']),
]:
    driver(body.data.shape_keys.key_blocks[name].driver_add('value'), expression, properties)
bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    obj.select_set(obj.type in {'MESH', 'ARMATURE'} or obj.name == 'Character')
posterior_gum_fit = fit_posterior_gingiva(upper_teeth, body, lower_teeth, tongue, rig, scene)
eyelids = add_eyelid_shapes(body, [bpy.data.objects['Eye_L'], bpy.data.objects['Eye_R']])
occlusion = bake_cavity_occlusion([body, upper_teeth, lower_teeth, tongue], rig, scene)
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / 'articulation.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUTPUT / 'articulation.glb'), export_format='GLB', use_selection=True, export_animations=False, export_morph=True, export_skins=True, export_yup=True)
upper_center = min(upper_rim, key=lambda index: abs(points[index].x))
report = {
    'status': 'diagnostic-not-approved',
    'eyelids': eyelids,
    'jaw_pivot_blender_metres': list(pivot),
    'jaw_limit_radians': .18,
    'corner_binding': {
        'jaw_weights_before': corner_weights_before,
        'jaw_weights_after': [jaw_weights[index] for index in corner_indices],
        'support_radius_m': .006,
        'method': 'Smooth quartic-exponential transition to the closure target jaw influence.',
    },
    'dental_fit': dental_fit,
    'dental_materials': dental_materials,
    'tongue_fit': tongue_fit,
    'tongue_gum_fit': tongue_gum_fit,
    'posterior_gum_fit': posterior_gum_fit,
    'tongue_articulation': tongue_articulation,
    'gum_attachment_constraints': {
        'vertices': len(gum_anchors),
        'maximum_corrective_displacement_mm': max((shape.data[index].co - points[index]).length * 1000 for shape in body.data.shape_keys.key_blocks if shape.name.startswith(('LipSeal', 'LipPucker')) for index in gum_anchors),
        'method': 'Keep inward-facing superior/inferior vestibular tissue fixed relative to its jaw skinning during lip corrections.',
    },
    'cavity_occlusion': occlusion,
    'contact_pairs': contact_pairs,
    'lip_rim_arcs': {'upper': upper_rim, 'lower': lower_rim},
    'lip_surface_method': 'Continuous quad rim constraints with distance-weighted displacement propagation',
    'rounding_profile': {
        'width_ratio': .52,
        'full_jaw_width_ratio': .70,
        'upper_central_projection_mm': (points[upper_center].y - body.data.shape_keys.key_blocks['LipPucker'].data[upper_center].co.y) * 1000,
        'maximum_rim_projection_mm': max((points[index].y - body.data.shape_keys.key_blocks['LipPucker'].data[index].co.y) * 1000 for index in set(upper_rim + lower_rim)),
        'lower_aperture_larger_than_upper': True,
    },
    'shape_names': [shape.name for shape in body.data.shape_keys.key_blocks][1:],
    'meshes': {obj.name: len(obj.data.vertices) for obj in [body, upper_teeth, lower_teeth, tongue]},
    'limitations': ['Not the HY3D identity; existing topology is a diagnostic fixture.', 'No muscle simulation or collision solver.', 'Lip shapes are seeded corrections requiring artist review.', 'No validated speech, eyelid or expression performance.'],
}
contact_checks = []
closed_smile_checks = []
for angle in [0, .0225, .045, .0675, .09, .1125, .135, .1575, .18]:
    position = angle / .09
    shape_weights = [max(0, 1 - position), 1 - abs(position - 1), max(0, position - 1)]
    posed = {}
    for index in set(upper_rim + lower_rim):
        point = points[index].copy()
        for step, weight in enumerate(shape_weights):
            point += (body.data.shape_keys.key_blocks['LipSeal_' + str(step)].data[index].co - points[index]) * weight
        posed[index] = skin_matrix(jaw_weights[index], angle) @ point
    check = edge_contact_checks(upper_rim, lower_rim, posed)
    check['jaw_radians'] = angle
    check['maximum_sampled_gap_mm'] = check['maximum_edge_gap_mm']
    contact_checks.append(check)
    for index in posed:
        offset = sum(((body.data.shape_keys.key_blocks['LipSealSmile_' + str(step)].data[index].co - points[index]) * weight for step, weight in enumerate(shape_weights)), Vector())
        posed[index] += skin_matrix(jaw_weights[index], angle).to_3x3() @ offset
    smile_check = edge_contact_checks(upper_rim, lower_rim, posed)
    smile_check['jaw_radians'] = angle
    closed_smile_checks.append(smile_check)
report['contact_checks'] = contact_checks
report['closed_smile_contact_checks'] = closed_smile_checks
report['contact_check_note'] = '200 between-vertex samples on the complete upper/lower rim polylines, at nine jaw angles. Measures interpolation between constrained vertices, NOT full lip-surface intersection, thickness or anatomical quality.'
report['sampled_contact_gate_passed'] = all(check['maximum_edge_gap_mm'] < .1 for check in contact_checks + closed_smile_checks)
report['visual_approval'] = False
report['visual_findings'] = ['Full-cavity occlusion removes the bright pink rear-wall panel.', 'Corner hooks are removed in the reviewed front-view seal. Differential rim motion reduces lower-lip rolling in the full-jaw pucker; the contour remains angular and stylized.', 'Static cavity occlusion is not dynamic lighting or contact validation.', 'Experimental prerecorded playback only; not approved for live or production speech.']
(OUTPUT / 'rig.json').write_text(json.dumps(report, indent=2))
print('ARTICULATION_BUILT', json.dumps(report), flush=True)
