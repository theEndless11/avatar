"""Reconstruct an independent visual hull from the recorded turntable."""
from pathlib import Path
import os,sys,json
os.environ['OPENBLAS_NUM_THREADS']='1'
base=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'tools/sculpt-deps'))
import numpy as np
import cv2 as cv
from scipy.ndimage import gaussian_filter,map_coordinates
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
import trimesh
out=base/'output/sculpt-rebuild'
out.mkdir(exist_ok=True)
# approximate yaw from nose, ear, ponytail and shoulder locations
angles={62:0,1:14,2:35,3:43,4:54,5:70,63:88,6:104,7:116,8:125,64:132,65:143,66:157,67:168,9:178,10:188,11:201,12:213,13:237,14:255,74:272,15:286,16:309,17:333,61:344}
test=[3,10,17]
train=[i for i in angles if i not in test]
img={};mask={};sdf={}
def border(m):
    return np.vstack(cv.findContours(m,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_NONE)[0]).reshape(-1,2)
for i in angles:
    a=cv.imread(str(base/f'output/rotation-review/view-{i:03d}.png'),0)
    img[i]=a.astype('f')
    rgb=cv.imread(str(base/f'output/rotation-review/view-{i:03d}.png'))
    b=np.uint8((a>48)|((np.ptp(rgb,axis=-1)>9)&(a>24)))
    b[:190,:115]=0
    b=cv.morphologyEx(b,cv.MORPH_OPEN,np.ones((5,5),'uint8'))
    top=np.argmax(b.sum(1)>30)
    b=cv.morphologyEx(b,cv.MORPH_CLOSE,cv.getStructuringElement(2,(21,21)))
    b[:top]=0
    c=[p for p in cv.findContours(b,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0] if cv.contourArea(p)>5000]
    m=cv.drawContours(b*0,c,-1,1,-1)
    mask[i]=m=cv.morphologyEx(m,cv.MORPH_CLOSE,np.ones((9,9),'uint8'))
    sdf[i]=cv.distanceTransform(m,2,5)-cv.distanceTransform(1-m,2,5)
def project(v,p):
    a,b=np.deg2rad(p[:2])
    x,y,z=v.T
    u=np.cos(a)*x+np.sin(a)*z
    d=np.cos(a)*z-np.sin(a)*x
    h=np.cos(b)*y+np.sin(b)*d
    depth=np.cos(b)*d-np.sin(b)*y
    k=p[4]/(1-depth/2600)
    return np.column_stack((u*k+p[2],h*k+p[3])),depth
def grid(step):
    axes=[np.arange(-r,r+step,step,dtype='f') for r in (365,406,268)]
    return np.stack(np.meshgrid(*axes,indexing='ij'),-1)
def volume(g,poses):
    field=np.empty(g.shape[:-1],'f')
    for j in range(0,len(g),10):
        xyz=g[j:j+10].reshape(-1,3)
        worst=second=np.full(len(xyz),999,'f')
        for i in train:
            uv,_=project(xyz,poses[i])
            u,v=np.rint(uv).astype('i').T
            dist=sdf[i][v.clip(0,761),u.clip(0,821)]
            second=np.minimum(second,np.maximum(worst,dist))
            worst=np.minimum(worst,dist)
        field[j:j+10]=(.55*worst+.45*second).reshape(field[j:j+10].shape)
    field[:,[0,-1],:]=-10
    return field
def surface(step,poses):
    g=grid(step)
    f=volume(g,poses)
    if step<=3:
        np.save(out/'field.npy',f)
    v,t,_,_=marching_cubes(gaussian_filter(f,.72),0)
    return v*step+g[0,0,0],t
def align(v,i,p,origin):
    uv,_=project(v,p)
    # Re-establish silhouette correspondences at each iteration.
    xy=np.rint(uv).astype(int)
    m=np.zeros_like(mask[i])
    m[xy[:,1].clip(0,761),xy[:,0].clip(0,821)]=1
    m=cv.morphologyEx(m,cv.MORPH_CLOSE,np.ones((15,15),'uint8'))
    e=border(m)[::3]
    e=e[e[:,1]<752]
    pts=v[cKDTree(uv).query(e)[1]].astype(float)
    target=border(mask[i])
    target=target[target[:,1]<752][::3]
    idx=cKDTree(e).query(target)[1]
    def residual(q):
        uv,_=project(pts,q)
        d=map_coordinates(sdf[i],uv[:,::-1].T,order=1,mode='nearest',output=float)
        prior=(q-origin)/[9,6,6,5,.02]
        return np.r_[d, .65*(uv[idx]-target).flatten(),np.tile(prior*3,30)]
    return least_squares(residual,p,loss='soft_l1',f_scale=7,max_nfev=10).x
def calibrate():
    initial={i:np.array([float(a),6 if i!=61 else 11,396,380,1]) for i,a in angles.items()}
    poses=initial.copy()
    for k in range(12):
        v,_=surface(6 if k<6 else 4.5,poses)
        for i in angles:
            poses[i]=align(v,i,poses[i],initial[i])
    np.savez(out/'cameras.npz',**{str(i):p for i,p in poses.items()})
    for i,p in poses.items(): print(i,p.round(2))
def validate(v,poses):
    rows=[];stats={}
    for i in angles:
        uv,_=project(v,poses[i])
        x,y=np.rint(uv).astype(int).T
        a=np.zeros_like(mask[i])
        a[y.clip(0,761),x.clip(0,821)]=1
        a=cv.morphologyEx(a,cv.MORPH_CLOSE,np.ones((8+1,9),'uint8'))
        m=mask[i]
        score=float((a&m).sum()/(a|m).sum())
        stats[i]=dict(iou=score,held_out=i in test,camera=poses[i].tolist())
        b=cv.cvtColor(np.uint8(img[i]),cv.COLOR_GRAY2BGR)
        b[(m>a)]=(10,60,250);b[(a>m)]=(240,180,20)
        cv.putText(b,f'{i}  {score:.3f}',(30,74),0,1.7,(250,250,250),3)
        rows.append(cv.resize(b,(246,228)))
    cv.imwrite(str(out/'audit.jpg'),np.vstack([np.hstack(rows[k:k+5]) for k in range(0,25,5)]))
    (out/'audit.json').write_text(json.dumps(stats,indent=2))
if __name__=='__main__':
    if 'fit' in sys.argv:calibrate()
    poses={int(k):v for k,v in np.load(out/'cameras.npz').items()}
    step=float(sys.argv[-1])
    v,t=surface(step,poses)
    validate(v,poses)
    np.savez(out/'raw.npz',vertices=v,faces=t)
    print(len(v),len(t))
