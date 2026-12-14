"""Check welded neck topology, posed geometry and retained facial shapes."""
from pathlib import Path
import json
import hashlib
import math
import bpy
import bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/combined-lab'
report = json.loads((OUTPUT / 'combined-lab.json').read_text())
bpy.ops.wm.open_mainfile(filepath=str(OUTPUT / 'combined-lab.blend'))
face = bpy.data.objects['Aster_Bust']
rig = bpy.data.objects['BodyRig']
height = report['bodyCutMeters']
offset = Vector((0, 0, report['offsetMeters']))
editable = bmesh.new()
editable.from_mesh(face.data)
seam = [edge for edge in editable.edges if all(abs(vertex.co.z - height) < 1e-5 for vertex in edge.verts)]
assert len(seam) == report['weld']['seamEdges']
assert all(edge.is_manifold for edge in seam), 'Open or nonmanifold neck edge'
seam_indices = {vertex.index for edge in seam for vertex in edge.verts}
neck_index = face.vertex_groups['Neck'].index
for index in seam_indices:
    weights = {group.group: group.weight for group in face.data.vertices[index].groups if group.weight > 1e-6}
    assert weights == {neck_index: 1.0}, 'Weld vertices must share neck skinning'
editable.free()
samples = []
for action in sorted(bpy.data.actions, key=lambda action: action.name):
    rig.animation_data.action = action
    for frame in [1, 31, 61, 91, 121]:
        bpy.context.scene.frame_set(frame)
        evaluated = face.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        assert all(math.isfinite(value) for vertex in mesh.vertices for value in vertex.co)
        minimum_area = min(polygon.area for polygon in mesh.polygons if any(index in seam_indices for index in polygon.vertices))
        assert minimum_area > 1e-12, 'Collapsed neck polygon'
        samples.append({'clip': action.name, 'frame': frame, 'minimumNeckPolygonArea': minimum_area})
        evaluated.to_mesh_clear()
with bpy.data.libraries.load(str(ROOT / 'output/articulation/articulation.blend'), link=False) as (available, requested):
    requested.objects = ['Aster_Bust']
original = requested.objects[0]
tree = KDTree(len(original.data.vertices))
for vertex in original.data.vertices:
    tree.insert(vertex.co, vertex.index)
tree.balance()
maximum_error = 0
checked = 0
for vertex in face.data.vertices:
    point = vertex.co - offset
    if point.z < .34:
        continue
    _, reference, difference = tree.find(point)
    maximum_error = max(maximum_error, difference)
    for shape in face.data.shape_keys.key_blocks:
        if shape.name not in original.data.shape_keys.key_blocks:
            continue
        maximum_error = max(maximum_error, (shape.data[vertex.index].co - offset -
            original.data.shape_keys.key_blocks[shape.name].data[reference].co).length)
    checked += 1
assert maximum_error < 1e-6 and checked > 1000, 'Facial shapes changed outside neck band'
result = {'sha256': hashlib.sha256((OUTPUT / 'combined-lab.glb').read_bytes()).hexdigest(),
          'weldedSeamEdges': report['weld']['seamEdges'], 'nonManifoldSeamEdges': 0,
          'samples': samples, 'preservedFaceVertices': checked, 'maximumFaceShapeErrorMeters': maximum_error,
          'scope': 'Shared manifold neck vertices and skinning; sampled finite poses, not collision approval'}
(OUTPUT / 'neck-fit.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result))
