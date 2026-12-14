"""Sample garment/exposed-skin intersections; not continuous cloth validation."""
from pathlib import Path
import hashlib
import json
import bpy
import bmesh
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/body-lab'
bpy.ops.wm.open_mainfile(filepath=str(OUTPUT / 'body-lab.blend'))
body = bpy.data.objects['Body_Mannequin']
rig = bpy.data.objects['BodyRig']
garments = [bpy.data.objects[name] for name in ['TrainingTop', 'TrainingShorts']]

def surface(obj, covered_material=None):
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    try:
        mesh.calc_loop_triangles()
        vertices = [evaluated.matrix_world @ vertex.co for vertex in mesh.vertices]
        faces = [tuple(triangle.vertices) for triangle in mesh.loop_triangles
                 if covered_material is None or mesh.materials[mesh.polygons[triangle.polygon_index].material_index].name != covered_material]
        return BVHTree.FromPolygons(vertices, faces, all_triangles=True, epsilon=0)
    finally:
        evaluated.to_mesh_clear()

samples = []
actions = sorted(bpy.data.actions, key=lambda action: action.name)

def intersections():
    return {garment.name: len(surface(body, garment.name + '_CoveredBody').overlap(surface(garment))) for garment in garments}

for action in actions:
    rig.animation_data.action = action
    for frame in range(1, 122, 15):
        bpy.context.scene.frame_set(frame)
        samples.append({'clip': action.name, 'frame': frame, 'exposedSkinTriangleIntersections': intersections()})
poses = {}
for action in actions:
    rig.animation_data.action = action
    for frame in [31, 61, 91]:
        bpy.context.scene.frame_set(frame)
        poses[action.name, frame] = {bone.name: bone.rotation_quaternion.copy() for bone in rig.pose.bones}
rig.animation_data.action = None
transitions = []
for source in actions:
    for target in actions:
        if source == target:
            continue
        for frame in [31, 61, 91]:
            for amount in [.25, .5, .75]:
                for bone in rig.pose.bones:
                    bone.rotation_quaternion = poses[source.name, frame][bone.name].slerp(poses[target.name, frame][bone.name], amount)
                bpy.context.view_layer.update()
                transitions.append({'from': source.name, 'to': target.name, 'frame': frame, 'blend': amount,
                                    'exposedSkinTriangleIntersections': intersections()})
report = {
    'sha256': hashlib.sha256((OUTPUT / 'body-lab.glb').read_bytes()).hexdigest(),
    'samples': samples,
    'transitions': transitions,
    'garments': [],
    'scope': '45 clip poses and 180 quaternion-blend poses in Blender, each garment checked independently against skin not covered by that garment; excludes self-collision, continuous motion and exact browser blending',
}
for garment in garments:
    editable = bmesh.new()
    editable.from_mesh(garment.data)
    boundary = sum(edge.is_boundary for edge in editable.edges)
    editable.free()
    report['garments'].append({'name': garment.name, 'boundaryEdges': boundary})
(OUTPUT / 'outfit-fit.json').write_text(json.dumps(report, indent=2))
failures = [sample for sample in samples + transitions if any(sample['exposedSkinTriangleIntersections'].values())]
print(json.dumps({'samples': len(samples), 'transitions': len(transitions), 'failures': failures}))
if failures:
    raise RuntimeError('Sampled outfit intersects exposed skin')
if any(garment['boundaryEdges'] for garment in report['garments']):
    raise RuntimeError('Fabric thickness has unclosed boundaries')
