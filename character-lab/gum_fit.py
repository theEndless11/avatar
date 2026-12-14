"""Bounded posterior gingiva correction against sampled jaw-local anatomy."""
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def fit_posterior_gingiva(upper_arch, body, lower_arch, tongue, rig, scene):
    mesh = upper_arch.data
    mesh.calc_loop_triangles()
    points = [vertex.co.copy() for vertex in mesh.vertices]
    triangles = [tuple(triangle.vertices) for triangle in mesh.loop_triangles]
    gum = {index for triangle in mesh.loop_triangles if mesh.materials[triangle.material_index].name != 'Ivory enamel' for index in triangle.vertices}
    enamel = {index for triangle in mesh.loop_triangles if mesh.materials[triangle.material_index].name == 'Ivory enamel' for index in triangle.vertices}
    movable = gum - enamel
    offsets = []
    for index, point in enumerate(points):
        amount = max(0, min(1, (point.y + .105) / .015)) if index in movable else 0.
        offsets.append(amount * amount * (3 - 2 * amount))
    obstacles = []
    for step in range(9):
        for articulation in [0., 1.]:
            rig['jaw'] = step / 8
            rig['tongueLift'] = articulation
            rig['tongueRetract'] = articulation
            rig.update_tag()
            scene.frame_set(scene.frame_current + 1)
            graph = bpy.context.evaluated_depsgraph_get()
            obstacles.extend(BVHTree.FromObject(obj, graph) for obj in [body, lower_arch, tongue])
    before_tree = BVHTree.FromPolygons(points, triangles, all_triangles=True)
    before = sum(len(before_tree.overlap(tree)) for tree in obstacles)
    result = None
    for step in range(17):
        height = step * .0005
        candidate = [point + Vector((0, 0, height * amount)) for point, amount in zip(points, offsets)]
        tree = BVHTree.FromPolygons(candidate, triangles, all_triangles=True)
        if not any(tree.overlap(obstacle) for obstacle in obstacles):
            for vertex, point in zip(mesh.vertices, candidate):
                vertex.co = point
            mesh.update()
            result = {'posterior_lift_mm': height * 1000,
                      'moved_vertices': sum(height * amount > 0 for amount in offsets),
                      'enamel_vertices_moved': 0, 'sampled_configurations': 18,
                      'intersection_pairs_before': before, 'intersection_pairs_after': 0,
                      'method': 'Smooth posterior-only gingiva lift; existing topology, UVs and enamel positions retained.',
                      'limitations': 'Fixture-specific surface fit, not palate anatomy or continuous collision certification.'}
            break
    rig['jaw'] = rig['tongueLift'] = rig['tongueRetract'] = 0.
    rig.update_tag()
    scene.frame_set(1)
    if result is None:
        raise ValueError('Posterior gum fit exceeds the permitted 8 mm correction envelope.')
    return result
