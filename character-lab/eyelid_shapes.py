import bmesh
from mathutils import Vector
from lip_surface import spread_constraints


def eyelid_loop(mesh, center):
    topology = bmesh.new()
    topology.from_mesh(mesh)
    topology.verts.ensure_lookup_table()
    seeds = sorted([vertex for vertex in topology.verts if abs(vertex.co.x-center.x)<.006 and center.z<vertex.co.z<center.z+.012 and vertex.co.y<center.y], key=lambda vertex: (vertex.co.x-center.x)**2+(vertex.co.z-center.z-.005)**2)[:60]
    candidates = {}
    for start in seeds:
        for initial in start.link_edges:
            current, edge = start, initial
            indices = [start.index]
            for _ in range(150):
                current = edge.other_vert(current)
                if current == start:
                    points = [topology.verts[index].co for index in indices]
                    width = max(point.x for point in points)-min(point.x for point in points)
                    height = max(point.z for point in points)-min(point.z for point in points)
                    if 40<len(indices)<80 and .020<width<.04 and .003<height<.022 and min(point.y for point in points)<center.y-.009:
                        candidates[tuple(sorted(indices))] = (height, indices)
                    break
                indices.append(current.index)
                following = [candidate for candidate in current.link_edges if candidate != edge and not any(face in edge.link_faces for face in candidate.link_faces)]
                if len(following)!=1: break
                edge=following[0]
    topology.free()
    if not candidates: raise ValueError('No supported eyelid contour found.')
    indices = min(candidates.values(), key=lambda item:item[0])[1]
    left = min(range(len(indices)),key=lambda index:mesh.vertices[indices[index]].co.x)
    indices = indices[left:]+indices[:left]
    right = max(range(len(indices)),key=lambda index:mesh.vertices[indices[index]].co.x)
    arcs = [indices[:right+1],[indices[0]]+list(reversed(indices[right:]))]
    return sorted(arcs,key=lambda arc:sum(mesh.vertices[index].co.z for index in arc)/len(arc),reverse=True)


def add_eyelid_shapes(body, eyes):
    points = [vertex.co.copy() for vertex in body.data.vertices]
    adjacency = [set() for _ in points]
    for edge in body.data.edges:
        first,second=edge.vertices
        adjacency[first].add(second); adjacency[second].add(first)
    shapes = [body.shape_key_add(name='Blink_'+str(step)) for step in range(1,5)]
    report = {'knots':[.25,.5,.75,1.], 'eyes':{}, 'status':'experimental-surface-fitted-blink'}
    for eye in eyes:
        center = eye.location
        upper,lower=eyelid_loop(body.data,center)
        def sample(arc,horizontal):
            ordered=sorted(arc,key=lambda index:points[index].x)
            for first,second in zip(ordered,ordered[1:]):
                if points[first].x<=horizontal<=points[second].x:
                    return points[first].lerp(points[second],(horizontal-points[first].x)/max(1e-12,points[second].x-points[first].x))
            raise ValueError('Eyelid sample outside contour.')
        constraints={}
        for index in set(upper+lower):
            contact=sample(upper,points[index].x)*.25+sample(lower,points[index].x)*.75
            constraints[index]=contact-points[index]
        region={index for index,point in enumerate(points) if abs(point.x-center.x)<.026 and abs(point.z-center.z)<.025 and point.y<center.y+.001}
        offsets=spread_constraints(points,adjacency,region,constraints)
        clearances={}
        for index in offsets:
            source=points[index]
            hit,location,_,_=eye.ray_cast(Vector((source.x,-.3,source.z))-center,Vector((0,1,0)))
            clearances[index]=location.y+center.y-source.y if hit else 0
        for step,shape in enumerate(shapes,1):
            amount=step/4
            for index,offset in offsets.items():
                if offset.length<1e-9: continue
                point=points[index]+offset*amount
                origin=Vector((point.x,-.3,point.z))-center
                hit,location,_,_=eye.ray_cast(origin,Vector((0,1,0)))
                if hit and (index in constraints or clearances[index]>0):
                    distance=min((points[index]-points[rim]).length for rim in constraints)
                    support=min(1,distance/.002)
                    clearance=.0005+.05*max(0,clearances[index])*support
                    point.y=min(point.y,location.y+center.y-clearance)
                shape.data[index].co=point
        report['eyes'][eye.name]={'upper':upper,'lower':lower,'affected_vertices':len(region)}
    report['limitations']='Seeded closure, not validated tissue mechanics or gaze-dependent lid following.'
    return report
