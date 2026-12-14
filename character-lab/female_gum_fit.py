"""Offline, crown- and skin-protected fitting of the lower gum proxy."""

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def smoothstep(low, high, value):
    amount = max(0., min(1., (value - low) / (high - low)))
    return amount * amount * (3 - 2 * amount)


def fit_lower_gum(body, lower, rig):
    original = [vertex.co.copy() for vertex in lower.data.vertices]
    neighbors = [set() for point in original]
    for edge in lower.data.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    remaining, crowns = set(range(len(original))), set()
    while remaining:
        component = {remaining.pop()}
        queue = list(component)
        for current in queue:
            added = neighbors[current] & remaining
            remaining.difference_update(added)
            component.update(added)
            queue.extend(added)
        if len(component) == 63:
            crowns.update(component)
    if len(crowns) != 16 * 63:
        raise ValueError('Lower tooth topology changed; review gum fit')
    crown_tree = BVHTree.FromPolygons(original, [list(face.vertices) for face in lower.data.polygons if face.vertices[0] in crowns])
    distances = [float('inf')] * len(original)
    keys = body.data.shape_keys.key_blocks
    saved_shapes = [shape.value for shape in keys]
    jaw = rig.pose.bones['jaw']
    saved_matrix, saved_mode = jaw.matrix_basis.copy(), jaw.rotation_mode
    poses = [(0, 0, 0), (0, 1, 0), (.65, 0, 0), (1, 0, 0), (.35, 0, .85), (.5, 0, 0), (.25, 0, .3)]
    poses += [(opening, 0, .5) for opening in [.1, .3, .5, .7, 1]]
    try:
        jaw.rotation_mode = 'XYZ'
        for opening, seal, pucker in poses:
            for shape in keys:
                shape.value = 0
            for name, value in {'LipSeal': seal, 'LipPucker': pucker,
                                'UpperLipRaise': opening * (1 - seal) * (1 - .5 * pucker),
                                'UpperInnerLip': opening * (1 - seal) * (1 - .5 * pucker)}.items():
                keys[name].value = value
            jaw.rotation_euler.x = .2 * opening * (1 - seal)
            bpy.context.view_layer.update()
            graph = bpy.context.evaluated_depsgraph_get()
            evaluated = body.evaluated_get(graph)
            mesh = evaluated.to_mesh()
            tree = BVHTree.FromPolygons([evaluated.matrix_world @ vertex.co for vertex in mesh.vertices],
                                        [list(face.vertices) for face in mesh.polygons])
            evaluated.to_mesh_clear()
            evaluated = lower.evaluated_get(graph)
            mesh = evaluated.to_mesh()
            for vertex in mesh.vertices:
                distances[vertex.index] = min(distances[vertex.index], tree.find_nearest(evaluated.matrix_world @ vertex.co)[3])
            evaluated.to_mesh_clear()
    finally:
        for shape, value in zip(keys, saved_shapes):
            shape.value = value
        jaw.rotation_mode = saved_mode
        jaw.matrix_basis = saved_matrix
        bpy.context.view_layer.update()
    saved = lower.data.attributes.new(name='gum_unfitted_position', type='FLOAT_VECTOR', domain='POINT')
    shifts = []
    for vertex, point in zip(lower.data.vertices, original):
        saved.data[vertex.index].vector = point
        weight = 0 if vertex.index in crowns else smoothstep(.001, .004, crown_tree.find_nearest(point)[3])
        weight *= smoothstep(.003, .007, distances[vertex.index])
        direction = Vector((max(-1., min(1., point.x / .005)), 0, -.5)).normalized()
        offset = direction * .004 * weight
        vertex.co = point + offset
        shifts.append(offset.length)
    lower.data.update()
    return {'method': 'Lower gum only; crowns fixed; crown distance 1–4 mm and sampled skin clearance 3–7 mm masks',
            'maximum_displacement_metres': max(shifts), 'changed_vertices': sum(shift > 1e-8 for shift in shifts)}
