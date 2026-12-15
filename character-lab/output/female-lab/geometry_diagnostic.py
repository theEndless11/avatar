import ast
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import math
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'source'
before = hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
tree = ast.parse((ROOT / 'build_female_lab.py').read_text())
for node in tree.body:
    if isinstance(node, ast.FunctionDef) and node.name in ['read_obj', 'fit_proxy', 'world']:
        exec(compile(ast.Module(body=[node], type_ignores=[]), '<build-functions>', 'exec'))
vertices, uvs, faces, groups = read_obj(SOURCE / 'base.obj')
original_vertices = [point.copy() for point in vertices]
for line in (SOURCE / 'female/female.target').read_text().splitlines():
    fields = line.split()
    if len(fields) == 4 and not fields[0].startswith('#'):
        vertices[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
floor = min(vertices[index].y for index in groups['body'])
scale = 1.67 / (max(vertices[index].y for index in groups['body']) - floor)

def bounds(points):
    return [[round(min(point[axis] for point in points)*1000, 4), round(max(point[axis] for point in points)*1000, 4)] for axis in range(3)]

def components(mesh):
    neighbors = defaultdict(set)
    for edge in mesh.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    remaining = set(range(len(mesh.vertices)))
    result = []
    while remaining:
        visited = {remaining.pop()}
        queue = list(visited)
        for current in queue:
            added = neighbors[current] & remaining
            remaining.difference_update(added)
            visited.update(added)
            queue.extend(added)
        result.append(visited)
    return result

def mesh_report(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    counts = Counter(tuple(sorted((polygon.vertices[offset], polygon.vertices[(offset+1)%len(polygon.vertices)]))) for polygon in mesh.polygons for offset in range(len(polygon.vertices)))
    weights = defaultdict(list)
    for vertex in mesh.vertices:
        for entry in vertex.groups:
            weights[obj.vertex_groups[entry.group].name].append(entry.weight)
    result = {'vertices':len(mesh.vertices),'faces':len(mesh.polygons), 'bounds_mm':bounds([vertex.co for vertex in mesh.vertices]), 'boundary_edges':sum(count==1 for count in counts.values()), 'nonmanifold_edges':sum(count>2 for count in counts.values()), 'weights':{name:{'count':len(values),'min':min(values),'max':max(values),'mean_all':sum(values)/len(mesh.vertices)} for name, values in weights.items()},'components':[]}
    for component in components(mesh):
        triangles = [triangle for triangle in mesh.loop_triangles if triangle.vertices[0] in component]
        volume = sum(mesh.vertices[triangle.vertices[0]].co.dot(mesh.vertices[triangle.vertices[1]].co.cross(mesh.vertices[triangle.vertices[2]].co))/6 for triangle in triangles)
        result['components'].append({'vertices':len(component),'bounds_mm':bounds([mesh.vertices[index].co for index in component]),'signed_volume_mm3':volume*1e9})
    result['normal_area'] = {label:sum(polygon.area for polygon in mesh.polygons if polygon.normal[axis]*sign>.7)/sum(polygon.area for polygon in mesh.polygons) for label,axis,sign in [('up',2,1),('down',2,-1),('forward',1,-1),('back',1,1)]}
    return result

report = {'scale':scale,'objects':{},'proxies':{},'helper_target_changes':{}}
for name in ['helper-upper-teeth','helper-lower-teeth','helper-tongue']:
    if name in groups:
        deltas = [(vertices[index]-original_vertices[index]).length*scale*1000 for index in groups[name]]
        report['helper_target_changes'][name] = {'count':len(deltas),'changed':sum(value>1e-6 for value in deltas),'max_mm':max(deltas)}
for asset in ['teeth_base','tongue01']:
    positions, coordinates, polygons, mappings = fit_proxy(f'mouth/{asset}/{asset}.obj', f'mouth/{asset}/{asset}.mhclo')
    raw, unused, unused_faces, unused_groups = read_obj(SOURCE / f'mouth/{asset}/{asset}.obj')
    entry = {'mapping_count':len(mappings),'negative_mapping_weights':sum(amount<0 for mapping in mappings for reference,amount in mapping),'raw_world_bounds_mm':bounds([world(point) for point in raw]),'fitted_bounds_mm':bounds([world(point) for point in positions]),'raw_to_fit_max_mm':max((positions[index]-raw[index]).length*scale*1000 for index in range(len(raw)))}
    entry['scales'] = {}
    for line in (SOURCE/f'mouth/{asset}/{asset}.mhclo').read_text().splitlines():
        fields=line.split()
        if fields and fields[0] in ['x_scale','y_scale','z_scale']:
            axis='xyz'.index(fields[0][0])
            entry['scales'][fields[0]]=abs(vertices[int(fields[1])][axis]-vertices[int(fields[2])][axis])/float(fields[3])
    if asset=='teeth_base':
        lower=[sum(amount for reference,amount in mapping if reference in groups['helper-lower-teeth'])>.5 for mapping in mappings]
        entry['mixed_faces']=sum(0<sum(lower[index] for index,uv in face)<len(face) for face in polygons)
        selections=[('Female_UpperTeeth',[face for face in polygons if sum(lower[index] for index,uv in face)<=len(face)/2]),('Female_LowerTeeth',[face for face in polygons if sum(lower[index] for index,uv in face)>len(face)/2])]
    else:
        selections=[('Female_Tongue',polygons)]
    entry['saved_fit_errors_mm']={}
    for name, selected in selections:
        indices=sorted({index for face in selected for index,uv in face})
        obj=bpy.data.objects[name]
        entry['saved_fit_errors_mm'][name]=max((obj.data.vertices[index].co-world(positions[original])).length*1000 for index,original in enumerate(indices)) if len(indices)==len(obj.data.vertices) else 'topology differs'
        report['objects'][name]=mesh_report(obj)
    if asset=='teeth_base':
        normal_tests={}
        for name, selected in selections:
            used_indices=sorted({index for face in selected for index,uv in face})
            remap={original:index for index,original in enumerate(used_indices)}
            obj=bpy.data.objects[name]
            mesh=bpy.data.meshes.new('Temporary source normals')
            mesh.from_pydata([world(raw[index]) for index in used_indices],[],[[remap[index] for index,uv in face] for face in selected])
            mesh.update()
            angles=[math.degrees(first.normal.angle(second.normal)) for first,second in zip(mesh.polygons,obj.data.polygons)]
            normal_tests[name]={'over_90_degree_changes':sum(angle>90 for angle in angles),'max_change_degrees':max(angles),'mean_change_degrees':sum(angles)/len(angles)}
            central=min((component for component in components(obj.data) if len(component)==63),key=lambda component:abs(sum(obj.data.vertices[index].co.x for index in component)/len(component)))
            center=sum((obj.data.vertices[index].co for index in central),Vector())/len(central)
            radial=[polygon.normal.dot((polygon.center-center).normalized()) for polygon in obj.data.polygons if polygon.vertices[0] in central]
            normal_tests[name]['central_crown_radial_normal_positive']=sum(value>0 for value in radial)
            normal_tests[name]['central_crown_radial_normal_negative']=sum(value<0 for value in radial)
            bpy.data.meshes.remove(mesh)
        entry['normals']=normal_tests
    report['proxies'][asset]=entry

rig=bpy.data.objects['FemaleRig']
rig.animation_data_clear()
for pose in rig.pose.bones:
    pose.matrix_basis.identity()
report['tongue_bone_ancestry']={group.name:[bone.name for bone in rig.data.bones[group.name].parent_recursive] for group in bpy.data.objects['Female_Tongue'].vertex_groups}
body=bpy.data.objects['Female_Surface']
used=sorted(groups['body'])
definitions=json.loads((SOURCE/'female/rig.default.json').read_text())
landmarks={name:used.index(definitions[name]['tail']['vertex_index']) for name in ['oris01','oris05']}
report['shapes']={shape.name:{'saved_value':shape.value,'max_delta_mm':max((point.co-body.data.shape_keys.key_blocks['Basis'].data[index].co).length*1000 for index,point in enumerate(shape.data))} for shape in body.data.shape_keys.key_blocks if shape.name in ['UpperLipRaise','LipSeal']}
for obj in bpy.data.objects:
    if obj.type=='MESH' and obj.data.shape_keys:
        for shape in obj.data.shape_keys.key_blocks:
            shape.value=0
report['poses']={}
for angle, raise_value in [(0,0),(.12,0),(.2,0),(.2,1)]:
    body.data.shape_keys.key_blocks['UpperLipRaise'].value=raise_value
    rig.pose.bones['jaw'].rotation_mode='XYZ'
    rig.pose.bones['jaw'].rotation_euler.x=angle
    bpy.context.view_layer.update()
    graph=bpy.context.evaluated_depsgraph_get()
    entry={}
    trees={}
    for name in ['Female_Surface','Female_UpperTeeth','Female_LowerTeeth','Female_Tongue']:
        obj=bpy.data.objects[name].evaluated_get(graph)
        mesh=obj.to_mesh()
        points=[obj.matrix_world@vertex.co for vertex in mesh.vertices]
        entry[name]={'bounds_mm':bounds(points)}
        if name=='Female_Surface':
            entry['lip_landmarks_mm']={label:list(points[index]*1000) for label,index in landmarks.items()}
        trees[name]=BVHTree.FromPolygons(points,[list(polygon.vertices) for polygon in mesh.polygons])
        obj.to_mesh_clear()
    hits=Counter()
    for horizontal in range(-24,25):
        for height in range(1480,1541):
            origin=Vector((horizontal/1000,-.4,height/1000))
            candidates=[]
            for name,tree in trees.items():
                location,normal,index,distance=tree.ray_cast(origin,Vector((0,1,0)))
                if location is not None:
                    candidates.append((distance,name))
            if candidates:
                hits[min(candidates)[1]]+=1
    entry['front_orthographic_first_hit_counts_1mm_grid']=dict(hits)
    entry['center_rays']=[]
    for height in [1488,1492,1496,1498,1500,1502,1504,1506]:
        sample={'z_mm':height}
        for name,tree in trees.items():
            location,normal,index,distance=tree.ray_cast(Vector((.003,-.4,height/1000)),Vector((0,1,0)))
            if location is not None:
                sample[name]={'y_mm':location.y*1000,'normal':list(normal),'face':index}
        entry['center_rays'].append(sample)
    report['poses'][f'{angle}_raise_{raise_value}']=entry
report['blend_unchanged']=before==hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
print('GEOMETRY_DIAGNOSTIC='+json.dumps(report))
