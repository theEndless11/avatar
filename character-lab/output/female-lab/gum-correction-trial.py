import json
from pathlib import Path
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

root = Path(__file__).resolve().parents[2]
scope = {'__file__': str(root / 'audit_tongue_fit.py')}
exec((root / 'audit_tongue_fit.py').read_text().split("verify = '--verify'")[0], scope)
evaluate = scope['evaluate']
poses = dict(scope['poses'])
for jaw in [.1, .3, .5, .7, 1]:
    for lift in [0, .5, 1]:
        poses[f'jaw{jaw}_lift{lift}'] = (jaw, 0, .5, lift, .5)
originals = {}
weights = {}
for name, crown_faces in scope['crown_indices'].items():
    obj = bpy.data.objects[name]
    original = [vertex.co.copy() for vertex in obj.data.vertices]
    originals[name] = original
    crown_vertices = {index for face in obj.data.polygons if face.index in crown_faces for index in face.vertices}
    tree = BVHTree.FromPolygons(original, [list(face.vertices) for face in obj.data.polygons if face.index in crown_faces])
    weights[name] = []
    for index, point in enumerate(original):
        distance = tree.find_nearest(point)[3]
        amount = max(0., min(1., (distance - .001) / .003))
        amount = amount * amount * (3 - 2 * amount)
        weights[name].append(0. if index in crown_vertices else amount)
trials = []
for mode, displacement in [('vertical', value) for value in [0, .002, .004, .008]] + [(mode, value) for mode in ['lateral', 'posterior', 'diagonal'] for value in [.002, .004]] + [(mode, .004) for mode in ['diagonal_half', 'diagonal_double', 'anterior']]:
    for name, original in originals.items():
        obj = bpy.data.objects[name]
        direction = 1 if 'Upper' in name else -1
        for vertex, point, weight in zip(obj.data.vertices, original, weights[name]):
            vertex.co = point
            lateral = max(-1., min(1., point.x / .005))
            offset = {'vertical': Vector((0, 0, direction)), 'lateral': Vector((lateral, 0, 0)),
                      'posterior': Vector((0, 1, 0)), 'anterior': Vector((0, -1, 0)),
                      'diagonal_half': Vector((lateral, 0, direction * .5)).normalized(),
                      'diagonal_double': Vector((lateral, 0, direction * 2)).normalized(),
                      'diagonal': Vector((lateral, 0, direction)).normalized()}[mode]
            vertex.co += offset * displacement * weight
        obj.data.update()
    results = {label: evaluate(pose) for label, pose in poses.items()}
    trial = {'mode': mode, 'cap_mm': displacement * 1000, 'poses': results}
    trials.append(trial)
    print('TRIAL', mode, displacement * 1000, json.dumps({name: {'max_pairs': max(result[name]['all_pairs'] for result in results.values()), 'rest_pairs': results['rest'][name]['all_pairs'], 'open_pairs': results['open'][name]['all_pairs'], 'max_crown_pairs': max(result[name]['crown_pairs'] for result in results.values())} for name in originals}), flush=True)
report = {'method': 'Gum-only Z offset, upper positive/lower negative; crown vertices fixed; zero within 1mm of crown surface, smoothstep to full displacement at 4mm.', 'trials': trials, 'blend_sha256': scope['before']}
Path(__file__).with_suffix('.json').write_text(json.dumps(report, indent=2))
