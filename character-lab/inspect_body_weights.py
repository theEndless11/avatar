"""Measure cross-finger weight contamination in the body diagnostic."""
from pathlib import Path
import json
import bpy
import hashlib
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from body_finger_weights import distal_finger
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output/body-lab/body-lab.blend'))
body = bpy.data.objects['Body_Mannequin']
rig = bpy.data.objects['BodyRig']
report = []
for side in ['l', 'r']:
    contaminated = []
    maximum = 0
    distal_crossings = 0
    for vertex in body.data.vertices:
        fingers = {}
        for group in vertex.groups:
            name = body.vertex_groups[group.group].name
            if name.startswith('Finger') and name.endswith('_' + side):
                finger = name.split('_')[0]
                fingers[finger] = fingers.get(finger, 0) + group.weight
        if len(fingers) > 1:
            secondary = sum(fingers.values()) - max(fingers.values())
            maximum = max(maximum, secondary)
            if secondary > .02:
                contaminated.append(vertex.index)
        candidate = distal_finger(body, rig, vertex, side)
        if candidate and any(name != f'Finger{candidate[0]}' and weight > 1e-6 for name, weight in fingers.items()):
            distal_crossings += 1
    report.append({'side': side, 'crossFingerVerticesOver2Percent': len(contaminated), 'maximumSecondaryWeight': maximum,
                   'distalVerticesWithForeignFingerWeights': distal_crossings})
print(json.dumps(report, indent=2))
asset = ROOT / 'output/body-lab/body-lab.glb'
(ROOT / 'output/body-lab/finger-weights.json').write_text(json.dumps({
    'sha256': hashlib.sha256(asset.read_bytes()).hexdigest(), 'hands': report,
    'scope': 'Distal weight isolation only; not collision or anatomical deformation approval',
}, indent=2))
assert all(hand['distalVerticesWithForeignFingerWeights'] == 0 for hand in report)
