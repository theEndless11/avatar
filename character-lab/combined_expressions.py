"""Small localized brow studies; not an anatomical emotion rig."""
from mathutils import Vector


def add_brow_shapes(face, eyebrows):
    landmarks = [eyebrows.matrix_world @ vertex.co for vertex in eyebrows.data.vertices]
    centers = {}
    for side in [-1, 1]:
        points = [point for point in landmarks if point.x * side > 0]
        centers[side] = sum(points, Vector()) / len(points)
    report = {}
    for obj in [face, eyebrows]:
        if not obj.data.shape_keys:
            obj.shape_key_add(name='Basis')
        inverse = obj.matrix_world.inverted().to_3x3()
        result = {}
        for name, distance in [('BrowRaise', .0035), ('BrowInnerUp', .0025), ('BrowLower', -.0012)]:
            shape = obj.shape_key_add(name=name)
            count = 0
            maximum = 0
            for vertex in obj.data.vertices:
                point = obj.matrix_world @ vertex.co
                center = centers[1 if point.x >= 0 else -1]
                relative = point - center
                vertical_radius = .008 if relative.z < 0 else .022
                radius = (relative.x / .033) ** 2 + (relative.z / vertical_radius) ** 2 + (relative.y / .025) ** 2
                if radius >= 1:
                    continue
                weight = (1 - radius) ** 3
                if name == 'BrowInnerUp':
                    weight *= max(0, min(1, (abs(center.x) + .015 - abs(point.x)) / .025))
                delta = Vector((0, 0, distance * weight))
                shape.data[vertex.index].co += inverse @ delta
                maximum = max(maximum, delta.length)
                count += 1
            result[name] = {'vertices': count, 'maximumDisplacementMeters': maximum}
        report[obj.name] = result
    return report
