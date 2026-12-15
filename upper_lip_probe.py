"""Print upper-lip measurements without saving Blender data or reports."""
from pathlib import Path
import argparse
from array import array
import hashlib
import json
import math
import sys
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent / 'character-lab'
parser = argparse.ArgumentParser()
selection = parser.add_mutually_exclusive_group()
selection.add_argument('--current', action='store_true')
selection.add_argument('--blend', type=Path)
options = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
asset = ROOT / 'output/upper-lip-baseline/female-lab.blend'
if options.blend is not None:
    asset = options.blend.resolve()
elif options.current or not asset.exists():
    asset = ROOT / 'output/female-lab/female-lab.blend'
before = hashlib.sha256(asset.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(asset))
body = bpy.data.objects['Female_Surface']
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
vertices = []
used = set()
group = ''
for line in (ROOT / 'source/base.obj').read_text().splitlines():
    fields = line.split()
    if not fields:
        continue
    if fields[0] == 'v':
        vertices.append(Vector(tuple(map(float, fields[1:4]))))
    elif fields[0] == 'g':
        group = fields[1]
    elif fields[0] == 'f' and group == 'body':
        used.update(int(item.split('/')[0]) - 1 for item in fields[1:])
for line in (ROOT / 'source/female/female.target').read_text().splitlines():
    fields = line.split()
    if len(fields) == 4 and not fields[0].startswith('#'):
        vertices[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
used = sorted(used)
remap = {original: index for index, original in enumerate(used)}
definitions = json.loads((ROOT / 'source/female/rig.default.json').read_text())
weights = json.loads((ROOT / 'source/female/default_weights.mhw').read_text())['weights']
authored = {}
for name, entries in weights.items():
    for original, weight in entries:
        if weight > 0:
            authored.setdefault(original, {})[name] = weight
keys = body.data.shape_keys.key_blocks
scale = 1.67 / (max(vertices[index].y for index in used) - min(vertices[index].y for index in used))
print('ASSET', str(asset), before)
print('SCALE', scale)
print('LANDMARKS', json.dumps({name: definition['tail'] for name, definition in definitions.items() if name.startswith('oris')}))
samples = [original for original in used if abs(vertices[original].x) < .001 and 6.18 < vertices[original].y < 6.41 and vertices[original].z > 1.20]
samples.extend(definitions[name]['tail']['vertex_index'] for name in ['oris03.L', 'oris04.L'])
for original in sorted(samples, key=lambda item: vertices[item].y, reverse=True):
    index = remap[original]
    print('CENTER', json.dumps({'id': original, 'source': list(vertices[original]), 'oris': {name: weight for name, weight in authored[original].items() if name.startswith('oris')}, 'delta_mm': {name: [round(value * 1000, 4) for value in keys[name].data[index].co - keys['Basis'].data[index].co] for name in ['UpperLipRaise', 'UpperInnerLip', 'LipSeal']}}))
for name in ['UpperLipRaise', 'UpperInnerLip']:
    deltas = [(keys[name].data[index].co - keys['Basis'].data[index].co).length * 1000 for index in range(len(used))]
    peak = max(range(len(used)), key=lambda index: deltas[index])
    print('PEAK', name, used[peak], deltas[peak], 'vertices_over_0.01mm', sum(value > .01 for value in deltas))
sequence = json.loads((ROOT / 'output/female-lab/mouth-sequence.json').read_text())
print('PROVENANCE', json.dumps({'blend_matches_exposure': before == json.loads((ROOT / 'output/female-lab/labiodental-exposure.json').read_text())['blend_sha256'], 'sequence_model_matches': sequence['model_sha256'] == hashlib.sha256((ROOT / 'output/female-lab/female-lab.glb').read_bytes()).hexdigest(), 'inputs_match': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == digest for name, digest in sequence['input_sha256'].items()}}))
poses = {'seal': sequence['frames'][0], 'open': max(sequence['frames'], key=lambda frame: frame['jaw']), 'FV': max(sequence['frames'], key=lambda frame: frame['shapes'].get('LowerLipRoll', 0))}
poses = {'rest': {'time': None, 'jaw': 0, 'shapes': {}}, **poses}
color_vertices = [362, 455, 466, 467, 509, 468, 493, 494, 513, 495, 496]
for node in body.data.materials[0].node_tree.nodes:
    if node.type == 'TEX_IMAGE' and node.image:
        print('SKIN_MATERIAL', node.image.name, node.image.colorspace_settings.name, 'packed_matches_source', bool(node.image.packed_file) and hashlib.sha256(node.image.packed_file.data).hexdigest() == hashlib.sha256((ROOT / 'source/skin.png').read_bytes()).hexdigest())
