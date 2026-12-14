"""Build a separate landmark-fitted body/hand motion diagnostic, not a final avatar."""
from pathlib import Path
import hashlib
import json
import math
import bpy
import bmesh
import sys
from mathutils import Vector, Quaternion

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from body_finger_weights import isolate_finger_weights
from body_outfit import add_training_outfit
SOURCE = ROOT / 'source'
OUTPUT = ROOT / 'output' / 'body-lab'
OUTPUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
vertices, faces, groups = [], [], {}
group = ''
for line in (SOURCE / 'base.obj').read_text().splitlines():
    fields = line.split()
    if not fields:
        continue
    if fields[0] == 'v':
        vertices.append(Vector(tuple(map(float, fields[1:4]))))
    elif fields[0] == 'g':
        group = fields[1]
    elif fields[0] == 'f':
        indices = [int(field.split('/')[0]) - 1 for field in fields[1:]]
        groups.setdefault(group, set()).update(indices)
        if group == 'body':
            faces.append(indices)
for filename in ['face.target', 'body.target']:
    for line in (SOURCE / filename).read_text().splitlines():
        fields = line.split()
        if len(fields) == 4 and not fields[0].startswith('#'):
            vertices[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
vertices = [Vector((vertex.x * .1, -vertex.z * .1, vertex.y * .1)) for vertex in vertices]
floor = min(vertices[index].z for index in groups['body'])
for vertex in vertices:
    vertex.z -= floor

def joint(name):
    indices = groups['joint-' + name]
    return sum((vertices[index] for index in indices), Vector()) / len(indices)

used = sorted(groups['body'])
remap = {source: target for target, source in enumerate(used)}
mesh = bpy.data.meshes.new('Body diagnostic surface')
mesh.from_pydata([vertices[index] for index in used], [], [[remap[index] for index in face] for face in faces])
mesh.validate()
editable = bmesh.new()
editable.from_mesh(mesh)
bmesh.ops.remove_doubles(editable, verts=list(editable.verts), dist=.000001)
editable.to_mesh(mesh)
editable.free()
mesh.update()
body = bpy.data.objects.new('Body_Mannequin', mesh)
bpy.context.collection.objects.link(body)
material = bpy.data.materials.new('Neutral diagnostic clay')
material.diffuse_color = (.22, .32, .38, 1)
material.use_nodes = True
shader = material.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = material.diffuse_color
shader.inputs['Roughness'].default_value = .8
mesh.materials.append(material)
for polygon in mesh.polygons:
    polygon.use_smooth = True
armature = bpy.data.armatures.new('Body diagnostic skeleton')
rig = bpy.data.objects.new('BodyRig', armature)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')

def bone(name, head, tail, parent=None):
    edit = armature.edit_bones.new(name)
    edit.head, edit.tail = head, tail
    if parent:
        edit.parent = armature.edit_bones[parent]
    edit.align_roll(Vector((0, -1, 0)))

bone('Hips', joint('pelvis'), joint('spine-4'))
bone('Spine', joint('spine-4'), joint('spine-2'), 'Hips')
bone('Chest', joint('spine-2'), joint('neck'), 'Spine')
bone('Neck', joint('neck'), joint('head-2'), 'Chest')
bone('Head', joint('head-2'), joint('head-2') + Vector((0, 0, .12)), 'Neck')
for side in ['l', 'r']:
    suffix = '_' + side
    bone('Clavicle' + suffix, joint(side + '-clavicle'), joint(side + '-shoulder'), 'Chest')
    bone('UpperArm' + suffix, joint(side + '-shoulder'), joint(side + '-elbow'), 'Clavicle' + suffix)
    bone('Forearm' + suffix, joint(side + '-elbow'), joint(side + '-hand'), 'UpperArm' + suffix)
    bone('Hand' + suffix, joint(side + '-hand'), joint(side + '-hand-2'), 'Forearm' + suffix)
    for finger in range(1, 6):
        parent = 'Hand' + suffix
        for segment in range(1, 4):
            name = f'Finger{finger}_{segment}{suffix}'
            bone(name, joint(f'{side}-finger-{finger}-{segment}'), joint(f'{side}-finger-{finger}-{segment + 1}'), parent)
            parent = name
    bone('Thigh' + suffix, joint(side + '-upper-leg'), joint(side + '-knee'), 'Hips')
    bone('Shin' + suffix, joint(side + '-knee'), joint(side + '-ankle'), 'Thigh' + suffix)
    bone('Foot' + suffix, joint(side + '-ankle'), joint(side + '-foot-1'), 'Shin' + suffix)
bpy.ops.object.mode_set(mode='OBJECT')
body.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
corrected_finger_vertices = isolate_finger_weights(body, rig)
bpy.context.view_layer.objects.active = body
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
bpy.context.view_layer.objects.active = rig
unweighted = [vertex.index for vertex in mesh.vertices if sum(group.weight for group in vertex.groups) < .0001]
if unweighted:
    raise RuntimeError(f'Automatic skinning left {len(unweighted)} vertices unweighted')

def direction(name, target):
    pose = rig.pose.bones[name]
    rest = pose.bone.matrix_local.to_quaternion()
    parent_delta = Quaternion()
    if pose.parent:
        parent_delta = pose.parent.matrix.to_quaternion() @ pose.parent.bone.matrix_local.to_quaternion().inverted()
    desired = (rest @ Vector((0, 1, 0))).rotation_difference(Vector(target).normalized()) @ rest
    pose.rotation_quaternion = rest.inverted() @ parent_delta.inverted() @ desired
    bpy.context.view_layer.update()

scene = bpy.context.scene
scene.render.fps = 30
clips = ['Idle', 'Listening', 'Explain', 'Wave', 'HandOpenClose']
for clip in clips:
    rig.animation_data_create()
    rig.animation_data.action = bpy.data.actions.new(clip)
    for frame in range(1, 122, 3):
        phase = (frame - 1) / 120 * math.tau
        scene.frame_set(frame)
        for pose in rig.pose.bones:
            pose.rotation_mode = 'QUATERNION'
            pose.rotation_quaternion = Quaternion()
        bpy.context.view_layer.update()
        rig.pose.bones['Spine'].rotation_quaternion = Quaternion((1, 0, 0), .008 * math.sin(phase))
        if clip == 'Listening':
            rig.pose.bones['Neck'].rotation_quaternion = Quaternion((1, 0, 0), .045 * math.sin(phase))
        bpy.context.view_layer.update()
        for side, sign in [('l', 1), ('r', -1)]:
            direction('UpperArm_' + side, (sign * .18, -.08, -1))
            direction('Forearm_' + side, (sign * .08, -.18, -1))
            if clip in ['Explain', 'HandOpenClose']:
                direction('UpperArm_' + side, (sign * .35, -.35, -1))
                side_phase = phase + (math.pi * .65 if side == 'l' else 0)
                elevation = .12 + .16 * math.sin(side_phase) if clip == 'Explain' else .25
                direction('Forearm_' + side, (sign * (.3 + .12 * math.sin(side_phase)), -1, elevation))
            if clip == 'Wave' and side == 'r':
                direction('UpperArm_r', (-.8, -.15, -.4))
                direction('Forearm_r', (-.15 + .25 * math.sin(phase * 2), -.2, 1))
            for finger in range(1, 6):
                for segment in range(1, 4):
                    curl = .08 if finger > 1 else 0
                    if clip == 'HandOpenClose':
                        curl = (.5 - .5 * math.cos(phase)) * (.65 if finger > 1 else .2)
                    rig.pose.bones[f'Finger{finger}_{segment}_{side}'].rotation_quaternion = Quaternion((1, 0, 0), -curl)
        for pose in rig.pose.bones:
            pose.keyframe_insert(data_path='rotation_quaternion', frame=frame)
    action = rig.animation_data.action
    track = rig.animation_data.nla_tracks.new()
    track.name = clip
    track.strips.new(clip, 1, action)
    track.mute = True
    rig.animation_data.action = None
for pose in rig.pose.bones:
    pose.rotation_quaternion = Quaternion()
scene.frame_start, scene.frame_end = 1, 121
scene.frame_set(1)
outfit = add_training_outfit(body, rig)
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / 'body-lab.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUTPUT / 'body-lab.glb'), export_format='GLB', export_animation_mode='ACTIONS', export_animations=True)
asset = OUTPUT / 'body-lab.glb'
report = {
    'asset': asset.name, 'sha256': hashlib.sha256(asset.read_bytes()).hexdigest(),
    'vertices': len(mesh.vertices), 'bones': len(armature.bones),
    'fingerBones': 30, 'unweightedVertices': len(unweighted), 'clips': clips,
    'isolatedDistalFingerVertices': corrected_finger_vertices,
    'outfit': outfit,
    'limitations': ['Automatic weights need deformation review', 'Finger curl axes need hand-pose review',
                    'No IK, contact correction, cloth simulation or facial integration',
                    'Procedural diagnostic clips, not learned motion or motion capture'],
}
(OUTPUT / 'body-lab.json').write_text(json.dumps(report, indent=2))
print(json.dumps(report))
