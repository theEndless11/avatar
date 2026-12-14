"""Inspect the user-supplied GLB without modifying it."""
from pathlib import Path
import json
import hashlib
import math
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
source = ROOT.parent / 'hy3d-model.glb'
digest = hashlib.sha256(source.read_bytes()).hexdigest()
OUTPUT = ROOT / 'output' / 'candidate-review' / digest[:12]
OUTPUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
report = []
points = []
for obj in meshes:
    points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    topology = bmesh.new()
    topology.from_mesh(obj.data)
    report.append({
        'name': obj.name,
        'source_sha256': digest,
        'vertices': len(topology.verts),
        'faces': len(topology.faces),
        'boundary_edges': sum(edge.is_boundary for edge in topology.edges),
        'non_manifold_edges': sum(not edge.is_manifold for edge in topology.edges),
        'shape_keys': list(obj.data.shape_keys.key_blocks.keys()) if obj.data.shape_keys else [],
        'vertex_groups': list(obj.vertex_groups.keys()),
        'uv_sets': len(obj.data.uv_layers),
        'materials': len(obj.data.materials),
        'armature': bool(obj.find_armature()),
    })
    topology.free()
(OUTPUT / 'topology.json').write_text(json.dumps(report, indent=2))
minimum = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
maximum = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
target = (minimum + maximum) / 2
size = max(maximum - minimum)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new('Review world')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.12, .12, .12, 1)
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = .6


def aim(obj):
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


for offset, power in [((-1, -2, 2), 100), ((2, -1, 1), 50)]:
    bpy.ops.object.light_add(type='AREA', location=target + Vector(offset) * size)
    light = bpy.context.object
    light.data.energy = power * size * size
    light.data.size = size * 2
    aim(light)
bpy.ops.object.camera_add()
camera = bpy.context.object
camera.data.type = 'ORTHO'
camera.data.ortho_scale = size * 1.2
scene.camera = camera
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.render.resolution_x = 800
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
for name, angle in [('front', 0), ('quarter', math.pi / 4), ('side', math.pi / 2), ('rear', math.pi)]:
    camera.location = target + Vector((math.sin(angle), -math.cos(angle), .03)) * size * 3
    aim(camera)
    scene.render.filepath = str(OUTPUT / (name + '.png'))
    bpy.ops.render.render(write_still=True)
template = (ROOT / 'preview' / 'candidate-review.html').read_text(encoding='utf-8')
review = OUTPUT / 'index.html'
if review.exists() and (OUTPUT / 'clean-bust.glb').exists():
    review = OUTPUT / 'geometry.html'
review.write_text(template.replace('<!-- stats -->',
    f"{sum(item['vertices'] for item in report):,} vertices · "
    f"{sum(item['faces'] for item in report):,} faces · "
    f"{sum(len(item['shape_keys']) for item in report)} shape keys · "
    f"{sum(item['materials'] for item in report)} material slots"),
    encoding='utf-8')
print('CANDIDATE_REVIEW', json.dumps(report), flush=True)
