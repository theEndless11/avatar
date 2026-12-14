"""Measure hand edge distortion in the combined source rig without modifying it."""
from pathlib import Path
import hashlib
import json
import math
import sys
import bpy
from mathutils import Quaternion, Vector

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/combined-lab'
SOURCE = OUTPUT / 'combined-lab.blend'
bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
body = bpy.data.objects['Aster_Bust']
rig = bpy.data.objects['BodyRig']
repair = None
if '--trial-repair' in sys.argv:
    sys.path.insert(0, str(ROOT))
    from hand_web_weights import blend_hand_web_weights
    repair = blend_hand_web_weights(body)
if '--trial-joints' in sys.argv:
    sys.path.insert(0, str(ROOT))
    from hand_joint_weights import blend_finger_joint_weights
    repair = blend_finger_joint_weights(body)
if '--trial-palm' in sys.argv:
    sys.path.insert(0, str(ROOT))
    from hand_web_support import support_hand_webs
    repair = support_hand_webs(body)
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.rotation_mode = 'QUATERNION'
    bone.matrix_basis.identity()
if body.data.shape_keys:
    for shape in body.data.shape_keys.key_blocks:
        shape.value = 0


def coordinates():
    bpy.context.view_layer.update()
    evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    result = [vertex.co.copy() for vertex in mesh.vertices]
    evaluated.to_mesh_clear()
    assert len(result) == len(body.data.vertices)
    assert all(math.isfinite(value) for point in result for value in point)
    return result


rest = coordinates()
regions = {}
for side in ['l', 'r']:
    groups = {group.index for group in body.vertex_groups
              if group.name == f'Hand_{side}' or
              (group.name.startswith('Finger') and group.name.endswith('_' + side))}
    vertices = {vertex.index for vertex in body.data.vertices
                if sum(group.weight for group in vertex.groups if group.group in groups) > .5}
    edges = [(edge.index, *edge.vertices) for edge in body.data.edges
             if all(index in vertices for index in edge.vertices)]
    assert len(vertices) > 100 and edges
    regions[side] = (vertices, edges)

poses = {'open': [0, 0, 0, 0, 0], 'relaxed': [.08, .18, .22, .26, .3],
         'point': [.12, .02, .65, .65, .65], 'curl': [.2, .65, .65, .65, .65]}
samples = []
for name, curls in poses.items():
    for side in ['l', 'r']:
        thumb = rig.data.bones[f'Finger1_1_{side}']
        forward = (rig.data.bones[f'Finger1_2_{side}'].head_local - thumb.head_local).normalized()
        inward = (rig.data.bones[f'Finger3_1_{side}'].head_local - thumb.head_local).normalized()
        opposition = forward.cross(inward).normalized()
        opposition = thumb.matrix_local.to_quaternion().inverted() @ opposition
        for finger in range(1, 6):
            factors = [.35, 1, .8] if finger == 1 else [.8, 1.2, .75]
            limits = [.15, .35, .3] if finger == 1 else [.65, .9, .6]
            for segment in range(1, 4):
                angle = min(limits[segment - 1], curls[finger - 1] * factors[segment - 1])
                rotation = Quaternion(Vector((1, 0, 0)), -angle)
                if finger == 1 and segment == 1:
                    amount = {'open': 0, 'relaxed': .06, 'point': .15, 'curl': .25}[name]
                    rotation = Quaternion(opposition, amount) @ rotation
                rig.pose.bones[f'Finger{finger}_{segment}_{side}'].rotation_quaternion = rotation
    posed = coordinates()
    for side, (vertices, edges) in regions.items():
        measurements = []
        for index, first, second in edges:
            length = (rest[first] - rest[second]).length
            if length < .0001:
                continue
            ratio = (posed[first] - posed[second]).length / length
            measurements.append({'edge': index, 'vertices': [first, second], 'ratio': ratio,
                                 'restLengthMeters': length})
        ratios = sorted(item['ratio'] for item in measurements)
        samples.append({'pose': name, 'side': side, 'vertices': len(vertices), 'edges': len(ratios),
                        'minimumRatio': ratios[0], 'maximumRatio': ratios[-1],
                        'edgesBelowHalfLength': sum(value < .5 for value in ratios),
                        'edgesAboveOneAndHalfLength': sum(value > 1.5 for value in ratios),
                        'worstEdges': sorted(measurements, key=lambda item: abs(math.log(max(item['ratio'], 1e-12))), reverse=True)[:12]})
        for edge in samples[-1]['worstEdges']:
            edge['endpointWeights'] = [{body.vertex_groups[group.group].name: group.weight
                                       for group in body.data.vertices[index].groups if group.weight > 1e-6}
                                      for index in edge['vertices']]

result = {'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
          'trialRepair': repair,
          'samples': samples,
          'limitations': ['Source Blender skinning, not exported browser vertex evaluation',
                          'Manual static poses only; no collision or anatomical certification',
                          'Edge ratios are diagnostic flags, not acceptance thresholds']}
filename = 'hand-deformation-trial.json' if repair else 'hand-deformation.json'
if '--trial-joints' in sys.argv:
    filename = 'hand-deformation-joints-trial.json'
if '--trial-palm' in sys.argv:
    filename = 'hand-deformation-palm-trial.json'
(OUTPUT / filename).write_text(json.dumps(result, indent=2) + '\n')
for sample in samples:
    print(f"{sample['pose']} {sample['side']}: edge ratios {sample['minimumRatio']:.3f}..{sample['maximumRatio']:.3f}; "
          f"compressed={sample['edgesBelowHalfLength']}, stretched={sample['edgesAboveOneAndHalfLength']}")
