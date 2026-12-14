"""Experimental face/body assembly with a rest-fitted, independently skinned neck seam."""
from pathlib import Path
import hashlib
import json
import math
import struct
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from combined_skin import finish_combined_skin
from combined_weld import weld_character
from combined_expressions import add_brow_shapes
from hand_web_weights import blend_hand_web_weights
from hand_joint_weights import blend_finger_joint_weights
OUTPUT = ROOT / 'output/combined-lab'
OUTPUT.mkdir(exist_ok=True)
body_path = ROOT / 'output/body-lab/body-lab.blend'
face_path = ROOT / 'output/articulation/articulation.blend'
bpy.ops.wm.open_mainfile(filepath=str(body_path))
body = bpy.data.objects['Body_Mannequin']
rig = bpy.data.objects['BodyRig']
with bpy.data.libraries.load(str(face_path), link=False) as (available, requested):
    requested.objects = [name for name in available.objects if name in [
        'ArticulationRig', 'Aster_Bust', 'Character', 'UpperDentalArch', 'LowerDentalArch',
        'Tongue', 'Eye_L', 'Eye_R', 'Eyebrows']]
face_objects = requested.objects
for obj in face_objects:
    bpy.context.collection.objects.link(obj)
face = bpy.data.objects['Aster_Bust']
reference_face = face.data.copy()
for polygon in face.data.polygons:
    if face.data.materials[polygon.material_index].name.startswith('Graphite technical fabric'):
        polygon.material_index = 0
face_rig = bpy.data.objects['ArticulationRig']
face_rig.data.bones['Head'].name = 'FaceAnchor'
for obj in face_objects:
    if obj.type == 'MESH' and obj.vertex_groups.get('Head'):
        obj.vertex_groups['Head'].name = 'FaceAnchor'

source = []
source_uvs = []
source_faces = []
body_indices = set()
group = ''
for line in (ROOT / 'source/base.obj').read_text().splitlines():
    fields = line.split()
    if not fields:
        continue
    if fields[0] == 'v':
        source.append(Vector(tuple(map(float, fields[1:4]))))
    elif fields[0] == 'vt':
        source_uvs.append(tuple(map(float, fields[1:3])))
    elif fields[0] == 'g':
        group = fields[1]
    elif fields[0] == 'f' and group == 'body':
        body_indices.update(int(field.split('/')[0]) - 1 for field in fields[1:])
        source_faces.append([tuple(int(value) - 1 for value in field.split('/')[:2]) for field in fields[1:]])
