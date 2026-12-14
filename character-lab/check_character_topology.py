"""Read-only comparison of canonical authoring meshes before GLB material splitting."""
from pathlib import Path
import bpy

root = Path(__file__).resolve().parent
bodies = []
for folder in ['female-lab', 'identity-variant']:
    with bpy.data.libraries.load(str(root / 'output' / folder / 'female-lab.blend'), link=False) as (source, destination):
        assert 'Female_Surface' in source.objects
        destination.objects = ['Female_Surface']
    bodies.append(destination.objects[0])
original, variant = bodies
assert len(original.data.vertices) == len(variant.data.vertices) == 13380
assert [tuple(face.vertices) for face in original.data.polygons] == [tuple(face.vertices) for face in variant.data.polygons]
assert list(original.data.shape_keys.key_blocks.keys()) == list(variant.data.shape_keys.key_blocks.keys())
assert [group.name for group in original.vertex_groups] == [group.name for group in variant.vertex_groups]
for first, second in zip(original.data.vertices, variant.data.vertices):
    assert [(group.group, group.weight) for group in first.groups] == [(group.group, group.weight) for group in second.groups]
changed = sum((first.co - second.co).length > .00001 for first, second in zip(original.data.vertices, variant.data.vertices))
assert changed > 100
normalized_rms = (sum((first.co - second.co * (1.67 / 1.72)).length_squared for first, second in zip(original.data.vertices, variant.data.vertices)) / len(original.data.vertices)) ** .5
assert normalized_rms > .0001
print(f'Authoring correspondence passed: identical 13380-vertex ordering, polygons, weights and shape names; {changed} changed rest vertices. No collision or realism approval.')
print(f'Height-normalized rest-geometry difference: {normalized_rms * 1000:.3f} mm RMS.')
