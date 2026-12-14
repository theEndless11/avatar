"""Localized lower-face relaxation and reference-textured hair for the imported bust."""
from pathlib import Path
from math import sin,cos,pi
from random import Random
import bpy
import numpy as np
from mathutils import Vector


def round_jaw(obj,screen,world,scale):
    # Resample the underside closure at even spacing before relaxing the rim.
    obj.data.remesh_voxel_size = 3.2*scale
    obj.data.use_remesh_preserve_volume = True
    bpy.ops.object.voxel_remesh()
    mesh = obj.data
    points = np.array([screen(v.co) for v in mesh.vertices])
    x,y,z = points.T.copy()
    edges = np.empty(len(mesh.edges)*2,dtype=np.int32)
    mesh.edges.foreach_get('vertices',edges)
    src,dst = edges,edges.reshape(-1,2)[:,::-1].flatten()
    degree = np.maximum(1,np.bincount(src,minlength=len(points)))
    def ramp(a):
        u = np.clip(a,0,1)
        return u*u*(3-2*u)
    def bell(a):
        return np.exp(-a*a)
    # Broaden soft tissue beside the nose and under the cheekbone. Protect lips.
    side = ramp((np.abs(x-355)-49)/48)
    cheek = side*bell((y-349)/64)*ramp((z-12)/78)
    points[:,0] += np.sign(x-355)*cheek*np.where(x>355,9,6)
    points[:,2] += 6*cheek
    jaw = ramp((y-327)/75)*ramp((169-z)/40)
    jaw = np.maximum(jaw,ramp((y-427)/35))
    points[:,1] += 8*jaw
    # Bring the underside into the neck gradually and shorten the projecting tip.
    underside = ramp((y-364)/85)*bell((x-356)/113)
    points[:,1] += underside*(25*bell((z-52)/64)-10*bell((z-156)/36))
    points[:,0] += np.sign(x-355)*ramp((np.abs(x-355)-13)/54)*bell((y-444)/23)*6
    points[:,0] += np.sign(x-370)*jaw*side*6
    for step in range(96):
        factor = .76*(np.ones_like(jaw) if step<3 else jaw)
        for axis in points.T:
            avg = np.bincount(src,weights=axis[dst],minlength=len(axis))/degree
            axis += (avg-axis)*factor
    # Remove the ledge of the original fused scalp above the forehead.
    x,y,z = points.T
    forehead = ramp((185-y)/51)*ramp((z-50)/52)
    dome = 182*np.sqrt(np.clip(1-((x-374)/177)**2-((y-225)/203)**2,0,1))
    points[:,2] += (dome-z)*forehead
    inv = obj.matrix_world.inverted()
    for vertex,p in zip(mesh.vertices,points):
        vertex.co = inv @ world(*p)
    mesh.update()


