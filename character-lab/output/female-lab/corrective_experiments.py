from pathlib import Path
exec(Path(__file__).with_name('geometry_diagnostic.py').read_text().split("rig=bpy.data.objects['FemaleRig']")[0])

body = bpy.data.objects['Female_Surface']
rig = bpy.data.objects['FemaleRig']
tongue = bpy.data.objects['Female_Tongue']
used = sorted(groups['body'])
source_weights = json.loads((SOURCE / 'female/default_weights.mhw').read_text())['weights']
influences = defaultdict(dict)
for name, entries in source_weights.items():
    for index, weight in entries:
        if weight > 0:
            influences[index][name] = weight
inspection = {}
for polygon_index in [6965, 6925, 6953, 6919, 224, 6851]:
    polygon = body.data.polygons[polygon_index]
    inspection[polygon_index] = [{'body_index':index, 'source_index':used[index], 'source_xyz':list(vertices[used[index]]), 'world_mm':list(body.data.vertices[index].co*1000), 'weights':influences[used[index]]} for index in polygon.vertices]
def smoothstep(low, high, value):
    amount = max(0., min(1., (value-low)/(high-low)))
    return amount*amount*(3-2*amount)

MASK_MODE = 'broad'

def lip_mask(original, depth_end):
    point = vertices[original]
    authored = influences[original]
    upper = authored.get('oris05', 0.) + authored.get('oris03.L', 0.) + authored.get('oris03.R', 0.)
    weight_mask = smoothstep(.35, .85, upper) if MASK_MODE == 'sharp' else max(0.,min(1.,upper))
    height_mask = (1-smoothstep(6.28, 6.40, point.y)) if MASK_MODE != 'broad' else (1-smoothstep(6.24, 6.46, point.y))
    return (weight_mask
            * (1-smoothstep(.10, .26, abs(point.x)))
            * smoothstep(6.08, 6.16, point.y) * height_mask
            * smoothstep(1.20, 1.32, point.z) * (1-smoothstep(1.44, depth_end, point.z)))

rig.animation_data_clear()
for pose in rig.pose.bones:
    pose.matrix_basis.identity()
for obj in bpy.data.objects:
    if obj.type == 'MESH' and obj.data.shape_keys:
        for shape in obj.data.shape_keys.key_blocks:
            shape.value = 0
lip_corrective = body.shape_key_add(name='AuditUpperInnerLip')
tongue_corrective = tongue.shape_key_add(name='AuditTongueLower')
body_basis = [point.co.copy() for point in body.data.shape_keys.key_blocks['Basis'].data]
tongue_basis = [point.co.copy() for point in tongue.data.shape_keys.key_blocks['Basis'].data]
names = ['Female_Surface', 'Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue']
crown_faces = {}
for name in names[1:3]:
    obj = bpy.data.objects[name]
    crown_vertices = set().union(*(component for component in components(obj.data) if len(component)==63))
    crown_faces[name] = {polygon.index for polygon in obj.data.polygons if polygon.vertices[0] in crown_vertices}

def evaluate(angle, raise_value, seal, lift_mm, retract_mm, depth_end, tongue_mm, detail=False, tongue_ramp=(.070,.115)):
    activation = max(0., min(1., angle/.20)) * (1-seal)
    for index, original in enumerate(used):
        lip_corrective.data[index].co = body_basis[index] + Vector((0, retract_mm/1000, lift_mm/1000))*lip_mask(original, depth_end)
    for index, point in enumerate(tongue_basis):
        amount = smoothstep(*tongue_ramp, -point.y)
        tongue_corrective.data[index].co = point + Vector((0, 0, -tongue_mm/1000*amount))
    lip_corrective.value = activation
    tongue_corrective.value = activation
    body.data.shape_keys.key_blocks['UpperLipRaise'].value = raise_value
    body.data.shape_keys.key_blocks['LipSeal'].value = seal
    rig.pose.bones['jaw'].rotation_mode = 'XYZ'
    rig.pose.bones['jaw'].rotation_euler.x = angle
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    trees, points_by_name, faces_by_name = {}, {}, {}
    for name in names:
        obj = bpy.data.objects[name].evaluated_get(graph)
        mesh = obj.to_mesh()
        points = [obj.matrix_world@vertex.co for vertex in mesh.vertices]
        polygons = [list(polygon.vertices) for polygon in mesh.polygons]
        trees[name] = BVHTree.FromPolygons(points, polygons)
        points_by_name[name] = points
        faces_by_name[name] = polygons
        obj.to_mesh_clear()
    hits = Counter()
    for horizontal in range(-24,25):
        for height in range(1480,1541):
            origin = Vector((horizontal/1000, -.4, height/1000))
            candidates = []
            for name, tree in trees.items():
                location, normal, index, distance = tree.ray_cast(origin, Vector((0,1,0)))
                if location is not None:
                    candidates.append((distance, name, index))
            if candidates:
                distance, name, index = min(candidates)
                hits[name] += 1
                if name in crown_faces and index in crown_faces[name]:
                    hits[name+'_crowns'] += 1
    result = {'angle':angle,'raise':raise_value,'seal':seal,'lift_mm':lift_mm,'retract_mm':retract_mm,'depth_end':depth_end,'tongue_mm':tongue_mm,'tongue_ramp':tongue_ramp,'activation':activation,'hits':dict(hits)}
    if detail:
        result['crossing_face_pairs'] = {first+'/'+second:len(trees[first].overlap(trees[second])) for first,second in [('Female_Surface','Female_UpperTeeth'),('Female_Surface','Female_LowerTeeth'),('Female_Tongue','Female_UpperTeeth'),('Female_Tongue','Female_LowerTeeth')]}
        result['points'] = points_by_name
    return result

