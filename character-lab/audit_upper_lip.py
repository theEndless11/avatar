"""Compare revised upper-lip geometry with a saved pre-change template, without saving the scene."""
import hashlib
import json
from pathlib import Path
import runpy

import bpy

root = Path(__file__).resolve().parent
output = root / 'output/female-lab'
source = Path(bpy.data.filepath)
before = hashlib.sha256(source.read_bytes()).hexdigest()
baseline = root / 'output/upper-lip-baseline/female-lab.blend'
body = bpy.data.objects['Female_Surface']
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
rig.pose.bones['jaw'].rotation_mode = 'XYZ'
snapshot = runpy.run_path(str(root / 'audit_mouth_visibility.py'))['snapshot']
with bpy.data.libraries.load(str(baseline), link=False) as (available, loaded):
    loaded.meshes = [body.data.name]
old_mesh = loaded.meshes[0]
assert old_mesh and len(old_mesh.vertices) == len(body.data.vertices)
keys = body.data.shape_keys.key_blocks
old_keys = old_mesh.shape_keys.key_blocks
names = ['UpperLipRaise', 'UpperInnerLip']
for name in [key.name for key in keys if key.name not in names]:
    assert all((point.co - old_keys[name].data[index].co).length < 1e-7 for index, point in enumerate(keys[name].data)), name
revised = {name: [point.co.copy() for point in keys[name].data] for name in names}
changed = {index for name in names for index, point in enumerate(revised[name]) if (point - old_keys[name].data[index].co).length > 1e-7}
assert changed
sequence = json.loads((output / 'mouth-sequence.json').read_text())
assert sequence['model_sha256'] == hashlib.sha256((output / 'female-lab.glb').read_bytes()).hexdigest()
frames = list(sequence['frames'])
for jaw in [0, .35, .8, 1]:
    for smile in [0, .6]:
        for pucker in [0, .85]:
            frames.append({'time': f'grid:{jaw}:{smile}:{pucker}', 'jaw': jaw,
                           'shapes': {'Smile': smile, 'LipPucker': pucker, 'UpperLipRaise': jaw * (1 - .5 * pucker),
                                      'UpperInnerLip': jaw * (1 - .5 * pucker)}})
frames.append({'time': 'full-seal', 'jaw': 0, 'shapes': {'LipSeal': 1}})
failures = []
maximum_added = {'Female_UpperTeeth': 0, 'Female_LowerTeeth': 0}
for frame in frames:
    rig.pose.bones['jaw'].rotation_euler.x = .2 * frame['jaw']
    for shape in keys:
        shape.value = frame['shapes'].get(shape.name, 0)
    results = []
    for enabled in [False, True]:
        for name in names:
            for index in changed:
                keys[name].data[index].co = revised[name][index] if enabled else old_keys[name].data[index].co
        bpy.context.view_layer.update()
        points, triangles, tree = snapshot('Female_Surface')
        results.append({name: set(tree.overlap(snapshot(name)[2])) for name in maximum_added})
    added = {name: len(results[1][name] - results[0][name]) for name in maximum_added}
    for name, count in added.items():
        maximum_added[name] = max(maximum_added[name], count)
    if any(added.values()):
        failures.append({'time': frame['time'], 'added_crossing_pairs': added})
report = {'method': 'Old/revised upper-lip shapes on identical saved base geometry and poses; triangle crossing pairs, not volume penetration or realism',
          'baseline_sha256': hashlib.sha256(baseline.read_bytes()).hexdigest(), 'blend_sha256': before,
          'model_sha256': sequence['model_sha256'], 'input_sha256': sequence['input_sha256'],
          'changed_vertices': len(changed), 'frames': len(frames), 'maximum_added_crossing_pairs': maximum_added,
          'failed_frames': failures, 'unchanged': before == hashlib.sha256(source.read_bytes()).hexdigest()}
(output / 'upper-lip-validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({key: value for key, value in report.items() if key not in ['input_sha256', 'failed_frames']}, indent=2))
assert report['unchanged']
assert not failures, f'Upper-lip correction introduces dental crossings in {len(failures)} poses'
