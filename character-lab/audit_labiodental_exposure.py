"""Compare upper-incisor line-of-sight samples before and after F/V exposure coupling."""

import hashlib
import json
import runpy
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/female-lab'
helpers = runpy.run_path(str(ROOT / 'audit_mouth_visibility.py'))
snapshot, blocker = helpers['snapshot'], helpers['blocker']
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
sequence = json.loads((OUTPUT / 'mouth-sequence.json').read_text())
assert sequence['model_sha256'] == hashlib.sha256((OUTPUT / 'female-lab.glb').read_bytes()).hexdigest()
frame = max(sequence['frames'], key=lambda item: item['shapes'].get('LowerLipRoll', 0))
assert frame['shapes']['LowerLipRoll'] > .5, 'Sample contains no strong F/V pose'
rig = bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
rig.pose.bones['jaw'].rotation_mode = 'XYZ'
rig.pose.bones['jaw'].rotation_euler.x = .2 * frame['jaw']
body = bpy.data.objects['Female_Surface']
for shape in bpy.data.objects['Female_Tongue'].data.shape_keys.key_blocks:
    shape.value = frame['shapes'].get(shape.name, 0)
results = {}
for enabled in [False, True]:
    for shape in body.data.shape_keys.key_blocks:
        shape.value = frame['shapes'].get(shape.name, 0)
    if not enabled:
        pucker, seal = frame['shapes']['LipPucker'], frame['shapes']['LipSeal']
        body.data.shape_keys.key_blocks['UpperLipRaise'].value = frame['jaw'] * (1 - .5 * pucker)
        body.data.shape_keys.key_blocks['UpperInnerLip'].value = frame['jaw'] * (1 - seal) * (1 - .5 * pucker)
    bpy.context.view_layer.update()
    meshes = {name: snapshot(name) for name in ['Female_Surface', 'Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue']}
    upper = bpy.data.objects['Female_UpperTeeth']
    evaluated = upper.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    try:
        mesh.calc_loop_triangles()
        samples = [evaluated.matrix_world @ sum((mesh.vertices[index].co for index in triangle.vertices), Vector()) / 3
                   for triangle in mesh.loop_triangles if mesh.materials[triangle.material_index].name == 'Female enamel']
        samples = [point for point in samples if abs(point.x) < .012 and point.y < -.1]
    finally:
        evaluated.to_mesh_clear()
    assert samples, 'No central crown samples'
    surfaces = {name: data[2] for name, data in meshes.items()}
    views = {}
    for name, camera in {'mouth': Vector((.03, -.36, 1.51)), 'front': Vector((0, -.4, 1.5))}.items():
        views[name] = sum(blocker(camera, point, surfaces) is None for point in samples)
    results['coupled' if enabled else 'baseline'] = views
report = {'method': 'Unoccluded central upper-crown triangle centroids, not rendered pixel area or lip/tooth contact',
          'time': frame['time'], 'samples': len(samples), 'views': results,
          'blend_sha256': before, 'model_sha256': sequence['model_sha256'], 'input_sha256': sequence['input_sha256'],
          'unchanged': before == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
(OUTPUT / 'labiodental-exposure.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
assert report['unchanged']
assert results['coupled']['mouth'] > results['baseline']['mouth'], 'F/V coupling did not expose more upper-crown samples'
