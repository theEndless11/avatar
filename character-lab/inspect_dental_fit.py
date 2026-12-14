"""Inspect dental overlap and front-facing occlusion in the editable diagnostic."""
from pathlib import Path
import json
import hashlib
import sys
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output/articulation/articulation.blend'))
rig = bpy.data.objects['ArticulationRig']
result = {}
poses = [('neutral', 0., 0.), ('rounded', .25, 1.)] + [('jaw_' + str(step), step / 8, 0.) for step in range(1, 9)]
for name, jaw, pucker in poses:
    rig['jaw'], rig['pucker'] = jaw, pucker
    rig.update_tag()
    bpy.context.scene.frame_set(bpy.context.scene.frame_current + 1)
    graph = bpy.context.evaluated_depsgraph_get()
    trees = {name: BVHTree.FromObject(bpy.data.objects[name], graph) for name in ['Aster_Bust', 'UpperDentalArch', 'LowerDentalArch', 'Tongue']}
    samples = []
    for step in range(25):
        height = .378 + step * .001
        hits = []
        for object_name, tree in trees.items():
            location, normal, face, distance = tree.ray_cast(Vector((0, -.3, height)), Vector((0, 1, 0)))
            if location is not None:
                hits.append((distance, object_name))
        samples.append({'height': height, 'surface': min(hits)[1] if hits else None})
    result[name] = {'central_rays': samples, 'dental_triangle_intersection_pairs': len(trees['UpperDentalArch'].overlap(trees['LowerDentalArch']))}
    if name == 'neutral':
        lower = bpy.data.objects['LowerDentalArch'].data
        trials = []
        for offset in [0, -.0005, -.001, -.0015, -.002, -.0025, -.003, -.004]:
            shifted = BVHTree.FromPolygons([vertex.co + Vector((0, 0, offset)) for vertex in lower.vertices], [list(face.vertices) for face in lower.polygons])
            trials.append({'lower_vertical_offset_mm': offset * 1000, 'intersection_pairs': len(trees['UpperDentalArch'].overlap(shifted))})
        result[name]['fit_trials'] = trials
if '--check' in sys.argv:
    assert all(pose['dental_triangle_intersection_pairs'] == 0 for pose in result.values()), 'Dental surfaces intersect in a sampled pose.'
result['asset_sha256'] = hashlib.sha256((ROOT / 'output/articulation/articulation.glb').read_bytes()).hexdigest()
(ROOT / 'output/articulation/dental-inspection.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result), flush=True)