baseline = evaluate(.20, 1, 0, 0, 0, 1.49, 0, True)
print('BASELINE='+json.dumps({key:value for key,value in baseline.items() if key!='points'}))
import sys
if '--selfcheck' in sys.argv:
    def self_crossings(points, obj, affected):
        polygons = [list(polygon.vertices) for polygon in obj.data.polygons]
        vertex_sets = [set(polygon) for polygon in polygons]
        tree = BVHTree.FromPolygons(points, polygons)
        return {tuple(sorted((first,second))) for first,second in tree.overlap(tree)
                if first!=second and (vertex_sets[first] & affected or vertex_sets[second] & affected)
                and not vertex_sets[first] & vertex_sets[second]}
    for angle,raise_value,seal in [(.05,.25,0),(.1,.5,0),(.2,1,0),(.2,0,0),(.1,.25,.5)]:
        reference=evaluate(angle,raise_value,seal,0,0,1.49,0,True)
        candidate=evaluate(angle,raise_value,seal,3,0,1.49,3,True,(.055,.080))
        results={}
        for name in ['Female_Surface','Female_Tongue']:
            old=reference['points'][name]
            new=candidate['points'][name]
            affected={index for index in range(len(old)) if (new[index]-old[index]).length>1e-8}
            old_crossings=self_crossings(old,bpy.data.objects[name],affected)
            new_crossings=self_crossings(new,bpy.data.objects[name],affected)
            results[name]={'baseline_nonadjacent_pairs':len(old_crossings),'candidate_nonadjacent_pairs':len(new_crossings),'added':len(new_crossings-old_crossings),'removed':len(old_crossings-new_crossings),'added_face_indices':sorted(new_crossings-old_crossings)[:30]}
        print('SELF_CHECK='+json.dumps({'angle':angle,'raise':raise_value,'seal':seal,'results':results}))
    print('BLEND_UNCHANGED='+str(before==hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()))
    raise SystemExit
if '--refine' in sys.argv:
    print('COMPRESSED_FACES='+json.dumps({index:inspection[index] for index in [224,6851]}))
    for MASK_MODE in ['sharp','linear','broad']:
        depth_end=1.49
        for lift_mm in [3,4]:
            candidate = evaluate(.20,1,0,lift_mm,0,depth_end,0,True)
            changes = []
            mesh = body.data
            mesh.calc_loop_triangles()
            reference_points = baseline['points']['Female_Surface']
            candidate_points = candidate['points']['Female_Surface']
            for triangle in mesh.loop_triangles:
                first,second,third = triangle.vertices
                old_normal = (reference_points[second]-reference_points[first]).cross(reference_points[third]-reference_points[first])
                new_normal = (candidate_points[second]-candidate_points[first]).cross(candidate_points[third]-candidate_points[first])
                if old_normal.length>1e-12 and new_normal.length>1e-12:
                    changes.append((math.degrees(old_normal.angle(new_normal)),new_normal.length/old_normal.length,triangle.polygon_index))
            print('REFINED='+json.dumps({'mask_mode':MASK_MODE,'lift_mm':lift_mm,'depth_end':depth_end,'hits':candidate['hits'],'max_normal_angle':max(changes),'min_area_ratio':min(changes,key=lambda entry:entry[1]),'crossings':candidate['crossing_face_pairs']}))
    print('BLEND_UNCHANGED='+str(before==hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()))
    raise SystemExit