skin_image = bpy.data.images.load(str(ROOT / 'source/skin.png'), check_existing=False)
skin_image.colorspace_settings.name = 'Non-Color'
width, image_height = skin_image.size
pixels = array('f', [0.0]) * len(skin_image.pixels)
skin_image.pixels.foreach_get(pixels)


def linear_channel(value):
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def sample_color(uv):
    horizontal = uv[0] * width - .5
    vertical = uv[1] * image_height - .5
    column, row = math.floor(horizontal), math.floor(vertical)
    horizontal_fraction, vertical_fraction = horizontal - column, vertical - row
    color = [0., 0., 0.]
    for column_offset, horizontal_weight in [(0, 1 - horizontal_fraction), (1, horizontal_fraction)]:
        for row_offset, vertical_weight in [(0, 1 - vertical_fraction), (1, vertical_fraction)]:
            start = (((row + row_offset) % image_height) * width + (column + column_offset) % width) * 4
            for channel in range(3):
                color[channel] += linear_channel(pixels[start + channel]) * horizontal_weight * vertical_weight
    return color


print('ALBEDO_METHOD', 'Source PNG loaded as Non-Color; explicit sRGB decode then bilinear interpolation in linear RGB', width, image_height)
for original in color_vertices:
    index = remap[original]
    coordinates = sorted({tuple(body.data.uv_layers.active.data[loop.index].uv) for loop in body.data.loops if loop.vertex_index == index})
    for uv in coordinates:
        color = sample_color(uv)
        print('ALBEDO', json.dumps({'id': original, 'source': list(vertices[original]), 'uv': list(uv), 'linear_rgb': color, 'linear_luminance': sum(channel * coefficient for channel, coefficient in zip(color, [.2126, .7152, .0722]))}))
print('CENTER_SPAN_REST_MM', (keys['Basis'].data[remap[5342]].co.z - keys['Basis'].data[remap[466]].co.z) * 1000)
upper = remap[definitions['oris05']['tail']['vertex_index']]
lower = remap[definitions['oris01']['tail']['vertex_index']]
for label, frame in poses.items():
    for key in keys:
        key.value = frame['shapes'].get(key.name, 0)
    rig.pose.bones['jaw'].rotation_mode = 'XYZ'
    rig.pose.bones['jaw'].rotation_euler.x = .2 * frame['jaw']
    bpy.context.view_layer.update()
    evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    normal_matrix = evaluated.matrix_world.to_3x3().inverted().transposed()
    if label in ['rest', 'open', 'FV']:
        print('NORMALS', label, json.dumps({str(original): [round(value, 5) for value in (normal_matrix @ mesh.vertices[remap[original]].normal).normalized()] for original in color_vertices}))
    print('POSE', label, json.dumps({'time': frame['time'], 'jaw': frame['jaw'], 'shapes': {name: frame['shapes'].get(name, 0) for name in ['UpperLipRaise', 'UpperInnerLip', 'LowerLipRoll', 'LipSeal']}, 'center_gap_mm': (mesh.vertices[upper].co - mesh.vertices[lower].co).length * 1000, 'center_span_5342_to_466_mm': (mesh.vertices[remap[5342]].co.z - mesh.vertices[upper].co.z) * 1000}))
    evaluated.to_mesh_clear()
assert before == hashlib.sha256(asset.read_bytes()).hexdigest()
print('BLEND_UNCHANGED', True)
