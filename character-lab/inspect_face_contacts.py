"""Measure evaluated mouth-surface intersections across articulation combinations."""
from pathlib import Path
import hashlib
import json
import sys
import bpy
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output' / 'articulation'
bpy.ops.wm.open_mainfile(filepath=str(OUTPUT / 'articulation.blend'))
rig = bpy.data.objects['ArticulationRig']
controls = ['jaw', 'seal', 'pucker', 'stretch', 'upper', 'lower', 'smile', 'tongueLift', 'tongueRetract']
poses = {}
for step in range(9):
    jaw = step / 8
    poses['open_' + str(step)] = {'jaw': jaw}
    poses['sealed_' + str(step)] = {'jaw': jaw, 'seal': 1}
    poses['rounded_' + str(step)] = {'jaw': jaw, 'pucker': 1}
    poses['closed_smile_' + str(step)] = {'jaw': jaw, 'seal': 1, 'smile': 1}
    poses['tongue_lift_' + str(step)] = {'jaw': jaw, 'tongueLift': 1}
    poses['tongue_retract_' + str(step)] = {'jaw': jaw, 'tongueRetract': 1}
    poses['tongue_combined_' + str(step)] = {'jaw': jaw, 'tongueLift': 1, 'tongueRetract': 1}
poses.update({
    'wide': {'jaw': .25, 'stretch': 1},
    'smile': {'jaw': .5, 'smile': 1},
    'raised': {'upper': 1},
    'lowered': {'lower': 1},
})
names = ['Aster_Bust', 'UpperDentalArch', 'LowerDentalArch', 'Tongue']
pose_source = None
if '--speech' in sys.argv:
    pose_source = (OUTPUT / 'speech-contact-poses.json').read_bytes()
    poses = {'speech_' + str(index): pose['controls'] for index, pose in enumerate(json.loads(pose_source)['poses'])}
pairs = [('Aster_Bust', 'UpperDentalArch'), ('Aster_Bust', 'LowerDentalArch'),
         ('Aster_Bust', 'Tongue'), ('UpperDentalArch', 'LowerDentalArch'),
         ('UpperDentalArch', 'Tongue'), ('LowerDentalArch', 'Tongue')]
results = {}
for pose_name, values in poses.items():
    for control in controls:
        rig[control] = values.get(control, 0.)
    rig.update_tag()
    bpy.context.scene.frame_set(bpy.context.scene.frame_current + 1)
    graph = bpy.context.evaluated_depsgraph_get()
    trees = {}
    surfaces = {}
    materials = {}
    for name in names:
        evaluated = bpy.data.objects[name].evaluated_get(graph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        surfaces[name] = ([evaluated.matrix_world @ vertex.co for vertex in mesh.vertices],
                          [tuple(triangle.vertices) for triangle in mesh.loop_triangles])
        materials[name] = [mesh.materials[triangle.material_index].name for triangle in mesh.loop_triangles]
        trees[name] = BVHTree.FromPolygons(
            [evaluated.matrix_world @ vertex.co for vertex in mesh.vertices],
            [tuple(triangle.vertices) for triangle in mesh.loop_triangles],
            all_triangles=True)
        evaluated.to_mesh_clear()
    results[pose_name] = {
        'controls': values,
        'triangle_intersection_pairs': {
            first + '/' + second: len(trees[first].overlap(trees[second]))
            for first, second in pairs
        },
    }
    results[pose_name]['crossings_by_material'] = {}
    for first, second in pairs:
        counts = {}
        for first_index, second_index in trees[first].overlap(trees[second]):
            key = materials[first][first_index] + '/' + materials[second][second_index]
            counts[key] = counts.get(key, 0) + 1
        results[pose_name]['crossings_by_material'][first + '/' + second] = counts
    if pose_name in ['open_0', 'sealed_8', 'rounded_8']:
        bounds = {}
        for first, second in pairs:
            intersections = trees[first].overlap(trees[second])
            vertices, triangles = surfaces[first]
            positions = [vertices[index] for triangle, _ in intersections for index in triangles[triangle]]
            if positions:
                bounds[first + '/' + second] = {
                    'minimum': [min(point[axis] for point in positions) for axis in range(3)],
                    'maximum': [max(point[axis] for point in positions) for axis in range(3)],
                }
        results[pose_name]['crossing_triangle_bounds'] = bounds
report = {
    'asset_sha256': hashlib.sha256((OUTPUT / 'articulation.glb').read_bytes()).hexdigest(),
    'method': 'World-space evaluated triangle BVH overlap; counts are triangle pairs, not penetration depths.',
    'limitations': 'Surface crossings only: does not detect enclosed volumes, self-intersections, near contact or certify anatomy. Tongue/root contacts require inspection.',
    'poses': results,
}
report['no_surface_crossings'] = all(not any(pose['triangle_intersection_pairs'].values()) for pose in results.values())
report['no_enamel_crossings'] = all(
    not any(count for materials in pose['crossings_by_material'].values()
            for names, count in materials.items() if 'Ivory enamel' in names.split('/'))
    for pose in results.values())
if pose_source is not None:
    report['pose_source_sha256'] = hashlib.sha256(pose_source).hexdigest()
(OUTPUT / ('speech-contact-inspection.json' if pose_source is not None else 'face-contact-inspection.json')).write_text(json.dumps(report, indent=2))
print(json.dumps(report), flush=True)
if '--check' in sys.argv:
    assert report['no_surface_crossings'], 'Mouth surfaces cross; inspect face-contact-inspection.json.'
if '--check-enamel' in sys.argv:
    assert report['no_enamel_crossings'], 'An enamel surface crosses another mouth surface.'
