"""Read-only tongue-fit sweep against the saved female Blender rig."""

import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils.bvhtree import BVHTree


OUTPUT = Path(__file__).resolve().parent / 'output/female-lab'
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
body = bpy.data.objects['Female_Surface']
tongue = bpy.data.objects['Female_Tongue']
original = [[point.co.copy() for point in shape.data] for shape in tongue.data.shape_keys.key_blocks]
poses = {
    'rest': (0, 0, 0, 0, 0),
    'closed': (0, 1, 0, 0, 0),
    'vowel': (.65, 0, 0, 0, 0),
    'open': (1, 0, 0, 0, 0),
    'rounded': (.35, 0, .85, 0, 0),
    'tip': (.5, 0, 0, .85, 0),
    'retracted': (.25, 0, .3, .25, .45),
}


def crown_faces(obj):
    neighbors = [set() for vertex in obj.data.vertices]
    for edge in obj.data.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    remaining = set(range(len(neighbors)))
    crowns = set()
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
    if not crowns:
        raise ValueError('Source tooth topology no longer matches crown classification')
    return {face.index for face in obj.data.polygons if face.vertices[0] in crowns}


crown_indices = {name: crown_faces(bpy.data.objects[name]) for name in ['Female_UpperTeeth', 'Female_LowerTeeth']}


def evaluate(pose, runtime=None):
    jaw, seal, pucker, lift, retract = pose
    for obj in [body, tongue]:
        for shape in obj.data.shape_keys.key_blocks:
            shape.value = 0
    for name, value in {'LipSeal': seal, 'LipPucker': pucker,
                        'UpperLipRaise': jaw * (1 - seal) * (1 - .5 * pucker),
                        'UpperInnerLip': jaw * (1 - seal) * (1 - .5 * pucker)}.items():
        body.data.shape_keys.key_blocks[name].value = value
    for name, value in {'TongueLift': lift, 'TongueRetract': retract,
                        'TongueLower': jaw * (1 - seal) * (1 - lift)}.items():
        tongue.data.shape_keys.key_blocks[name].value = value
    rig.pose.bones['jaw'].rotation_mode = 'XYZ'
    rig.pose.bones['jaw'].rotation_euler.x = .2 * jaw * (1 - seal)
    if runtime:
        for obj in [body, tongue]:
            for shape in obj.data.shape_keys.key_blocks:
                shape.value = runtime['shapes'].get(shape.name, 0)
        rig.pose.bones['jaw'].rotation_euler.x = .2 * runtime['jaw']
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    trees = {}
    tongue_polygons = None
    for name in ['Female_Tongue', 'Female_UpperTeeth', 'Female_LowerTeeth']:
        obj = bpy.data.objects[name].evaluated_get(graph)
        mesh = obj.to_mesh()
        points = [obj.matrix_world @ vertex.co for vertex in mesh.vertices]
        trees[name] = BVHTree.FromPolygons(points, [list(polygon.vertices) for polygon in mesh.polygons])
        if name == 'Female_Tongue':
            tongue_polygons = [set(polygon.vertices) for polygon in mesh.polygons]
        obj.to_mesh_clear()
    result = {}
    for name, crowns in crown_indices.items():
        pairs = trees['Female_Tongue'].overlap(trees[name])
        result[name] = {'all_pairs': len(pairs), 'crown_pairs': sum(second in crowns for first, second in pairs)}
    result['nonadjacent_self_pairs'] = sum(first < second and not (tongue_polygons[first] & tongue_polygons[second])
                                          for first, second in trees['Female_Tongue'].overlap(trees['Female_Tongue']))
    return result


verify = '--verify' in sys.argv
if verify:
    for index, jaw in enumerate([.1, .3, .5, .7, 1]):
        for lift in [0, .5, 1]:
            poses[f'combination_{index}_{lift}'] = (jaw, 0, .5, lift, .5)
results = []
candidates = [(1, 0)] if verify else [(1, 0), (.9, 0), (.85, 0), (.9, .002), (.85, .002), (.9, .004), (.85, .004)]
for width, retraction in candidates:
    for shape, points in zip(tongue.data.shape_keys.key_blocks, original):
        for point, basis in zip(shape.data, points):
            point.co = basis
            point.co.x *= width
            amount = max(0., min(1., (-basis.y - .055) / .035))
            point.co.y += retraction * amount * amount * (3 - 2 * amount)
    results.append({'width_scale': width, 'retraction_mm': retraction * 1000, 'poses': {name: evaluate(pose) for name, pose in poses.items()},
                    'max_shift_mm': max(abs(point.x * (1 - width)) * 1000 for point in original[0])})
report = {'method': 'BVH overlapping face pairs, not penetration depth or anatomical validation',
          'built_fit': {name: tongue.get(name) for name in ['fit_width_scale', 'fit_retraction_metres', 'surface_groove_metres', 'surface_max_displacement_metres']},
          'blend_sha256': before, 'results': results,
          'unchanged': before == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
if verify:
    sequence = json.loads((OUTPUT / 'mouth-sequence.json').read_text())
    assert sequence['model_sha256'] == hashlib.sha256((OUTPUT / 'female-lab.glb').read_bytes()).hexdigest(), 'Stale speech sequence'
    sampled = [evaluate((0, 0, 0, 0, 0), frame) for frame in sequence['frames']]
    failures = [sequence['frames'][index]['time'] for index, result in enumerate(sampled)
                if result['nonadjacent_self_pairs'] or any(result[name]['crown_pairs'] for name in crown_indices)]
    report['speech_sequence'] = {'frames': len(sampled), 'fps': sequence['fps'], 'failed_times': failures,
                                 'input_sha256': sequence['input_sha256'],
                                 'model_sha256': sequence['model_sha256'],
                                 'max_gum_pairs': {name: max(result[name]['all_pairs'] - result[name]['crown_pairs'] for result in sampled)
                                                   for name in crown_indices}}
(OUTPUT / ('tongue-fit-validation.json' if verify else 'tongue-fit-audit.json')).write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
if verify:
    assert report['unchanged']
    assert not report['speech_sequence']['failed_times'], report['speech_sequence']['failed_times']
    for name, result in results[0]['poses'].items():
        assert all(result[teeth]['crown_pairs'] == 0 for teeth in crown_indices), name
        assert result['nonadjacent_self_pairs'] == 0, name
