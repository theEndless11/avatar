"""Sparse multiview fit to manually marked sculpt screenshots. Run in Blender."""
from pathlib import Path
import json
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

folder = Path(__file__).resolve().parent/'output/candidate-review/824559fa313d/front-fit'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(folder/'profile.glb'))
scene = bpy.context.scene
head = bpy.data.objects['Imported face']
# Review coordinates, in pixels at the original inspection scale.
def local(obj):
    return np.array([obj.matrix_world @ v.co for v in obj.data.vertices])@basis+origin

basis = np.array([[340.8,0,0],[0,-10.224,-340.8],[0,-340.8,0]])
origin = np.array([397.378,393.305,6.05])
hp = local(head)
tree = BVHTree.FromPolygons(hp.tolist(),[tuple(f.vertices) for f in head.data.polygons])
def on_face(x,y):
    hit = tree.ray_cast(Vector((x,y,400)),Vector((0,0,-1)))[0]
    if hit is None:
        raise ValueError((x,y))
    return tuple(hit)

# Anchors on the local bust, in the order used below. L/R refer to image sides.
names = 'eyeL eyeR nose lip chin earL earR lobeL lobeR browL browR cornerL cornerR hair'.split()
initial = np.array([on_face(x,y) for x,y in [(290,263),(424,263),(345,333),(349,385),
    (354,462),(222,277),(538,278),(234,330),(519,331),(290,231),(422,231),
    (295,382),(404,382),(365,126)]])
# Image landmarks at the original chat attachment resolutions.
# A missing landmark is occluded or ambiguous. Never substitute the other side.
views = {
 'front':(12,0,[(268,220),(388,220),(331,295),(326,333),(326,410),(177,236),(443,236),(190,289),(429,292),(268,193),(387,193),(275,327),(373,327),(326,88)]),
 'low':(-4,-9,[(230,187),(346,187),(285,244),(285,293),(284,372),(166,234),(423,234),(175,281),(409,282),(230,156),(344,156),(237,289),(334,290),(289,59)]),
 'profileR':(85,0,[(435,244),None,(469,304),(433,346),(410,416),(286,265),None,(302,315),None,(436,217),None,(415,342),None,(425,104)]),
 'profileL':(-67,0,[None,(185,236),(97,292),(139,336),(159,398),None,(363,260),None,(343,308),None,(180,207),None,(178,335),(146,104)]),
 'highL':(-52,22,[None,(201,287),(116,329),(162,362),(188,421),None,(388,296),None,(367,344),None,(199,258),None,(202,361),(180,147)]),
 'highR':(53,23,[(439,301),None,(526,344),(483,390),(453,446),(245,304),None,(269,356),None,(440,272),None,(437,391),None,(459,148)]),
 'held_out':(10,30,[(256,357),(370,331),(321,437),(334,456),(338,486),(174,273),None,(199,328),None,(258,335),(370,311),(295,442),(369,434),(338,228)])
}
def rotation(a,b,c):
    s,t,r = np.sin([a,b,c])
    u,v,w = np.cos([a,b,c])
    return np.array([[w,-r],[r,w]])@np.array([[1,0,0],[0,v,t]])@np.array([[u,0,s],[0,1,0],[-s,0,u]])

def camera(p,view):
    yaw,pitch,marks = view
    ids = np.array([i for i,m in enumerate(marks) if m])
    obs = np.array([marks[i] for i in ids],float)
    guess = np.radians([yaw,pitch,0])
    def solve(a):
        R = rotation(*a)
        x = p[ids]@R.T
        q = x-x.mean(0)
        k = (q*(obs-obs.mean(0))).sum()/(q*q).sum()
        off = obs.mean(0)-k*x.mean(0)
        return (x*k+off-obs).flatten(),R*k,off
    a = guess.copy()
    for _ in range(18):
        err = solve(a)[0]
        J = np.stack([(solve(a+delta)[0]-err)/.0001 for delta in np.eye(3)*.0001],axis=1)
        step = np.linalg.solve(J.T@J+1500*np.eye(3),J.T@err+1500*(a-guess))
        a -= step.clip(-.12,.12)
    err,M,off = solve(a)
    return ids,err.reshape(-1,2),M,off,a

def kernel(x):
    return np.exp(-np.sum(((x[:,None,:]-initial)/[65,60,70])**2,axis=2)/2)
K = kernel(initial)
# The fit is regularized in 3D to avoid independently shifting the two camera axes.
weights = np.zeros_like(initial)
for _ in range(10):
    data,goals = [],[]
    for key,v in views.items():
        if key=='held_out':
            continue
        idx,err,M,off,_ = camera(initial+K@weights,v)
        data.append(np.kron(K[idx],M))
        goals.append((K[idx]@weights@M.T-err).ravel())
    A = np.vstack(data)
    weights = np.linalg.solve(A.T@A+np.kron(K,np.eye(3))*.65+.04*np.eye(A.shape[1]),A.T@np.concatenate(goals)).reshape(-1,3)

def score(p):
    scores = {}
    for key,v in views.items():
        ids,err,M,off,a = camera(p,v)
        scores[key] = dict(count=len(ids),mean_pixels=round(float(np.linalg.norm(err,axis=1).mean()),2),
                           camera_angles=np.degrees(a).round(2).tolist())
    return scores
import sys
if '--check-video' in sys.argv:
    # Never add the video measurements to the optimization above.
    tests = {
        37:(0,12,[(296,248),(415,248),(355,330),(355,363),(355,435),(218,245),(486,245),(231,294),(474,294),(296,222),(415,222),(304,350),(407,350),(355,112)]),
        39:(84,6,[(531,241),None,(589,294),(542,344),(526,405),(350,272),None,(372,317),None,(533,211),None,(520,340),None,(532,97)]),
        44:(-78,6,[None,(253,229),(209,283),(251,329),(266,388),None,(422,260),None,(399,306),None,(252,204),None,(265,327),(255,98)])
    }
    validation = {}
    for second,test in tests.items():
        entry = validation[second] = {}
        for label,pts in [('before',initial),('after',initial+K@weights)]:
            ids,err,M,off,a = camera(pts,test)
            entry[label] = dict(mean_pixels=round(float(np.linalg.norm(err,axis=1).mean()),2),
                                projected=(pts[ids]@M.T+off).round(2).tolist())
            entry['observed'] = [test[2][i] for i in ids]
            entry['names'] = [names[i] for i in ids]
        print(second,entry['before']['mean_pixels'],entry['after']['mean_pixels'])
    (Path(__file__).resolve().parent/'output/rotation-review/check.json').write_text(json.dumps(validation,indent=2))
    sys.exit(0)
report = dict(before=score(initial),after=score(initial+K@weights),
              landmarks=names,offsets=(K@weights).round(2).tolist())
print('SCORES',[(k,v['mean_pixels'],report['after'][k]['mean_pixels']) for k,v in report['before'].items()],flush=True)
(folder/'sculpt-fit.json').write_text(json.dumps(report,indent=2))
for part in scene.objects:
    if part.type!='MESH':
        continue
    xyz = local(part)
    for block in np.array_split(xyz,1+len(xyz)//12000):
        block += kernel(block)@weights
    inv = part.matrix_world.inverted()
    part.data.vertices.foreach_set('co',np.array([inv@Vector(p) for p in (xyz-origin)@np.linalg.inv(basis)],dtype=np.float32).flatten())
    part.data.update()
bpy.ops.export_scene.gltf(filepath=str(folder/'sculpt-fit.glb'),export_format='GLB')
