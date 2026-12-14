"""Read-only lower-gum contact regression over exported runtime speech poses."""

import hashlib
import json
from pathlib import Path

import bpy
from mathutils.bvhtree import BVHTree


output = Path(__file__).resolve().parent / 'output/female-lab'
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
sequence = json.loads((output / 'mouth-sequence.json').read_text())
assert sequence['model_sha256'] == hashlib.sha256((output / 'female-lab.glb').read_bytes()).hexdigest()
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
rig.pose.bones['jaw'].rotation_mode = 'XYZ'
lower = bpy.data.objects['Female_LowerTeeth']
fitted = [vertex.co.copy() for vertex in lower.data.vertices]
unfitted = [item.vector.copy() for item in lower.data.attributes['gum_unfitted_position'].data]
faces = [set(face.vertices) for face in lower.data.polygons]


def snapshot(obj):
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    tree = BVHTree.FromPolygons([evaluated.matrix_world @ vertex.co for vertex in mesh.vertices],
                                [list(face.vertices) for face in mesh.polygons])
    evaluated.to_mesh_clear()
    return tree


failures = []
maximum_body = maximum_new_body = maximum_new_self = maximum_tongue = 0
for frame in sequence['frames']:
    for obj in [bpy.data.objects['Female_Surface'], bpy.data.objects['Female_Tongue']]:
        for shape in obj.data.shape_keys.key_blocks:
            shape.value = frame['shapes'].get(shape.name, 0)
    rig.pose.bones['jaw'].rotation_euler.x = .2 * frame['jaw']
    bpy.context.view_layer.update()
    body_tree = snapshot(bpy.data.objects['Female_Surface'])
    tongue_tree = snapshot(bpy.data.objects['Female_Tongue'])
    comparisons = []
    for points in [unfitted, fitted]:
        for vertex, point in zip(lower.data.vertices, points):
            vertex.co = point
        lower.data.update()
        bpy.context.view_layer.update()
        tree = snapshot(lower)
        comparisons.append((set(tree.overlap(body_tree)),
                            {(first, second) for first, second in tree.overlap(tree)
                             if first < second and not faces[first] & faces[second]},
                            len(tree.overlap(tongue_tree))))
    baseline, current = comparisons
    new_body, new_self = len(current[0] - baseline[0]), len(current[1] - baseline[1])
    maximum_body = max(maximum_body, len(current[0]))
    maximum_new_body = max(maximum_new_body, new_body)
    maximum_new_self = max(maximum_new_self, new_self)
    maximum_tongue = max(maximum_tongue, current[2])
    if new_body or new_self or current[2]:
        failures.append({'time': frame['time'], 'new_body': new_body, 'new_self': new_self, 'tongue': current[2]})
report = {'blend_sha256': before, 'model_sha256': sequence['model_sha256'], 'frames': len(sequence['frames']),
          'max_existing_body_pairs': maximum_body, 'max_new_body_pairs': maximum_new_body,
          'max_new_self_pairs': maximum_new_self, 'max_tongue_pairs': maximum_tongue,
          'max_displacement_metres': max((new - old).length for new, old in zip(fitted, unfitted)),
          'failed_frames': failures, 'unchanged': before == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
(output / 'gum-contact-validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
assert report['unchanged'] and not failures