def groom(tree,world,scale,spline,interp,smooth,hair,portrait,fit_output):
    rng = Random(784)
    image = bpy.data.images.load(str(Path(__file__).parent/'preview/bust-hair-source.png'))
    assert tuple(image.size) == (1264,1264)
    hair.name = 'Swept hair'
    shader = hair.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .58
    shader.inputs['Specular IOR Level'].default_value = .085
    tex = hair.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = image
    hair.node_tree.links.new(tex.outputs[0],shader.inputs['Base Color'])
    thread = bpy.data.materials.new('Individual hairs')
    thread.use_nodes = True
    ns = thread.node_tree.nodes
    vc = ns.new('ShaderNodeVertexColor')
    vc.layer_name = 'Tint'
    thread.node_tree.links.new(vc.outputs[0],ns.get('Principled BSDF').inputs[0])
    ns.get('Principled BSDF').inputs['Roughness'].default_value = .65

    def sheet(name,mat,panels):
        verts,faces,uvs,colors = [],[],[],[]
        for rows,cols,fn in panels:
            for i in range(rows+1):
                for j in range(cols+1):
                    p,uv,color = fn(i/rows,j/cols)
                    verts.append(p)
                    uvs.append(uv)
                    colors.append(color)
                    if i and j:
                        q = len(verts)-1
                        faces.append((q-cols-2,q-cols-1,q,q-1))
        data = bpy.data.meshes.new(name)
        data.from_pydata(verts,[],faces)
        data.materials.append(mat)
        if mat == hair:
            layer = data.uv_layers.new()
            for loop in data.loops:
                u,v = uvs[loop.vertex_index]
                layer.data[loop.index].uv = (u/image.size[0],1-v/image.size[1])
        else:
            attr = data.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
            for item,c in zip(attr.data,colors):
                item.color = (*c,1)
        for f in data.polygons:
            f.use_smooth = True
        bpy.context.collection.objects.link(bpy.data.objects.new(name,data))
        return data

    # Follow the actual skull near the hairline. Fade to a continuous crown behind it.
    pivot = world(378,240,0)
    def crown(t,s):
        a = 2*pi*s
        h = cos(a)
        start = interp(h,[-1,-.45,-.05,.18,.5,.78,1],[2.18,1.8,1.38,1.12,1,.82,.77])
        start += .018*sin(6*a)+.011*sin(21*a)+.008*sin(68*a)+.006*sin(103*a)
        b = start+(pi-.006-start)*t
        a += .27*sin(pi*t)
        x = 378+177*sin(a)*sin(b)
        y = 242-190*cos(a)*sin(b)+127*t**3
        z = 192*cos(b)+5
        p = world(x,y,z)
        normal = (p-pivot).normalized()
        if t < .36:
            loc,_,_,_ = tree.ray_cast(pivot+normal*scale*360,-normal)
            if loc is not None:
                r = (p-loc).dot(normal)/scale
                p = loc+normal*scale*(max(0,r)*smooth(t/.36)+6*smooth(t/.15)-.72*(1-smooth(t/.025)))
        p += normal*scale*(1.1*sin(29*a)+.53*sin(71*a)+13*cos(a)**2)*sin(pi*t)
        return p,normal

    # Traced bands inside the source hair, following roots to nape.
    outer = [(651,57),(569,36),(473,59),(383,103),(322,183),(289,269),(304,371)]
    inner = [(680,128),(582,154),(519,191),(449,254),(423,326),(393,367),(346,388)]
    def cap(t,s):
        p,n = crown(t,s)
        f = 1-abs(2*s-1)
        u,v = spline(outer,.26+.74*t).lerp(spline(inner,.26+.74*t),f)
        return p,(u,v),None
    if fit_output:
        from hair_fit import fit_crown
        fit_crown(portrait,image,tree,world,scale,crown,cap,sheet,thread,fit_output)
    else:
        sheet('Crown',hair,[(76,288,cap)])

    knots = [(377,366,-183),(449,414,-153),(507,457,-51),(504,495,76),
             (467,539,145),(432,594,180),(445,670,194),(425,755,198)]
    def tail(t,s):
        c = spline(knots,t)
        axis = (spline(knots,min(1,t+.001))-spline(knots,max(0,t-.001))).normalized()
        side = axis.cross(Vector((.82,-.5,.12))).normalized()
        other = side.cross(axis)
        a = 2*pi*s+.36*sin(9*t)+.47*t
        n = side*sin(a)+other*cos(a)
        width = interp(t,[0,.15,.38,.63,.86,1],[25,39,53,55,49,40])
        r = width*(1+.055*sin(7*a+11*t)+.027*cos(15*a-7*t))
        taper = smooth((t-.81)/.19)
        r *= 1-.63*taper
        c.y -= taper*(18*sin(8*a)+11*cos(17*a)+7*sin(37*a))
        return world(*(c+n*r)),Vector((n.x,-n.z,-n.y)).normalized()
    def body(t,s):
        p,n = tail(t,s)
        v = 706+545*t
        ys = [706,757,825,912,1000,1100,1200,1251]
        l = interp(v,ys,[815,778,747,708,688,680,688,712])
        r = interp(v,ys,[848,883,865,830,817,859,845,826])
        return p,(l+(r-l)*(.5+.5*sin(2*pi*s)),v),None
    sheet('Ponytail',hair,[(96,112,body)])

    def make_strand(fn,s,loose):
        phase = rng.random()*2*pi
        width = rng.uniform(.14,.33) if loose else rng.uniform(.18,.48)
        lift = rng.uniform(3,13) if loose else rng.uniform(.5,3)
        drift = rng.uniform(.002,.013)
        value = rng.choice([.08,.15,.27,.48,.77,1.2])
        shade = Vector((.37,.177,.071))*value
        start = rng.uniform(.002,.065)
        def strand(t,j):
            u = start+(1-start)*t
            f = s+drift*sin(8*t+phase)
            p,n = fn(u,f)
            p2,_ = fn(u,f+.0003)
            across = (p2-p).normalized()
            p += n*scale*(lift*sin(pi*t)**.65+.25)
            p += across*scale*width*(j-.5)*sin(pi*t)**.4
            return p,None,shade
        return strand
    def fine_root(s):
        length = rng.uniform(.04,.145)
        start = rng.uniform(-.024,.018)
        drift = rng.uniform(-.007,.007)
        shade = Vector((.29,.125,.054))*rng.uniform(.2,1.4)
        width = rng.uniform(.22,.82)
        def root(t,j):
            a = start+length*t
            f = s+drift*t
            p,n = crown(a,f)
            p2,_ = crown(a,f+.0002)
            p += (p2-p).normalized()*scale*(j-.5)*width*sin(pi*t)**.55
            p += n*scale*(.96+.37*sin(pi*t))
            return p,None,shade
        return root
    strands = [(40,1,make_strand(fn,rng.random(),i%8==0))
               for fn,count in [(crown,970),(tail,650)] for i in range(count)]
    if fit_output:
        strands = strands[970:]
    else:
        strands.extend((10,1,fine_root(rng.uniform(-.235,.235))) for _ in range(1400))
    sheet('Fine strands',thread,strands)
