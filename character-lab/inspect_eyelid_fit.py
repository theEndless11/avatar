from pathlib import Path
import hashlib
import json
import sys
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
from lip_surface import edge_contact_checks
OUTPUT=ROOT/'output/articulation'
bpy.ops.wm.open_mainfile(filepath=str(OUTPUT/'articulation.blend'))
body=bpy.data.objects['Aster_Bust']
metadata=json.loads((OUTPUT/'rig.json').read_text())['eyelids']
basis=body.data.shape_keys.key_blocks['Basis']
body.data.calc_loop_triangles()
triangles=[tuple(triangle.vertices) for triangle in body.data.loop_triangles]
def points_at(amount):
    position=amount*4
    result=[vertex.co.copy() for vertex in basis.data]
    for step in range(1,5):
        weight=max(0,1-abs(position-step))
        if weight:
            shape=body.data.shape_keys.key_blocks['Blink_'+str(step)]
            for index,point in enumerate(result): point+=(shape.data[index].co-basis.data[index].co)*weight
    return result
baseline=BVHTree.FromPolygons(points_at(0),triangles,all_triangles=True)
report={'asset_sha256':hashlib.sha256((OUTPUT/'articulation.glb').read_bytes()).hexdigest(),'eyes':{},'limitations':'Front-view ray coverage and rim samples only; not self-collision, tissue mechanics or gaze clearance certification.'}
closed=points_at(1)
tree=BVHTree.FromPolygons(closed,triangles,all_triangles=True)
sampled_trees=[BVHTree.FromPolygons(points_at(step/16),triangles,all_triangles=True) for step in range(17)]
for name,arcs in metadata['eyes'].items():
    eye=bpy.data.objects[name]
    eye.data.calc_loop_triangles()
    eye_tree=BVHTree.FromPolygons([eye.matrix_world@vertex.co for vertex in eye.data.vertices],[tuple(triangle.vertices) for triangle in eye.data.loop_triangles],all_triangles=True)
    visible=uncovered=0
    visible_samples=[0]*17
    center=eye.location
    for column in range(61):
        for row in range(41):
            origin=Vector((center.x-.02+.04*column/60,-.3,center.z-.015+.03*row/40))
            direction=Vector((0,1,0))
            eye_hit=eye_tree.ray_cast(origin,direction)[0]
            base_hit=baseline.ray_cast(origin,direction)[0]
            if eye_hit is not None and (base_hit is None or eye_hit.y<base_hit.y-.0001):
                visible+=1
                for step,sampled_tree in enumerate(sampled_trees):
                    sampled_hit=sampled_tree.ray_cast(origin,direction)[0]
                    if sampled_hit is None or sampled_hit.y>eye_hit.y-.0001: visible_samples[step]+=1
                hit=tree.ray_cast(origin,direction)[0]
                if hit is None or hit.y>eye_hit.y-.0001: uncovered+=1
    gap=edge_contact_checks(arcs['upper'],arcs['lower'],dict(enumerate(closed)))
    report['eyes'][name]={'neutral_visible_rays':visible,'uncovered_at_closure':uncovered,'visible_rays_at_sixteenth_steps':visible_samples,**gap}
report['maximum_lower_face_motion_mm']=max((point-basis.data[index].co).length*1000 for index,point in enumerate(closed) if basis.data[index].co.z<.43)
(OUTPUT/'eyelid-inspection.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report))
if '--check' in sys.argv:
    assert report['maximum_lower_face_motion_mm']==0
    assert all(eye['neutral_visible_rays']>100 and eye['uncovered_at_closure']==0 and eye['maximum_edge_gap_mm']<.2 for eye in report['eyes'].values()),'Eyelid coverage or closure gap failed.'
    assert all(all(second<=first for first,second in zip(eye['visible_rays_at_sixteenth_steps'],eye['visible_rays_at_sixteenth_steps'][1:])) for eye in report['eyes'].values()),'Eye coverage reopens during closure.'
