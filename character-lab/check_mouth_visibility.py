"""Run with Blender --background --python-exit-code 1 --python this_file."""

import runpy
from pathlib import Path

from mathutils import Vector
from mathutils.bvhtree import BVHTree


scope = runpy.run_path(str(Path(__file__).with_name('audit_mouth_visibility.py')))


def triangle(points):
    vertices = [Vector(point) for point in points]
    faces = [(0, 1, 2)]
    return vertices, faces, BVHTree.FromPolygons(vertices, faces, all_triangles=True)


horizontal = triangle([(-1, -1, 0), (1, -1, 0), (0, 1, 0)])
vertical = triangle([(0, -.5, -1), (0, -.5, 1), (0, .5, 0)])
separate = triangle([(-1, -1, 2), (1, -1, 2), (0, 1, 2)])
samples = scope['crossing_samples'](horizontal, vertical)
assert samples and all(abs(point.x) < 1e-6 and abs(point.z) < 1e-6 for point in samples)
assert not scope['crossing_samples'](horizontal, separate)
camera = Vector((0, 0, -1))
target = Vector((0, 0, 1))
assert scope['blocker'](camera, target, {'surface': horizontal[2]}) == 'surface'
assert scope['blocker'](camera, target, {'behind': separate[2]}) is None
assert scope['blocker'](camera, Vector((0, 0, 0)), {'contact': horizontal[2]}) is None
assert scope['blocker'](camera, camera, {'surface': horizontal[2]}) is None
print('Mouth visibility checks passed: crossing, separation, occlusion, endpoint tolerance, zero-length ray.')
