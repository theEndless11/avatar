"""Compare new lip controls against the same speech poses with those controls disabled."""

import hashlib
import json
import runpy
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/female-lab'
snapshot = runpy.run_path(str(ROOT / 'audit_mouth_visibility.py'))['snapshot']
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
sequence = json.loads((OUTPUT / 'mouth-sequence.json').read_text())
assert sequence['model_sha256'] == hashlib.sha256((OUTPUT / 'female-lab.glb').read_bytes()).hexdigest()
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
body = bpy.data.objects['Female_Surface']
jaw = rig.pose.bones['jaw']
jaw.rotation_mode = 'XYZ'
results = []
for frame in sequence['frames']:
    jaw.rotation_euler.x = .2 * frame['jaw']
    pairs = []
    for enabled in [False, True]:
        for shape in body.data.shape_keys.key_blocks:
            shape.value = frame['shapes'].get(shape.name, 0) if enabled or shape.name not in ['LowerLipRoll', 'LipFunnel'] else 0
        if not enabled:
            pucker = frame['shapes'].get('LipPucker', 0)
            seal = frame['shapes'].get('LipSeal', 0)
            body.data.shape_keys.key_blocks['UpperLipRaise'].value = frame['jaw'] * (1 - .5 * pucker)
            body.data.shape_keys.key_blocks['UpperInnerLip'].value = frame['jaw'] * (1 - seal) * (1 - .5 * pucker)
        bpy.context.view_layer.update()
        body_tree = snapshot('Female_Surface')[2]
        pairs.append({name: set(body_tree.overlap(snapshot(name)[2])) for name in ['Female_UpperTeeth', 'Female_LowerTeeth']})
    added = {name: len(pairs[1][name] - pairs[0][name]) for name in pairs[0]}
    results.append({'time': frame['time'], 'added_pairs': added})
report = {'method': 'New body/dental triangle crossing pairs relative to identical pose without LowerLipRoll/LipFunnel; not volume or contact-distance validation',
          'blend_sha256': before, 'model_sha256': sequence['model_sha256'], 'input_sha256': sequence['input_sha256'],
          'frames': len(results), 'failed_frames': [entry for entry in results if any(entry['added_pairs'].values())],
          'unchanged': before == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
(OUTPUT / 'lip-corrective-validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
assert report['unchanged']
assert not report['failed_frames'], 'Lip correctives introduce dental crossings'
