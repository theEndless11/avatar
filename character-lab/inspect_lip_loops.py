"""Identify existing quad loops around the diagnostic mesh's mouth."""
from pathlib import Path
import json
import bpy
import bmesh

ROOT = Path(__file__).resolve().parent
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output/articulation/articulation.blend'))
mesh = bpy.data.objects['Aster_Bust'].data
topology = bmesh.new()
topology.from_mesh(mesh)
topology.verts.ensure_lookup_table()
start = min(topology.verts, key=lambda vertex: (vertex.co - __import__('mathutils').Vector((0, -.156757, .391576))).length)
result = []
for initial_edge in start.link_edges:
    current = start
    edge = initial_edge
    vertices = [start.index]
    for _ in range(600):
        current = edge.other_vert(current)
        if current == start:
            break
        vertices.append(current.index)
        candidates = [candidate for candidate in current.link_edges if candidate != edge and not any(face in edge.link_faces for face in candidate.link_faces)]
        if len(candidates) != 1:
            break
        edge = candidates[0]
    points = [list(topology.verts[index].co) for index in vertices]
    result.append({'closed': current == start, 'indices': vertices, 'points': points})
path = ROOT / 'output/articulation/lip-loops.json'
path.write_text(json.dumps(result, indent=2))
for loop in result:
    print('LOOP', loop['closed'], len(loop['indices']), [(min(point[axis] for point in loop['points']), max(point[axis] for point in loop['points'])) for axis in range(3)], flush=True)
topology.free()
