"""Bounded neutral tongue fitting against the lower arch's enamel surface."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def add_tongue_shapes(tongue):
    tongue.shape_key_add(name='Basis')
    lift = tongue.shape_key_add(name='TongueTipLift')
    retract = tongue.shape_key_add(name='TongueRetract')
    for vertex in tongue.data.vertices:
        amount = max(0, min(1, (-vertex.co.y - .11) / .03))
        amount = amount * amount * (3 - 2 * amount)
        central = max(0, 1 - (vertex.co.x / .018) ** 2) ** 2
        lift.data[vertex.index].co.z += .003 * amount * central
        retract.data[vertex.index].co.y += .002 * amount
    return {'tip_lift_limit_mm': 3., 'retraction_limit_mm': 2.,
            'method': 'Jaw-local tongue morphs with a fixed posterior root; not phoneme or palate-contact targets.'}


def fit_tongue_to_lower_gums(tongue, lower_arch):
    lower_arch.data.calc_loop_triangles()
    arch = BVHTree.FromPolygons([vertex.co.copy() for vertex in lower_arch.data.vertices],
                               [tuple(triangle.vertices) for triangle in lower_arch.data.loop_triangles], all_triangles=True)
    tongue.data.calc_loop_triangles()
    source = [vertex.co.copy() for vertex in tongue.data.vertices]
    triangles = [tuple(triangle.vertices) for triangle in tongue.data.loop_triangles]
    before = len(arch.overlap(BVHTree.FromPolygons(source, triangles, all_triangles=True)))
    trials = []
    for width in [1., .98, .96, .94, .92, .90, .88, .86, .84, .82]:
        for height in [0., .0005, .001, .0015, .002, .0025]:
            points = [Vector((point.x * width, point.y, point.z + height)) for point in source]
            displacement = max((point - original).length for point, original in zip(points, source))
            if displacement <= .004:
                trials.append((displacement, width, height, points))
    for displacement, width, height, points in sorted(trials, key=lambda trial: trial[0]):
        if not arch.overlap(BVHTree.FromPolygons(points, triangles, all_triangles=True)):
            for vertex, point in zip(tongue.data.vertices, points):
                vertex.co = point
            tongue.data.update()
            return {'additional_width_ratio': width, 'vertical_offset_mm': height * 1000,
                    'maximum_additional_displacement_mm': displacement * 1000,
                    'lower_arch_crossings_before': before, 'lower_arch_crossings_after': 0,
                    'limitations': 'Bounded neutral lower-arch fit; upper arch and animated poses need independent inspection.'}
    raise ValueError('Tongue/lower-gum crossings remain inside the permitted 4 mm fitting envelope.')


def fit_tongue_to_enamel(tongue, lower_arch):
    lower_arch.data.calc_loop_triangles()
    enamel = [tuple(triangle.vertices) for triangle in lower_arch.data.loop_triangles
              if lower_arch.data.materials[triangle.material_index].name == 'Ivory enamel']
    if not enamel:
        raise ValueError('Cannot fit tongue without classified enamel surfaces.')
    teeth = BVHTree.FromPolygons([vertex.co.copy() for vertex in lower_arch.data.vertices], enamel, all_triangles=True)
    tongue.data.calc_loop_triangles()
    triangles = [tuple(triangle.vertices) for triangle in tongue.data.loop_triangles]
    source = [vertex.co.copy() for vertex in tongue.data.vertices]
    trials = []
    for width in [1., .98, .96, .94, .92, .90, .88, .86]:
        for retraction in [0., .0005, .001, .0015, .002]:
            points = []
            for point in source:
                amount = max(0, min(1, (-point.y - .095) / .035))
                amount = amount * amount * (3 - 2 * amount)
                points.append(Vector((point.x * width, point.y + retraction * amount, point.z)))
            displacement = max((point - original).length for point, original in zip(points, source))
            if displacement <= .003:
                trials.append((displacement, width, retraction, points))
    before = len(teeth.overlap(BVHTree.FromPolygons(source, triangles, all_triangles=True)))
    for displacement, width, retraction, points in sorted(trials, key=lambda trial: trial[0]):
        crossings = teeth.overlap(BVHTree.FromPolygons(points, triangles, all_triangles=True))
        if not crossings:
            for vertex, point in zip(tongue.data.vertices, points):
                vertex.co = point
            tongue.data.update()
            return {
                'width_ratio': width,
                'tip_retraction_mm': retraction * 1000,
                'maximum_vertex_displacement_mm': displacement * 1000,
                'enamel_crossings_before': before,
                'enamel_crossings_after': 0,
                'limitations': 'Neutral triangle crossings only; not clearance, tongue articulation or gum/root contact validation.',
            }
    raise ValueError('Tongue/enamel intersections remain within the permitted 3 mm fitting envelope.')
