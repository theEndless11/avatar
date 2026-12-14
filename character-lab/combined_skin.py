"""Restore source UVs and align shading in the combined character's neck band."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import closest_point_on_tri, barycentric_transform


def finish_combined_skin(body, face, reference_face, source, coordinates, faces, offset, cut):
    points = [Vector((point.x * .1, -point.z * .1, point.y * .1 + offset - .36)) for point in source]
    polygons = [[corner[0] for corner in polygon] for polygon in faces]
    tree = BVHTree.FromPolygons(points, polygons, all_triangles=False)
    uv_layer = body.data.uv_layers.new(name='UVMap')
    maximum_distance = 0
    for polygon in body.data.polygons:
        _, _, reference, distance = tree.find_nearest(polygon.center)
        maximum_distance = max(maximum_distance, distance)
        corners = faces[reference]
        triangles = [(corners[0], corners[index], corners[index + 1]) for index in range(1, len(corners) - 1)]
        for loop_index in polygon.loop_indices:
            point = body.data.vertices[body.data.loops[loop_index].vertex_index].co
            choices = []
            for triangle in triangles:
                vertices = [points[corner[0]] for corner in triangle]
                nearest = closest_point_on_tri(point, *vertices)
                texture = [Vector((*coordinates[corner[1]], 0)) for corner in triangle]
                mapped = barycentric_transform(nearest, *vertices, *texture)
                choices.append(((nearest - point).length_squared, mapped))
            mapped = min(choices, key=lambda item: item[0])[1]
            uv_layer.data[loop_index].uv = mapped.xy
    for index, previous in enumerate(list(body.data.materials)):
        material = face.data.materials[0].copy()
        material.name = previous.name if previous.name.endswith('_CoveredBody') else 'CombinedBodySkin'
        if previous.name.endswith('_CoveredBody'):
            previous.name += '_Retired'
            material.name = previous.name.removesuffix('_Retired')
        body.data.materials[index] = material
    colors = body.data.color_attributes.new(name='CavityAO', type='FLOAT_COLOR', domain='POINT')
    for color in colors.data:
        color.color = (1, 1, 1, 1)

    reference_face.calc_loop_triangles()
    triangles = [tuple(triangle.vertices) for triangle in reference_face.loop_triangles]
    face_tree = BVHTree.FromPolygons([vertex.co for vertex in reference_face.vertices], triangles, all_triangles=True)
    affected = {}
    for obj, height in [(body, cut + offset), (face, cut)]:
        normals = []
        count = 0
        for vertex in obj.data.vertices:
            distance = abs(vertex.co.z - height)
            normal = vertex.normal.copy()
            if distance < .025:
                point = vertex.co - Vector((0, 0, offset)) if obj == body else vertex.co.copy()
                nearest, _, index, _ = face_tree.find_nearest(point)
                indices = triangles[index]
                positions = [reference_face.vertices[index].co for index in indices]
                shading = [reference_face.vertices[index].normal for index in indices]
                target = barycentric_transform(nearest, *positions, *shading).normalized()
                amount = max(0, 1 - distance / .025)
                amount = amount * amount * (3 - 2 * amount)
                normal = normal.lerp(target, amount).normalized()
                count += 1
            normals.append(normal)
        obj.data.normals_split_custom_set_from_vertices(normals)
        affected[obj.name] = count
    return {'bodyUVLoops': len(uv_layer.data), 'maximumSourceProjectionDistanceMeters': maximum_distance,
            'neckShadingVertices': affected, 'shadingBandMeters': .025}