for lift_mm in [0,4]:
    for tongue_mm in [2,3,4]:
        result = evaluate(.20, 1, 0, lift_mm, 0, 1.49, tongue_mm, True, (.055,.080))
        print('BROAD_TONGUE_TRIAL='+json.dumps({key:value for key,value in result.items() if key!='points'}))

def compare_geometry(reference, candidate):
    result = {}
    for name in ['Female_Surface','Female_Tongue']:
        obj = bpy.data.objects[name]
        obj.data.calc_loop_triangles()
        old = reference['points'][name]
        new = candidate['points'][name]
        angles, ratios = [], []
        for triangle in obj.data.loop_triangles:
            first, second, third = triangle.vertices
            if max((new[index]-old[index]).length for index in triangle.vertices)<1e-8:
                continue
            old_normal=(old[second]-old[first]).cross(old[third]-old[first])
            new_normal=(new[second]-new[first]).cross(new[third]-new[first])
            if old_normal.length>1e-12 and new_normal.length>1e-12:
                angles.append(math.degrees(old_normal.angle(new_normal)))
                ratios.append(new_normal.length/old_normal.length)
        result[name]={'max_incremental_displacement_mm':max((new[index]-point).length*1000 for index,point in enumerate(old)), 'max_triangle_normal_angle':max(angles,default=0),'triangles_over_90_degrees':sum(angle>90 for angle in angles),'area_ratio_range':[min(ratios,default=1),max(ratios,default=1)]}
    return result

for angle,raise_value,seal in [(0,0,0),(0,0,1),(.05,.25,0),(.1,.5,0),(.2,1,0),(.2,0,0),(.2,0,1),(.1,.25,.5)]:
    reference=evaluate(angle,raise_value,seal,0,0,1.49,0,True)
    candidate=evaluate(angle,raise_value,seal,3,0,1.49,3,True,(.055,.080))
    summary={key:value for key,value in candidate.items() if key!='points'}
    summary['baseline_hits']=reference['hits']
    summary['geometry_comparison']=compare_geometry(reference,candidate)
    print('VALIDATION='+json.dumps(summary))

mask_values=[lip_mask(original,1.49) for original in used]
print('MASK='+json.dumps({'affected_vertices':sum(amount>0 for amount in mask_values),'max':max(mask_values),'source_bounds':[[min(vertices[original][axis] for original in used if lip_mask(original,1.49)>0),max(vertices[original][axis] for original in used if lip_mask(original,1.49)>0)] for axis in range(3)],'polygon_vertices':{polygon_index:[dict(vertex,mask=lip_mask(vertex['source_index'],1.49),lift_mm=3*lip_mask(vertex['source_index'],1.49)) for vertex in entries] for polygon_index,entries in inspection.items()}}))

def oblique_hits(points_by_name, degrees):
    trees = {name:BVHTree.FromPolygons(points_by_name[name],[list(polygon.vertices) for polygon in bpy.data.objects[name].data.polygons]) for name in names}
    angle = math.radians(degrees)
    direction = Vector((math.sin(angle),math.cos(angle),0))
    horizontal_axis = Vector((math.cos(angle),-math.sin(angle),0))
    counts = Counter()
    for horizontal in range(-24,25):
        for height in range(1480,1541):
            origin = Vector((0,-.12,height/1000)) + horizontal_axis*(horizontal/1000) - direction*.3
            candidates = []
            for name,tree in trees.items():
                location,normal,index,distance = tree.ray_cast(origin,direction)
                if location is not None:
                    candidates.append((distance,name,index))
            if candidates:
                distance,name,index = min(candidates)
                counts[name] += 1
                if name in crown_faces and index in crown_faces[name]:
                    counts[name+'_crowns'] += 1
    return dict(counts)

candidate=evaluate(.2,1,0,3,0,1.49,3,True,(.055,.080))
print('OBLIQUE='+json.dumps({degrees:{'baseline':oblique_hits(baseline['points'],degrees),'candidate':oblique_hits(candidate['points'],degrees)} for degrees in [-15,15]}))
print('BLEND_UNCHANGED='+str(before==hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()))
