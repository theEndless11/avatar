"""Build lightweight fitted garment shells using the body's existing skin weights."""
import bpy
import bmesh
import math
from mathutils import Vector


def add_training_outfit(body, rig):
    waist = rig.data.bones['Hips'].head_local.z + .06
    collar = rig.data.bones['Neck'].head_local.z - .035
    hem = rig.data.bones['Thigh_l'].tail_local.z + .065
    sleeves = []
    for side in ['l', 'r']:
        arm = rig.data.bones['UpperArm_' + side]
        sleeves.append((arm.head_local.lerp(arm.tail_local, .6), (arm.tail_local - arm.head_local).normalized()))
    editable = bmesh.new()
    editable.from_mesh(body.data)
    planes = [(Vector((0, 0, height)), Vector((0, 0, 1))) for height in [waist, collar, hem]] + sleeves
    torso_width = abs(rig.data.bones['UpperArm_l'].head_local.x) * 1.2
    for index, (point, normal) in enumerate(planes):
        selected = [face for face in editable.faces if any(
            abs(vertex.co.x) < torso_width if index < 3 else (vertex.co - point).length < .14
            for vertex in face.verts)]
        edges = {edge for face in selected for edge in face.edges}
        vertices = {vertex for face in selected for vertex in face.verts}
        bmesh.ops.bisect_plane(editable, geom=list(vertices) + list(edges) + selected,
                               plane_co=point, plane_no=normal, dist=.000001)
    editable.to_mesh(body.data)
    editable.free()
    body.data.update()
    selections = {'TrainingTop': [], 'TrainingShorts': []}
    for polygon in body.data.polygons:
        center = polygon.center
        if not hem < center.z < collar:
            continue
        if abs(center.x) > torso_width / 1.2 and any(
                (center - point).dot(normal) > .000001 for point, normal in sleeves):
            continue
        selections['TrainingTop' if center.z >= waist else 'TrainingShorts'].append(polygon)
    results = []
    for name, polygons in selections.items():
        if not polygons:
            raise RuntimeError(f'No garment faces selected for {name}')
        material = bpy.data.materials.new(name + '_Fabric')
        material.use_nodes = True
        shader = material.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (.045, .13, .18, 1) if name == 'TrainingTop' else (.035, .045, .06, 1)
        shader.inputs['Roughness'].default_value = .9
        covered = body.data.materials[0].copy()
        covered.name = name + '_CoveredBody'
        body.data.materials.append(covered)
        covered_index = len(body.data.materials) - 1
        used = sorted({index for polygon in polygons for index in polygon.vertices})
        hand_influence = max((sum(group.weight for group in body.data.vertices[index].groups
                                  if body.vertex_groups[group.group].name.startswith(('Hand', 'Finger')))
                              for index in used), default=0)
        if hand_influence > .001:
            raise RuntimeError(f'{name} unexpectedly covers hand geometry')
        remap = {source: target for target, source in enumerate(used)}
        lower, upper = (waist, collar) if name == 'TrainingTop' else (hem, waist)
        positions = []
        for index in used:
            vertex = body.data.vertices[index]
            fraction = max(0, min(1, (vertex.co.z - lower) / (upper - lower)))
            cuff_fade = min(1, max(0, min(-(vertex.co - point).dot(normal) for point, normal in sleeves) / .06))
            clearance = .003 + .005 * math.sin(math.pi * fraction) ** 2 * (cuff_fade if name == 'TrainingTop' else 1)
            positions.append(vertex.co + vertex.normal * clearance)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(positions, [],
                         [[remap[index] for index in polygon.vertices] for polygon in polygons])
        mesh.update()
        mesh.materials.append(material)
        garment = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(garment)
        garment.parent = rig
        for group in body.vertex_groups:
            garment.vertex_groups.new(name=group.name)
        for target, source in enumerate(used):
            for group in body.data.vertices[source].groups:
                garment.vertex_groups[group.group].add([target], group.weight, 'REPLACE')
        previous_active = bpy.context.view_layer.objects.active
        bpy.context.view_layer.objects.active = garment
        thickness = garment.modifiers.new('Fabric shell and hems', 'SOLIDIFY')
        thickness.thickness = .001
        thickness.offset = -1
        thickness.use_even_offset = True
        bpy.ops.object.modifier_apply(modifier=thickness.name)
        bpy.context.view_layer.objects.active = previous_active
        mesh = garment.data
        modifier = garment.modifiers.new('Shared body rig', 'ARMATURE')
        modifier.object = rig
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        for polygon in polygons:
            polygon.material_index = covered_index
        results.append({'name': name, 'vertices': len(mesh.vertices), 'faces': len(mesh.polygons), 'offsetMeters': .003,
                        'maximumOffsetMeters': .008, 'thicknessMeters': .001,
                        'maximumHandInfluence': hand_influence})
    return results
