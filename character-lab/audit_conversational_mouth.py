"""Read-only dental crossing comparison: phrase expressions versus mouth-only speech."""
import hashlib
import json
from pathlib import Path
import runpy

import bpy

root = Path(__file__).resolve().parent
output = root / 'output/female-lab'
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
baseline = json.loads((output / 'mouth-sequence.json').read_text())
sequence = json.loads((output / 'conversational-mouth-sequence.json').read_text())
assert baseline['model_sha256'] == sequence['model_sha256'] == hashlib.sha256((output / 'female-lab.glb').read_bytes()).hexdigest()
assert len(baseline['frames']) == len(sequence['frames'])
for name, digest in sequence['input_sha256'].items():
    assert digest == hashlib.sha256((root / name).read_bytes()).hexdigest()
snapshot = runpy.run_path(str(root / 'audit_mouth_visibility.py'))['snapshot']
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
rig.pose.bones['jaw'].rotation_mode = 'XYZ'
body = bpy.data.objects['Female_Surface']
failures = []
maximum = {'Female_UpperTeeth': 0, 'Female_LowerTeeth': 0}
for original, expressive in zip(baseline['frames'], sequence['frames']):
    assert original['time'] == expressive['time'] and original['jaw'] == expressive['jaw']
    rig.pose.bones['jaw'].rotation_euler.x = .2 * original['jaw']
    results = []
    for frame in [original, expressive]:
        for shape in body.data.shape_keys.key_blocks:
            shape.value = frame['shapes'].get(shape.name, 0)
        bpy.context.view_layer.update()
        tree = snapshot('Female_Surface')[2]
        results.append({name: set(tree.overlap(snapshot(name)[2])) for name in maximum})
    added = {name: len(results[1][name] - results[0][name]) for name in maximum}
    for name, count in added.items():
        maximum[name] = max(maximum[name], count)
    if any(added.values()):
        failures.append({'time': original['time'], 'added_crossing_pairs': added})
report = {'method': 'Actual expression-layer morphs against mouth-only speech at identical jaw angles; common rigid head/gaze motion excluded; triangle crossings, not contact depth or realism',
          'frames': len(sequence['frames']), 'model_sha256': sequence['model_sha256'], 'blend_sha256': before,
          'input_sha256': sequence['input_sha256'], 'maximum_added_pairs': maximum, 'failed_frames': failures,
          'unchanged': before == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
(output / 'conversational-mouth-validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({key: value for key, value in report.items() if key not in ['failed_frames', 'input_sha256']}, indent=2))
assert report['unchanged']
assert not failures, f'Conversational expressions introduce dental crossings in {len(failures)} frames'
