"""Calibrated two-view crown fit. Coordinates in source pixels, mesh in review units."""
import json
from math import sin,cos,pi
import numpy as np
from mathutils import Vector


def rgb(image):
    w,h = image.size
    values = np.empty(w*h*4,dtype=np.float32)
    image.pixels.foreach_get(values)
    return values.reshape(h,w,4)[::-1,:,:3]


def smooth(x):
    t = np.clip(x,0,1)
    return t*t*(3-2*t)


def blur(a,n):
    p = np.pad(a,[(n,n)]+[(0,0)]*(a.ndim-1),mode='edge')
    return sum(p[j:j+len(a)] for j in range(2*n+1))/(2*n+1)


def features(c):
    return np.concatenate((c, c[...,0:1]-c[...,1:2],c[...,1:2]-c[...,2:3]),axis=-1)


def likelihood(train,query):
    # Regularized Gaussian class model, trained separately for each ray.
    a = features(train)
    d = a-a.mean(axis=1,keepdims=True)
    cov = d.transpose(0,2,1)@d/d.shape[1]+np.eye(5)*.001
    err = features(query)-a.mean(axis=1,keepdims=True)
    return -.5*(np.einsum('nmi,nij,nmj->nm',err,np.linalg.inv(cov),err)
                +np.linalg.slogdet(cov)[1][:,None])


def extract(front,angled):
    # Loose search corridor avoids confusing eyebrows or the background with hair.
    hints = np.array([(390,361),(399,243),(449,136),(522,80),(622,57),
                      (710,54),(811,38),(899,112),(956,222),(986,360)])
    center = np.array([686,376])
    delta = hints-center
    angles = np.linspace(-1.5,1.5,361)
    direction = np.stack((np.sin(angles),-np.cos(angles)),axis=1)
    prior = np.interp(angles,np.arctan2(delta[:,0],-delta[:,1]),np.linalg.norm(delta,axis=1))
    offsets = np.arange(-36,37)
    rays = center+direction[:,None,:]*(prior[:,None,None]+offsets[None,:,None])
    ix,iy = np.rint(rays).astype(int).transpose(2,0,1)
    colors = front[iy.clip(0),ix]
    skin = likelihood(colors[:,:14],colors)
    hair = likelihood(colors[:,54:64],colors)
    odds = np.clip(hair-skin,-6,6)
    cost = np.cumsum(odds,axis=1)+.07*offsets**2
    cost[:,abs(offsets)>23] = 1e5
    penalty = .38*(offsets[:,None]-offsets[None,:])**2
    prev = []
    for i in range(1,len(cost)):
        trans = cost[i-1,:,None]+penalty
        prev.append(trans.argmin(axis=0))
        cost[i] += trans.min(axis=0)
    path = [cost[-1].argmin()]
    for link in prev[::-1]:
        path.append(link[path[-1]])
    choice = np.array(path[::-1])
    roots = blur(rays[np.arange(len(choice)),choice],2)
    # Estimate cross-strand gradients and recover tangent direction near each root.
    lum = front[:435].mean(axis=2)
    gy,gx = np.gradient(lum)
    tangents = []
    for (u,v),normal in zip(roots,direction):
        x,y = np.rint([u,v]+normal*19).astype(int)
        box = np.s_[max(0,y-10):y+11,x-10:x+11]
        g = np.stack((gx[box].ravel(),gy[box].ravel()))
        eigen,axes = np.linalg.eigh(g@g.T)
        axis = axes[:,0]
        if axis@normal<0:
            axis = -axis
        coherence = (eigen[1]-eigen[0])/(eigen.sum()+1e-7)
        tangents.append(coherence*(axis@np.array([-normal[1],normal[0]])))
    # In the three-quarter portrait, find the upper continuous band of warm hair.
    r,g,b = angled[:150,480:680].transpose(2,0,1)
    mask = (r-b>.105)&(r>g)&(g>b)&(r<.91)
    valid = np.flatnonzero(mask.mean(axis=1)>.23)
    if not len(valid):
        raise ValueError('Crown missing in the calibrated three-quarter image')
    height = 263-(377-int(valid[0]))*(469-263)/(715-377)
    return roots,blur(np.array(tangents),6),height,offsets[choice]


