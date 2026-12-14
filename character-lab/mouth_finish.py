"""Offline material and cavity-occlusion preparation for the local mouth rig."""
import math
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def finish_dental_materials(arches):
    enamel = bpy.data.materials.new('Ivory enamel')
    enamel.use_nodes = True
    shader = enamel.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.58, .53, .43, 1)
    shader.inputs['Roughness'].default_value = .28
    counts = {}
    for arch in arches:
        material = arch.data.materials[0]
        texture = next(node.image for node in material.node_tree.nodes if node.type == 'TEX_IMAGE')
        pixels = list(texture.pixels)
        width, height = texture.size
        arch.data.materials.append(enamel)
        layer = arch.data.uv_layers.active
        teeth = 0
        for polygon in arch.data.polygons:
            colors = []
            for loop in polygon.loop_indices:
                uv = layer.data[loop].uv
                offset = (min(height - 1, max(0, int(uv.y * height))) * width + min(width - 1, max(0, int(uv.x * width)))) * 4
                colors.append(pixels[offset:offset + 3])
            red = sum(color[0] for color in colors)
            green = sum(color[1] for color in colors)
            if red < green * 1.3:
                polygon.material_index = 1
                teeth += 1
        connected = {vertex.index: [] for vertex in arch.data.vertices}
        for polygon in arch.data.polygons:
            for index in polygon.vertices:
                connected[index].append(polygon.index)
        remaining = set(range(len(arch.data.polygons)))
        while remaining:
            component, queue = set(), [remaining.pop()]
            while queue:
                index = queue.pop()
                component.add(index)
                for vertex in arch.data.polygons[index].vertices:
                    for neighbor in connected[vertex]:
                        if neighbor in remaining:
                            remaining.remove(neighbor)
                            queue.append(neighbor)
            enamel_count = sum(arch.data.polygons[index].material_index == 1 for index in component)
            material_index = int(enamel_count > len(component) / 2)
            for index in component:
                arch.data.polygons[index].material_index = material_index
        teeth = sum(polygon.material_index == 1 for polygon in arch.data.polygons)
        counts[arch.name] = {'enamel_faces': teeth, 'gingiva_faces': len(arch.data.polygons) - teeth}
        modifier = arch.modifiers.new('Dental surface refinement', 'SUBSURF')
        modifier.levels = 1
        bpy.context.view_layer.objects.active = arch
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    return counts


def bake_cavity_occlusion(objects, rig, scene, samples=48):
    rig['jaw'] = .5
    rig.update_tag()
    scene.frame_set(2)
    graph = bpy.context.evaluated_depsgraph_get()
    evaluated = {obj.name: obj.evaluated_get(graph).to_mesh() for obj in objects}
    points, faces = [], []
    for obj in objects:
        mesh = evaluated[obj.name]
        start = len(points)
        points.extend(obj.matrix_world @ vertex.co for vertex in mesh.vertices)
        faces.extend([start + index for index in polygon.vertices] for polygon in mesh.polygons)
    tree = BVHTree.FromPolygons(points, faces)
    stats = {}
    for obj in objects:
        mesh = evaluated[obj.name]
        assert len(mesh.vertices) == len(obj.data.vertices)
        attribute = obj.data.color_attributes.new(name='CavityAO', type='FLOAT_COLOR', domain='POINT')
        values = []
        for vertex, color in zip(mesh.vertices, attribute.data):
            point = obj.matrix_world @ vertex.co
            amount = 1.
            if abs(point.x) < .05 and .35 < point.z < .425 and -.17 < point.y < -.025:
                normal = (obj.matrix_world.to_3x3() @ vertex.normal).normalized()
                tangent = normal.cross(Vector((0, 0, 1)))
                if tangent.length < .01:
                    tangent = normal.cross(Vector((0, 1, 0)))
                tangent.normalize()
                bitangent = normal.cross(tangent)
                occluded = 0
                for sample in range(samples):
                    radius = math.sqrt((sample + .5) / samples)
                    angle = sample * math.pi * (3 - math.sqrt(5))
                    direction = tangent * (radius * math.cos(angle)) + bitangent * (radius * math.sin(angle)) + normal * math.sqrt(1 - radius * radius)
                    hit, _, _, distance = tree.ray_cast(point + normal * .00015, direction, .12)
                    if hit is not None:
                        occluded += 1 - (distance / .12) ** 2
                amount = max(.035, 1 - .965 * occluded / samples)
            color.color = (amount, amount, amount, 1)
            values.append(amount)
        stats[obj.name] = {'minimum': min(values), 'mean': sum(values) / len(values), 'vertices': len(values)}
        for material in obj.data.materials:
            nodes, links = material.node_tree.nodes, material.node_tree.links
            if nodes.get('Mouth cavity occlusion'):
                continue
            shader = nodes.get('Principled BSDF')
            if shader is None:
                continue
            base = shader.inputs['Base Color']
            original = base.links[0].from_socket if base.is_linked else None
            multiply = nodes.new('ShaderNodeMix')
            multiply.name = 'Mouth cavity occlusion'
            multiply.data_type = 'RGBA'
            multiply.blend_type = 'MULTIPLY'
            multiply.inputs[0].default_value = 1
            if original:
                links.new(original, multiply.inputs[6])
            else:
                multiply.inputs[6].default_value = base.default_value
            attribute_node = nodes.new('ShaderNodeVertexColor')
            attribute_node.layer_name = 'CavityAO'
            links.new(attribute_node.outputs['Color'], multiply.inputs[7])
            links.new(multiply.outputs[2], base)
        obj.evaluated_get(graph).to_mesh_clear()
    rig['jaw'] = 0.
    rig.update_tag()
    scene.frame_set(1)
    return {'samples_per_vertex': samples, 'bake_jaw': .5, 'meshes': stats, 'limitation': 'Static occlusion at a reference opening; not dynamic contact or lighting.'}
