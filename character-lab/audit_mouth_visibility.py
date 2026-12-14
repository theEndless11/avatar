"""Read-only sampled line-of-sight audit of tongue/gum surface crossings."""

import hashlib
import json
import runpy
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_ray_tri


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output/female-lab'


def snapshot(name):
    obj = bpy.data.objects[name].evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = obj.to_mesh()
    try:
        mesh.calc_loop_triangles()
        points = [obj.matrix_world @ vertex.co for vertex in mesh.vertices]
        triangles = [tuple(triangle.vertices) for triangle in mesh.loop_triangles]
        return points, triangles, BVHTree.FromPolygons(points, triangles, all_triangles=True)
    finally:
        obj.to_mesh_clear()


def crossing_samples(first, second):
    samples = {}
    for first_index, second_index in first[2].overlap(second[2]):
        first_triangle = [first[0][index] for index in first[1][first_index]]
        second_triangle = [second[0][index] for index in second[1][second_index]]
        hits = []
        for edges, target in [(first_triangle, second_triangle), (second_triangle, first_triangle)]:
            for index in range(3):
                start, end = edges[index], edges[(index + 1) % 3]
                direction = end - start
                if direction.length_squared < 1e-20:
                    continue
                hit = intersect_ray_tri(*target, direction, start, True)
                if hit is not None:
                    fraction = (hit - start).dot(direction) / direction.length_squared
                    if -1e-7 <= fraction <= 1 + 1e-7:
                        hits.append(hit)
        if hits:
            midpoint = sum(hits, Vector()) / len(hits)
            for point in [*hits, midpoint]:
                samples[tuple(round(value, 7) for value in point)] = point
    return list(samples.values())


def blocker(camera, point, surfaces, tolerance=.0001):
    direction = point - camera
    distance = direction.length
    if distance <= tolerance:
        return None
    direction.normalize()
    nearest = None
    nearest_distance = distance - tolerance
    for name, tree in surfaces.items():
        location, normal, index, hit_distance = tree.ray_cast(camera, direction, nearest_distance)
        if location is not None and hit_distance < nearest_distance:
            nearest, nearest_distance = name, hit_distance
    return nearest


def main():
    source = Path(bpy.data.filepath)
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    sys.argv.append('--verify')
    scope = runpy.run_path(str(ROOT / 'audit_tongue_fit.py'))
    sequence = json.loads((OUTPUT / 'mouth-sequence.json').read_text())
    cameras = {'mouth': Vector((.03, -.36, 1.51)), 'face': Vector((.12, -.65, 1.57))}
    selected = list(range(0, len(sequence['frames']), 15))
    selected = sorted(set([*selected, len(sequence['frames']) - 1]))
    poses = [(name, pose, None) for name, pose in scope['poses'].items()]
    poses.extend((f'speech_{index}', (0, 0, 0, 0, 0), sequence['frames'][index]) for index in selected)
    results = []
    for label, pose, runtime in poses:
        scope['evaluate'](pose, runtime)
        meshes = {name: snapshot(name) for name in ['Female_Surface', 'Female_Tongue', 'Female_UpperTeeth', 'Female_LowerTeeth']}
        surfaces = {name: data[2] for name, data in meshes.items()}
        contacts = {}
        for name in scope['crown_indices']:
            samples = crossing_samples(meshes['Female_Tongue'], meshes[name])
            views = {}
            for view, camera in cameras.items():
                visible = []
                occluders = {}
                for point in samples:
                    obstruction = blocker(camera, point, surfaces)
                    if obstruction is None:
                        visible.append([round(value * 1000, 4) for value in point])
                    else:
                        occluders[obstruction] = occluders.get(obstruction, 0) + 1
                views[view] = {'unoccluded_samples': len(visible), 'points_world_mm': visible, 'occluders': occluders}
            contacts[name] = {'crossing_samples': len(samples), 'views': views}
        results.append({'pose': label, 'time': runtime['time'] if runtime else None, 'contacts': contacts})
    unchanged = before == hashlib.sha256(source.read_bytes()).hexdigest()
    report = {
        'method': 'Triangle edge crossings and midpoints; two-sided opaque mesh ray occlusion, 0.1 mm tolerance',
        'limitations': ['Sampled visibility, not rendered pixels or penetration depth',
                        'Coplanar overlap and containment are not detected',
                        'Only fixed mouth/face camera positions; not arbitrary orbit views',
                        'Speech sampled every 15 frames plus final frame; not all-frame visibility'],
        'coordinates': 'Blender world millimetres; -Y anterior, Z up',
        'blend_sha256': before, 'model_sha256': sequence['model_sha256'],
        'input_sha256': sequence['input_sha256'], 'unchanged': unchanged, 'results': results,
    }
    (OUTPUT / 'mouth-visibility-validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    assert unchanged, 'Audit modified saved Blender source'
    for name in scope['crown_indices']:
        print(name, {view: max(result['contacts'][name]['views'][view]['unoccluded_samples'] for result in results) for view in cameras})
    print('Visibility poses:', len(results), 'Saved source unchanged:', unchanged)


if __name__ == '__main__':
    main()
