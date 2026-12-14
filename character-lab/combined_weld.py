"""Unify articulation skinning and stitch the two neck boundary loops."""
import math
import bpy
import bmesh
from mathutils import Matrix, Vector


def weld_character(body, face, rig, face_rig, face_objects, offset, height):
    bpy.context.view_layer.update()
    transform = rig.matrix_world.inverted() @ face_rig.matrix_world
    bones = [(bone.name, transform @ bone.head_local, transform @ bone.tail_local,
              transform.to_3x3() @ bone.matrix_local.to_3x3().col[2]) for bone in face_rig.data.bones]
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, head, tail, normal in bones:
        bone = rig.data.edit_bones.new(name)
        bone.head, bone.tail = head, tail
        bone.align_roll(normal)
        bone.parent = rig.data.edit_bones['Neck' if name == 'FaceAnchor' else 'FaceAnchor']
    bpy.ops.object.mode_set(mode='OBJECT')
    for obj in face_objects:
        if obj.type != 'MESH':
            continue
        modifiers = [modifier for modifier in obj.modifiers if modifier.type == 'ARMATURE' and modifier.object == face_rig]
        if not modifiers:
            if obj.parent == face_rig:
                raise RuntimeError(f'Rigid face attachment needs explicit reparenting: {obj.name}')
            continue
        world = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.matrix_world = world
        for modifier in modifiers:
            modifier.object = rig
    face.data.transform(rig.matrix_world.inverted() @ face.matrix_world, shape_keys=True)
    face.matrix_world = rig.matrix_world.copy()
    bpy.data.objects.remove(face_rig, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    face.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = face
    bpy.ops.object.join()
    face.name = 'Aster_Bust'
    editable = bmesh.new()
    editable.from_mesh(face.data)
    boundary = [edge for edge in editable.edges if edge.is_boundary and
                all(abs(vertex.co.z - height) < 1e-5 for vertex in edge.verts)]
    remaining = set(boundary)
    loops = []
    while remaining:
        pending = [remaining.pop()]
        vertices = set()
        while pending:
            edge = pending.pop()
            vertices.update(edge.verts)
            for vertex in edge.verts:
                for adjacent in vertex.link_edges:
                    if adjacent in remaining:
                        remaining.remove(adjacent)
                        pending.append(adjacent)
        loops.append(vertices)
    if len(loops) != 2:
        raise RuntimeError(f'Expected two neck loops, found {len(loops)}')
    body_loop = min(loops, key=len)
    center = sum((vertex.co for vertex in body_loop), Vector()) / len(body_loop)
    angle = lambda point: math.atan2(point.y - center.y, point.x - center.x)
    contour = sorted((vertex.co.copy() for vertex in body_loop), key=angle)
    def target(sample):
        direction = Vector((math.cos(sample), math.sin(sample), 0))
        for index, first in enumerate(contour):
            second = contour[(index + 1) % len(contour)]
            start, end = angle(first), angle(second)
            if end <= start:
                end += math.tau
            current = sample + (math.tau if sample < start else 0)
            if start <= current <= end:
                edge = second - first
                relative = first - center
                fraction = -(relative.x * direction.y - relative.y * direction.x) / (edge.x * direction.y - edge.y * direction.x)
                return first.lerp(second, max(0, min(1, fraction)))
        raise RuntimeError('Missing weld target')
    angles = sorted({angle(vertex.co) for loop in loops for vertex in loop})
    targets = []
    for sample in angles:
        point = target(sample)
        if not targets or (point - targets[-1]).length > 1e-5:
            targets.append(point)
    if (targets[0] - targets[-1]).length < 1e-5:
        targets.pop()
    shape_layers = list(editable.verts.layers.shape.values())
    stitched = []
    for loop in loops:
        edges = [edge for edge in boundary if all(vertex in loop for vertex in edge.verts)]
        matched = []
        for point in targets:
            closest = min(loop, key=lambda vertex: (vertex.co - point).length_squared)
            if (closest.co - point).length < 1e-5:
                vertex = closest
            else:
                def edge_distance(edge):
                    start, end = edge.verts
                    delta = end.co - start.co
                    fraction = max(0, min(1, (point - start.co).dot(delta) / delta.length_squared))
                    return (point - start.co.lerp(end.co, fraction)).length_squared, fraction
                edge = min(edges, key=lambda item: edge_distance(item)[0])
                fraction = edge_distance(edge)[1]
                new_edge, vertex = bmesh.utils.edge_split(edge, edge.verts[0], fraction)
                edges.append(new_edge)
                loop.add(vertex)
            vertex.co = point
            for layer in shape_layers:
                vertex[layer] = point
            matched.append(vertex)
        stitched.append(matched)
    bmesh.ops.weld_verts(editable, targetmap=dict(zip(stitched[1], stitched[0])))
    seam = [vertex for vertex in editable.verts if abs(vertex.co.z - height) < 1e-5]
    bmesh.ops.remove_doubles(editable, verts=seam, dist=1e-5)
    seam_edges = [edge for edge in editable.edges if all(abs(vertex.co.z - height) < 1e-5 for vertex in edge.verts)]
    if not seam_edges or any(not edge.is_manifold for edge in seam_edges):
        raise RuntimeError('Neck weld is not manifold')
    deform = editable.verts.layers.deform.active
    neck_group = face.vertex_groups['Neck'].index
    for vertex in editable.verts:
        if abs(vertex.co.z - height) < 1e-5:
            vertex[deform].clear()
            vertex[deform][neck_group] = 1
    result = {'seamEdges': len(seam_edges), 'nonManifoldSeamEdges': 0, 'sharedSkeletonBones': len(rig.data.bones)}
    editable.to_mesh(face.data)
    editable.free()
    face.data.update()
    normals = []
    for loop, corner in zip(face.data.loops, face.data.corner_normals):
        vertex = face.data.vertices[loop.vertex_index]
        amount = max(0, 1 - abs(vertex.co.z - height) / .025)
        amount = amount * amount * (3 - 2 * amount)
        normals.append(corner.vector.lerp(vertex.normal, amount).normalized())
    face.data.normals_split_custom_set(normals)
    return result
