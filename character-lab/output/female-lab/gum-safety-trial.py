import hashlib
import json
import sys
from pathlib import Path
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

folder = Path(__file__).resolve().parent
exec((folder / 'gum-correction-trial.py').read_text().split('trials = []')[0])
report = {'blend_sha256': scope['before'], 'candidates': {}}
body = bpy.data.objects['Female_Surface']
lip_groups = {group.index for group in body.vertex_groups if 'oris' in group.name.lower()}
lip_vertices = {vertex.index for vertex in body.data.vertices if any(entry.group in lip_groups and entry.weight > .05 for entry in vertex.groups)}
lip_faces = {face.index for face in body.data.polygons if any(index in lip_vertices for index in face.vertices)}


def snapshot(name):
    obj = bpy.data.objects[name].evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = obj.to_mesh()
    points = [obj.matrix_world @ vertex.co for vertex in mesh.vertices]
    faces = [list(face.vertices) for face in mesh.polygons]
    obj.to_mesh_clear()
    return points, faces, BVHTree.FromPolygons(points, faces)


def inspect(name, body_tree):
    points, faces, tree = snapshot(name)
    crown_faces = scope['crown_indices'][name]
    body_pairs = {(first, second) for first, second in tree.overlap(body_tree) if first not in crown_faces}
    self_pairs = {(first, second) for first, second in tree.overlap(tree)
                  if first < second and first not in crown_faces and second not in crown_faces
                  and not set(faces[first]).intersection(faces[second])}
    crown_pairs = {(first, second) for first, second in tree.overlap(tree)
                   if first not in crown_faces and second in crown_faces}
    return {'body': body_pairs, 'self': self_pairs, 'crown': crown_pairs}


def apply_candidate(lower_cap, upper_cap, upper_direction):
    for name, original in originals.items():
        obj = bpy.data.objects[name]
        for vertex, point, weight in zip(obj.data.vertices, original, weights[name]):
            vertex.co = point
            if 'Lower' in name:
                direction = Vector((max(-1., min(1., point.x / .005)), 0, -.5)).normalized()
                if '--protected' in sys.argv:
                    if 'down' in label:
                        direction = Vector((0, 0, -1))
                    distance = body_distances[name][vertex.index]
                    margin = .003 if '3to7' in label else .002
                    amount = max(0., min(1., (distance - margin) / .004))
                    weight *= amount * amount * (3 - 2 * amount)
                vertex.co += direction * lower_cap * weight
            else:
                vertex.co += Vector(upper_direction).normalized() * upper_cap * weight
        obj.data.update()


baseline = {}
body_trees = {}
body_distances = {name: [float('inf')] * len(original) for name, original in originals.items()}
for label, pose in poses.items():
    evaluate(pose)
    body_trees[label] = snapshot('Female_Surface')[2]
    baseline[label] = {name: inspect(name, body_trees[label]) for name in originals}
    for name in originals:
        points = snapshot(name)[0]
        for index, point in enumerate(points):
            body_distances[name][index] = min(body_distances[name][index], body_trees[label].find_nearest(point)[3])
report['baseline'] = {label: {name: {kind: len(pairs) for kind, pairs in detail.items()} for name, detail in arches.items()} for label, arches in baseline.items()}
print('BASELINE', json.dumps(report['baseline']['rest']), flush=True)
candidates = [('lower_only', .004, 0, (0, 0, 1))]
for direction_label, direction in [('up', (0, 0, 1)), ('posterior_up', (0, 1, 1)), ('posterior_half_up', (0, .5, 1)), ('posterior_double_up', (0, 2, 1))]:
    for cap in [.002, .003, .004]:
        candidates.append((f'{direction_label}_{cap * 1000:g}mm', .004, cap, direction))
if '--protected' in sys.argv:
    candidates = [('protected_2to6', .004, 0, (0, 0, 1)), ('protected_3to7', .004, 0, (0, 0, 1)),
                  ('down2_3to7', .002, 0, (0, 0, 1)), ('down3_3to7', .003, 0, (0, 0, 1))]
destination = folder / ('gum-safety-protected.json' if '--protected' in sys.argv else 'gum-safety-trial.json')
for label, lower_cap, upper_cap, upper_direction in candidates:
    apply_candidate(lower_cap, upper_cap, upper_direction)
    results = {}
    for pose_label, pose in poses.items():
        tongue_counts = evaluate(pose)
        arches = {}
        for name in originals:
            current = inspect(name, body_trees[pose_label])
            original = baseline[pose_label][name]
            arches[name] = {'tongue_pairs': tongue_counts[name]['all_pairs'], 'tongue_crown_pairs': tongue_counts[name]['crown_pairs']}
            for kind in current:
                arches[name][kind + '_pairs'] = len(current[kind])
                arches[name]['new_' + kind + '_pairs'] = len(current[kind] - original[kind])
                arches[name]['removed_' + kind + '_pairs'] = len(original[kind] - current[kind])
            arches[name]['new_lip_pairs'] = sum(second in lip_faces for first, second in current['body'] - original['body'])
            arches[name]['new_body_pair_ids'] = sorted(current['body'] - original['body'])
            arches[name]['new_self_pair_ids'] = sorted(current['self'] - original['self'])
        results[pose_label] = arches
    summary = {name: {key: max(result[name][key] for result in results.values()) for key in ['tongue_pairs', 'tongue_crown_pairs', 'self_pairs', 'new_self_pairs', 'body_pairs', 'new_body_pairs', 'new_lip_pairs', 'new_crown_pairs']} for name in originals}
    report['candidates'][label] = {'lower_cap_mm': lower_cap * 1000, 'upper_cap_mm': upper_cap * 1000, 'upper_direction': upper_direction, 'maxima': summary, 'poses': results}
    destination.write_text(json.dumps(report, indent=2))
    print(label, json.dumps(summary), flush=True)
report['blend_unchanged'] = scope['before'] == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
destination.write_text(json.dumps(report, indent=2))
