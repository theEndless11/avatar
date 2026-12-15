import json
from collections import Counter
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.geometry import intersect_ray_tri
from mathutils.bvhtree import BVHTree

root = Path(__file__).resolve().parents[2]
namespace = {'__file__': str(root / 'audit_tongue_fit.py')}
exec((root / 'audit_tongue_fit.py').read_text().split("verify = '--verify'")[0], namespace)
evaluate = namespace['evaluate']
crowns = namespace['crown_indices']


def bounds(points):
    return [[round(min(point[axis] for point in points) * 1000, 4), round(max(point[axis] for point in points) * 1000, 4)] for axis in range(3)] if points else None


def snapshot(name):
    obj = bpy.data.objects[name].evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = obj.to_mesh()
    mesh.calc_loop_triangles()
    points = [obj.matrix_world @ vertex.co for vertex in mesh.vertices]
    faces = [list(face.vertices) for face in mesh.polygons]
    triangles = [(list(triangle.vertices), triangle.polygon_index) for triangle in mesh.loop_triangles]
    obj.to_mesh_clear()
    return points, faces, triangles


def components(obj):
    adjacent = [set() for vertex in obj.data.vertices]
    for edge in obj.data.edges:
        first, second = edge.vertices
        adjacent[first].add(second)
        adjacent[second].add(first)
    unseen = set(range(len(adjacent)))
    result = []
    while unseen:
        queue = [min(unseen)]
        unseen.remove(queue[0])
        for current in queue:
            added = adjacent[current] & unseen
            unseen.difference_update(added)
            queue.extend(sorted(added))
        result.append(set(queue))
    return result


def crossings(first, second):
    first_points, first_faces, first_triangles = first
    second_points, second_faces, second_triangles = second
    first_tree = BVHTree.FromPolygons(first_points, [triangle for triangle, polygon in first_triangles], all_triangles=True)
    second_tree = BVHTree.FromPolygons(second_points, [triangle for triangle, polygon in second_triangles], all_triangles=True)
    locations = []
    hit_faces = set()
    for first_index, second_index in first_tree.overlap(second_tree):
        triangle_a = [first_points[index] for index in first_triangles[first_index][0]]
        triangle_b = [second_points[index] for index in second_triangles[second_index][0]]
        for edges, target in [(triangle_a, triangle_b), (triangle_b, triangle_a)]:
            for index in range(3):
                start, end = edges[index], edges[(index + 1) % 3]
                direction = end - start
                hit = intersect_ray_tri(*target, direction, start, True)
                if hit is not None and (hit - start).dot(direction) >= -1e-12 and (hit - start).length <= direction.length + 1e-8:
                    locations.append(list(hit))
                    hit_faces.add(second_triangles[second_index][1])
    return {'intersection_bounds_world_mm': bounds(locations), 'gum_polygon_ids': sorted(hit_faces),
            'intersection_points_world_mm': [[round(value * 1000, 4) for value in point] for point in locations]}


report = {'coordinate_system': 'Blender world metres converted to mm; X lateral, -Y anterior, Z superior', 'topology': {}, 'poses': {}}
evaluate((0, 0, 0, 0, 0))
for name in crowns:
    obj = bpy.data.objects[name]
    points, faces, triangles = snapshot(name)
    parts = components(obj)
    gums = []
    for part in parts:
        if len(part) == 63:
            continue
        polygons = [face for face in obj.data.polygons if face.vertices[0] in part]
        edges = Counter(tuple(sorted(edge)) for face in polygons for edge in face.edge_keys)
        gums.append({'vertices': len(part), 'faces': len(polygons), 'edges': len(edges),
                     'boundary_edges': sum(count == 1 for count in edges.values()),
                     'nonmanifold_edges': sum(count != 2 for count in edges.values()),
                     'euler_characteristic': len(part) - len(edges) + len(polygons),
                     'bounds_world_mm': bounds([points[index] for index in part]),
                     'polygon_ids': [face.index for face in polygons]})
    gum_triangles = [triangle for triangle, polygon in triangles if polygon not in crowns[name]]
    tree = BVHTree.FromPolygons(points, gum_triangles, all_triangles=True)
    sections = []
    for depth in [-.045, -.050, -.055, -.060, -.065, -.070, -.075, -.080, -.085]:
        origin = Vector((0, depth, 1.4))
        hits = []
        for attempt in range(12):
            hit, normal, index, distance = tree.ray_cast(origin, Vector((0, 0, 1)), .5)
            if hit is None:
                break
            hits.append(round(hit.z * 1000, 4))
            origin = hit + Vector((0, 0, .000001))
        sections.append({'y_mm': depth * 1000, 'z_hits_mm_at_x0': hits})
    report['topology'][name] = {'crown_components': sum(len(part) == 63 for part in parts), 'gums': gums, 'midline_sections': sections}
for label, pose in namespace['poses'].items():
    counts = evaluate(pose)
    tongue = snapshot('Female_Tongue')
    details = {}
    for name in crowns:
        details[name] = crossings(tongue, snapshot(name))
    report['poses'][label] = {'counts': counts, 'tongue_bounds_world_mm': bounds(tongue[0]), 'details': details}
report['blend_unchanged'] = namespace['before'] == namespace['hashlib'].sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
destination = Path(__file__).with_suffix('.json')
destination.write_text(json.dumps(report, indent=2))
for name, topology in report['topology'].items():
    print(name, json.dumps(topology))
for label, pose in report['poses'].items():
    print(label, json.dumps({'counts': pose['counts'], 'tongue_bounds': pose['tongue_bounds_world_mm'], 'crossings': {name: {key: value for key, value in detail.items() if key != 'intersection_points_world_mm'} for name, detail in pose['details'].items()}}))
print('SAVED', destination, 'UNCHANGED', report['blend_unchanged'])