for filename in ['face.target', 'body.target']:
    for line in (ROOT / 'source' / filename).read_text().splitlines():
        fields = line.split()
        if len(fields) == 4 and not fields[0].startswith('#'):
            source[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
offset = .36 - min(source[index].y * .1 for index in body_indices)
face_cut = .315
body_cut = face_cut + offset

def cut_mesh(obj, height, remove_above):
    editable = bmesh.new()
    editable.from_mesh(obj.data)
    bmesh.ops.bisect_plane(editable, geom=list(editable.verts) + list(editable.edges) + list(editable.faces),
                           plane_co=(0, 0, height), plane_no=(0, 0, 1), dist=.000001,
                           clear_outer=remove_above, clear_inner=not remove_above)
    editable.to_mesh(obj.data)
    editable.free()
    obj.data.update()
    return [vertex for vertex in obj.data.vertices if abs(vertex.co.z - height) < .00001]

body_ring = cut_mesh(body, body_cut, True)
face_ring = cut_mesh(face, face_cut, False)
if len(body_ring) < 8 or len(face_ring) < 8:
    raise RuntimeError('Neck boundary extraction failed')
center = sum((vertex.co for vertex in body_ring), Vector()) / len(body_ring)
ring = sorted(body_ring, key=lambda vertex: math.atan2(vertex.co.y - center.y, vertex.co.x - center.x))
angles = [math.atan2(vertex.co.y - center.y, vertex.co.x - center.x) for vertex in ring]

def projected(point):
    angle = math.atan2(point.y - center.y, point.x - center.x)
    for index, start in enumerate(angles):
        end = angles[(index + 1) % len(angles)] + (math.tau if index == len(angles) - 1 else 0)
        sample = angle + (math.tau if angle < angles[0] else 0)
        if start <= sample <= end:
            first = ring[index].co
            second = ring[(index + 1) % len(ring)].co
            direction = Vector((math.cos(angle), math.sin(angle), 0))
            edge = second - first
            relative = first - center
            denominator = edge.x * direction.y - edge.y * direction.x
            fraction = -(relative.x * direction.y - relative.y * direction.x) / denominator
            return first.lerp(second, max(0, min(1, fraction)))
    raise RuntimeError('Neck contour projection failed')

face_center = Vector((center.x, center.y, face_cut))
face_contour = sorted((vertex.co.copy() for vertex in face_ring),
                      key=lambda point: math.atan2(point.y - center.y, point.x - center.x))
face_angles = [math.atan2(point.y - center.y, point.x - center.x) for point in face_contour]

def contour_displacement(point):
    angle = math.atan2(point.y - center.y, point.x - center.x)
    sample = angle + (math.tau if angle < face_angles[0] else 0)
    direction = Vector((math.cos(angle), math.sin(angle), 0))
    for index, start in enumerate(face_angles):
        end = face_angles[(index + 1) % len(face_angles)] + (math.tau if index == len(face_angles) - 1 else 0)
        if start <= sample <= end:
            first = face_contour[index]
            edge = face_contour[(index + 1) % len(face_contour)] - first
            relative = first - face_center
            denominator = edge.x * direction.y - edge.y * direction.x
            fraction = -(relative.x * direction.y - relative.y * direction.x) / denominator
            original = first + edge * max(0, min(1, fraction))
            target = projected(original)
            return Vector((target.x - original.x, target.y - original.y, 0))
    raise RuntimeError('Original neck contour projection failed')

fit_band = .025
maximum_fit = 0
for vertex in face.data.vertices:
    distance = vertex.co.z - face_cut
    if distance >= fit_band:
        continue
    weight = max(0, 1 - distance / fit_band)
    weight = weight * weight * (3 - 2 * weight)
    delta = contour_displacement(vertex.co) * weight
    maximum_fit = max(maximum_fit, delta.length)
    for shape in face.data.shape_keys.key_blocks:
        shape.data[vertex.index].co += delta
    vertex.co += delta
for vertex in body.data.vertices:
    distance = body_cut - vertex.co.z
    if distance >= .02:
        continue
    amount = max(0, 1 - distance / .02)
    amount = amount * amount * (3 - 2 * amount)
    groups = [(group.group, group.weight) for group in vertex.groups]
    for index, weight in groups:
        body.vertex_groups[index].add([vertex.index], weight * (1 - amount), 'REPLACE')
    body.vertex_groups['Neck'].add([vertex.index], amount, 'ADD')

mount = bpy.data.objects.new('FaceMount', None)
bpy.context.collection.objects.link(mount)
mount.parent = rig
mount.parent_type = 'BONE'
mount.parent_bone = 'Neck'
bpy.context.view_layer.update()
mount.matrix_world = Matrix.Translation((0, 0, offset))
for obj in face_objects:
    if obj.parent is None:
        obj.parent = mount
        obj.matrix_parent_inverse = Matrix.Identity(4)
hair_path = ROOT / 'output/appearance/short01.blend'
with bpy.data.libraries.load(str(hair_path), link=False) as (available, requested):
    requested.objects = ['Hair_short01']
hair = requested.objects[0]
bpy.context.collection.objects.link(hair)
hair.parent = mount
hair.matrix_parent_inverse = Matrix.Identity(4)
skin = finish_combined_skin(body, face, reference_face, source, source_uvs, source_faces, offset, face_cut)
bpy.context.view_layer.update()
shapes = [shape.name for shape in face.data.shape_keys.key_blocks]
if not all(name in shapes for name in ['LipSeal_0', 'LipSeal_1', 'Blink_4']):
    raise RuntimeError('Face shapes were lost during assembly')
ring_counts = (len(body_ring), len(face_ring))
weld = weld_character(body, face, rig, face_rig, face_objects, offset, body_cut)
hand_weights = blend_hand_web_weights(face)
joint_weights = blend_finger_joint_weights(face)
bpy.context.view_layer.update()
expressions = add_brow_shapes(face, bpy.data.objects['Eyebrows'])
shapes = [shape.name for shape in face.data.shape_keys.key_blocks]
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / 'combined-lab.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUTPUT / 'combined-lab.glb'), export_format='GLB',
                          export_animation_mode='ACTIONS', export_animations=True)
asset_path = OUTPUT / 'combined-lab.glb'
data = asset_path.read_bytes()
length = struct.unpack_from('<I', data, 12)[0]
gltf = json.loads(data[20:20 + length])
hair_node = next(node for node in gltf['nodes'] if node.get('name') == 'Hair_short01')
for primitive in gltf['meshes'][hair_node['mesh']]['primitives']:
    gltf['materials'][primitive['material']].update(alphaMode='MASK', alphaCutoff=.35, doubleSided=True)
encoded = json.dumps(gltf, separators=(',', ':')).encode()
encoded += b' ' * ((-len(encoded)) % 4)
binary = data[20 + length:]
asset_path.write_bytes(struct.pack('<4sII', b'glTF', 2, 20 + len(encoded) + len(binary)) +
                       struct.pack('<I4s', len(encoded), b'JSON') + encoded + binary)
report = {
    'sha256': hashlib.sha256((OUTPUT / 'combined-lab.glb').read_bytes()).hexdigest(),
    'sources': {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in [body_path, face_path, hair_path]},
    'offsetMeters': offset, 'bodyCutMeters': body_cut, 'faceCutMeters': face_cut,
    'bodyRingVertices': ring_counts[0], 'faceRingVertices': ring_counts[1],
    'maximumNeckFitMeters': maximum_fit, 'faceShapes': shapes,
    'neckFitBandMeters': fit_band, 'neckFitMethod': 'tapered-boundary-displacement',
    'skin': skin,
    'weld': weld,
    'expressions': expressions,
    'handWebWeights': hand_weights,
    'handJointWeights': joint_weights,
    'limitations': ['Welded neck still requires deformation and contact validation', 'Shared skin atlas and blended neck normals are not visual approval',
                    'Not covered by original face/body contact reports', 'Static hair, no cloth physics'],
}
(OUTPUT / 'combined-lab.json').write_text(json.dumps(report, indent=2))
print(json.dumps(report))