def fit_crown(portrait,image,tree,world,scale,old,old_uv,sheet,mat,output):
    front,angled = rgb(portrait),rgb(image)
    roots,flow,top,shift = extract(front,angled)
    if not 20<top<90:
        raise ValueError('Outside the calibrated head height range')
    origin = world(0,0,0)
    def screen(v):
        p = (v-origin)/scale
        return np.array([p.x,-p.z-.03*p.y,-p.y])
    outer = []
    for i,(u,v) in enumerate(roots):
        # Match the reference eyes to the imported eyes while retaining the head turn.
        x = 357+(u-670)*.473+12*max(0,(v-120)/250)
        y = 263+(v-376)*.467
        for _ in range(36):
            hit = tree.ray_cast(world(x,y,350),Vector((0,1,-.03)).normalized())[0]
            if hit is not None:
                break
            x += (376-x)*.012
            y += .4
        if hit is None:
            raise ValueError('Crown ray missed the imported scalp')
        outer.append(screen(hit))
    locations = np.array(outer)
    locations[:,:2] = blur(locations[:,:2],3)
    z = locations[:,2]
    z[:] = blur(np.maximum(z,blur(z,14)),9)
    # Keep the fitted roots anchored while rounding only the distant silhouette.
    def linear(c):
        return np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4)
    def north(s):
        return (s+.5)%1-.5
    cols,rows = 432,86
    points = np.empty((rows+1,cols+1,3))
    colors = np.empty_like(points)
    for j in range(cols+1):
        s = j/cols
        a = north(s)*2*pi
        mix = float(smooth((1.5-abs(a))/.29))
        k = int(np.clip(round((a+1.5)*120),0,360))
        r = locations[k]
        f = flow[k]
        tangent = np.array([cos(a),sin(a),0])
        edge = np.array([377+178*sin(a),241-(241-top)*cos(a),15])
        edge += tangent*f*6
        for i in range(rows+1):
            t = i/rows
            p,(u,v),_ = old_uv(t,s)
            base = screen(p)
            tone = linear(angled[int(v),int(u)])
            if mix and t<.64:
                w = min(1,t/.34)
                beta = pi*w/2
                pos = r+(edge-r)*sin(beta)
                pos[2] = edge[2]+(r[2]-edge[2])*cos(beta)
                pos += tangent*f*6*sin(2*beta)
                if t>.34:
                    pos[2] -= (t-.34)*530
                    pos[1] += (t-.34)**2*510
                    pos[0] += (377-pos[0])*(t-.34)**2*3
                strength = mix*(1-float(smooth((t-.34)/.3)))
                base += (pos-base)*strength
                # Sample along the measured outward flow, staying inside the visible band.
                d = np.array([sin(a),-cos(a)])
                dist = 3+min(38,t*185)
                uv = roots[k]+(d+f*tangent[:2]*.54)*dist
                col = linear(front[max(0,int(uv[1])),int(uv[0])])
                col = col/(1+col*1.75)
                tone += (col-tone)*mix*.67*(1-float(smooth((t-.05)/.22)))
            points[i,j] = base
            colors[i,j] = tone
    # Regularize across adjacent hair guides so isolated scan dips do not fold the crown.
    for _ in range(9):
        points[1:50] = (points[1:50]*4+points[:49]+points[2:51]+
                        np.roll(points[1:50],1,axis=1)+np.roll(points[1:50],-1,axis=1))/8
    # Lift the fitted surface above the real forehead where the skull is convex.
    for i in range(1,26):
        for j in range(cols+1):
            if abs(north(j/cols))>.24:
                continue
            x,y,z = points[i,j]
            hit = tree.ray_cast(world(x,y,350),Vector((0,1,-.03)).normalized())[0]
            if hit is not None:
                points[i,j,2] = max(z,screen(hit)[2]+1)
    for _ in range(10):
        depth = points[1:34,:,2]
        depth[:] = (depth*2+np.roll(depth,1,axis=1)+np.roll(depth,-1,axis=1))/4
    # Test the sides as well as the frontal projection for scalp penetration.
    pivot = world(378,235,0)
    clearance = np.zeros((rows+1,cols+1))
    for i in range(2,52):
        for j in range(cols):
            p = world(*points[i,j])
            normal = (p-pivot).normalized()
            hit = tree.ray_cast(pivot+normal*scale*340,-normal)[0]
            if hit is not None:
                clearance[i,j] = max(0,(hit-p).dot(normal)/scale+3.5)
    clearance[:,-1] = clearance[:,0]
    for _ in range(8):
        c = clearance
        clearance = np.maximum(c,(np.roll(c,1,0)+np.roll(c,-1,0)+np.roll(c,1,1)+np.roll(c,-1,1))*.25)
    direction = points-[378,235,0]
    direction /= np.maximum(1,np.linalg.norm(direction,axis=2))[:,:,None]
    points += direction*clearance[:,:,None]*smooth(np.arange(rows+1)/5)[:,None,None]
    points[:,-1] = points[:,0]
    def at(grid,t,s):
        x,y = (s%1)*cols,min(1,t)*rows
        i,j = min(rows-1,int(y)),int(x)
        return (grid[i,j]*(1-x+j)+grid[i,j+1]*(x-j))*(1-y+i)+(grid[i+1,j]*(1-x+j)+grid[i+1,j+1]*(x-j))*(y-i)
    def surface(t,s):
        i,j = round(t*rows),round(s*cols)
        return world(*points[i,j]),None,colors[i,j]
    crown = sheet('Image fitted crown',mat,[(rows,cols,surface)])
    # The scan includes the old haircut. Test it in the reverse direction too,
    # since a sharp scan ridge can pass between two neighboring hair guides.
    import bpy
    from mathutils.bvhtree import BVHTree
    hair_tree = BVHTree.FromPolygons([v.co for v in crown.vertices],
                                    [tuple(f.vertices) for f in crown.polygons])
    head = bpy.data.objects['Imported face']
    inv = head.matrix_world.inverted()
    tucked = 0
    for vertex in head.data.vertices:
        p = head.matrix_world @ vertex.co
        if screen(p)[1] > 172:
            continue
        axis = (p-pivot).normalized()
        hit = hair_tree.ray_cast(pivot+axis*scale*350,-axis)[0]
        if hit is not None and -2 < (p-hit).dot(axis)/scale < 22 and (hit-pivot).dot(axis)>0:
            vertex.co = inv @ (hit-axis*scale*2)
            tucked += 1
    head.data.update()
    rng = np.random.default_rng(1208)
    def lock(s):
        k = int(np.clip(round((north(s)*2*pi+1.5)*120),0,360))
        drift = float(flow[k])*.017
        phase = rng.uniform(0,2*pi)
        width = rng.uniform(.23,.62)
        lift = rng.uniform(.5,4) if rng.random()>.05 else rng.uniform(5,12)
        brightness = rng.uniform(.18,2.9)
        end = rng.uniform(.19,.98)
        def strand(t,j):
            u = t*end
            q = s+drift*sin(u*pi*2)+.003*sin(phase+u*10)
            pos = at(points,u,q)
            normal = pos-[378,238,0]
            normal /= np.linalg.norm(normal)+1e-8
            side = np.array([cos(2*pi*q),sin(2*pi*q),0])
            pos += normal*(.18+lift*sin(t*pi)**.7)+side*width*(j-.5)*sin(pi*t)**.45
            tint = at(colors,u,q)*brightness
            return world(*pos),None,tint.clip(0,1)
        return strand
    def baby(s):
        # Stagger the first few millimetres of the strand on the forehead.
        width = rng.uniform(.17,.56)
        length = rng.uniform(.04,.12)
        k = int(np.clip(round((north(s)*2*pi+1.5)*120),0,360))
        drift = flow[k]*.013+rng.normal(0,.002)
        a = 2*pi*s
        start = at(points,0,s).copy()
        start += np.array([-sin(a),cos(a),0])*rng.uniform(.3,6)
        hit = tree.ray_cast(world(start[0],start[1],350),Vector((0,1,-.03)).normalized())[0]
        if hit is not None:
            start[2] = screen(hit)[2]+.15
        shade = at(colors,.05,s)*rng.uniform(.32,1.46)
        def root(t,j):
            u = t*length
            tip = at(points,u,s+drift*t)
            pos = tip+(start-at(points,0,s))*(1-t)**3
            pos[2] += 2.8*sin(pi*t)
            pos += np.array([cos(a),sin(a),0])*width*(j-.5)*sin(pi*t)**.45
            return world(*pos),None,shade
        return root
    panels = [(28,1,lock(s)) for s in rng.uniform(-.36,.36,2050)]
    panels.extend((9,1,baby(s)) for s in rng.uniform(-.217,.217,1250))
    sheet('Guided strands',mat,panels)
    (output/'fit.json').write_text(json.dumps(dict(roots=roots.tolist(),mesh_roots=locations.tolist(),
        flow=flow.tolist(),height=top,tucked_vertices=tucked,median_shift=float(np.median(abs(shift))),
        max_shift=int(abs(shift).max())),indent=1))
