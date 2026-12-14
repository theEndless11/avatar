"""Replacement surfaces for the imported portrait bust in review camera units."""
import bpy, bmesh, random
from mathutils import Vector
from math import sin,cos,pi,exp


def smooth(t):
    t = max(0,min(1,t))
    return t*t*(3-2*t)


def rebuild(obj, center, size, portrait, project, interp, refine=False, fit_output=None):
    scale = size*1.2/800
    def world(x,y,z):
        return center+Vector((x-400,-z,400-y+.03*z))*scale

    def screen(co):
        p = (obj.matrix_world @ co-center)/scale
        return 400+p.x,400-p.z-.03*p.y,-p.y

    def mat(name,rough):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes = m.node_tree.nodes
        bs = nodes.get('Principled BSDF')
        bs.inputs['Roughness'].default_value = rough
        bs.inputs['Specular IOR Level'].default_value = .16
        vc = nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Tint'
        m.node_tree.links.new(vc.outputs[0],bs.inputs[0])
        return m

    skin = mat('Warm skin',.78)
    hair = mat('Honey brown',.47)
    cloth = mat('Midnight blue',.76)
    # Trim the fused garment and hair behind the jaw, then close the underside.
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    def cut(v):
        x,y,z = screen(v.co)
        return y > 378+95*smooth((z-59)/70)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if cut(v)],context='VERTS')
    edges = [e for e in bm.edges if e.is_boundary]
    patches = bmesh.ops.holes_fill(bm,edges=edges,sides=0)['faces']
    bmesh.ops.triangulate(bm,faces=patches)
    bm.to_mesh(mesh)
    bm.free()
    obj.name = 'Imported face'
    modifier = obj.modifiers.new('Contour','SUBSURF')
    modifier.levels = 2
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    if refine:
        from contour import round_jaw
        round_jaw(obj,screen,world,scale)
    mesh = obj.data
    mesh.materials.append(skin)
    if mesh.color_attributes.get('Tint'):
        mesh.color_attributes.remove(mesh.color_attributes['Tint'])
    corner = mesh.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='CORNER')
    uv = mesh.uv_layers.active or mesh.uv_layers.new()
    pixels = portrait.pixels[:]
    def sample(u,v):
        i = 4*(int(u)+(1439-int(v))*1440)
        return Vector([((value+.055)/1.055)**2.4 if value>.04045 else value/12.92
                       for value in pixels[i:i+3]])
    def complexion(x):
        return Vector((.42,.179,.112))*(.65+.48*smooth((x-232)/278))
    coords, weights = [],[]
    for vert in mesh.vertices:
        x,y,z = screen(vert.co)
        u,v = project(min(x,454) if y>=401 else x,min(y,465),.4)
        # Keep the projected blue mark out of the skin underneath the ring.
        if x < 290 and 175 < y < 235:
            u += max(0,454-u)*smooth((y-175)/18)*smooth((235-y)/14)
        u = min(929,u)
        if refine and x < 290:
            u += max(0,454-u)*smooth((y-170)/21)*smooth((252-y)/31)
        gain = interp(u,[400,550,680,800,970],[1.28,1.14,.94,.82,.67])
        tint = Vector((min(1,gain),min(1,gain*.81),min(1,gain*.68)))
        weight = (smooth((z-44)/70)*smooth((y-138)/46)*smooth((473-y)/32)
                  *smooth((x-215)/41)*smooth((501-x)/50))
        bury = max(smooth((166-y)/105),smooth((-z-34)/80),
                   .43*smooth((abs(x-378)-102)/46)*smooth((238-y)/68))
        if bury:
            side = smooth((abs(x-378)-55)/75)
            vert.co = obj.matrix_world.inverted() @ world(378+(x-378)*(1-.26*bury),y+34*bury,z*(1-(.05+.18*side)*bury))
        if fit_output and y < 209 and z>0:
            # Blend the old scan into the same continuous vault as the hair roots.
            d = Vector(((x-374)/174,(y-225)/202,z/181))
            dome = d.normalized()
            w = smooth((209-y)/75)*smooth(z/55)
            new = world(374+174*dome.x,225+202*dome.y,181*dome.z)
            # The top of the scan is compressed inside the groom.
            new.z -= scale*36*smooth((95-y)/38)
            vert.co = vert.co.lerp(obj.matrix_world.inverted() @ new,w)
        base = complexion(x)
        if refine:
            # Fade the asymmetric baked lighting before the silhouette.
            weight *= 1-smooth((y-285)/90)*smooth((abs(x-357)-64)/67)
            weight *= 1-smooth((y-262)/66)*smooth((307-x)/74)
            base *= .66+.34*smooth((x-235)/139)
            base *= 1+.36*smooth((191-y)/62)
        if z < -65 and not refine:
            base = Vector((.104,.048,.021))
        color = base.lerp(sample(u,v)*tint,weight)
        coords.append((u/1440,1-v/1440,tint,color))
        weights.append(weight)
    # Preserve full resolution in the eyes and mouth. Bake only the transition.
    for face in mesh.polygons:
        face.use_smooth = True
        face.material_index = int(min(weights[i] for i in face.vertices)<.999)
        for i in face.loop_indices:
            u,v,tint,color = coords[mesh.loops[i].vertex_index]
            uv.data[i].uv = u,v
            corner.data[i].color = (*(color if face.material_index else tint),1)

    def surface(name,material,rows,cols,fn,wrap=True):
        verts,colors,faces = [],[],[]
        for i in range(rows):
            for j in range(cols):
                p,c = fn(i/(rows-1),j/cols if wrap else j/(cols-1))
                verts.append(world(*p))
                colors.append((*c,1))
                if i and (wrap or j):
                    a = i*cols+j
                    b = i*cols+(j-1)%cols
                    faces.append((b-cols,a-cols,a,b))
        data = bpy.data.meshes.new(name)
        if material != hair:
            faces = [f[::-1] for f in faces]
        data.from_pydata(verts,[],faces)
        data.materials.append(material)
        attr = data.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
        for value,color in zip(attr.data,colors):
            value.color = color
        for f in data.polygons:
            f.use_smooth = True
        part = bpy.data.objects.new(name,data)
        bpy.context.collection.objects.link(part)
        return part

    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons([obj.matrix_world @ v.co for v in mesh.vertices],
                               [tuple(f.vertices) for f in mesh.polygons])
    def ring(t,s):
        x = 266+(6.4+t*2.3)*cos(2*pi*s)
        y = 204+(10+t*2.7)*sin(2*pi*s)
        location,_,_,distance = tree.ray_cast(world(x,y,300), Vector((0,1,-.03)).normalized())
        z = (center.y-location.y)/scale
        return (x,y,z+1.1+.4*sin(pi*t)),Vector((.12,.58,1.0))*(.57+.43*sin(pi*t))
    surface('Temple light',mat('Ice blue',.24),5,64,ring)

    def spline(knots,t):
        k = min(len(knots)-2,int(t*(len(knots)-1)))
        f = t*(len(knots)-1)-k
        a,b,c,d = [Vector(knots[max(0,min(i,len(knots)-1))]) for i in range(k-1,k+3)]
        return b+.5*f*((c-a)+f*((2*a-5*b+4*c-d)+f*(3*(b-c)+d-a)))

    def neck(t,s):
        y,rx,rz = spline([(318,114,113),(393,106,112),(462,98,97),(495,105,100),(535,141,115),(587,187,122)],t)
        x = 386+rx*sin(2*pi*s)
        z = rz*cos(2*pi*s)
        shade = .55+.36*smooth((y-421)/107)
        return (x,y,z),complexion(x)*shade
    surface('Neck',skin,55,120,neck)
    def top(t,s):
        y,rx,rz = spline([(500,110,108),(505,114,113),(526,193,122),(559,269,135),(596,306,149),(652,307,161),(732,284,168)],t)
        a = 2*pi*s
        y += 46*max(0,cos(a))**2*(1-smooth(t*2))
        tone = (.68+.32*sin(a)+.15*cos(6*a))*(1.6 if .10<t<.14 else 1)
        return (391+rx*sin(a),y,rz*cos(a)),Vector((.011,.024,.064))*tone
    surface('Boat neck',cloth,100,180,top)
    for direction in (-1,1):
        def arm(t,s):
            y,r,offset = spline([(565,4,240),(588,56,245),(620,71,249),(676,74,259),(732,73,264)],t)
            x = 391+direction*offset+r*sin(2*pi*s)
            return (x,y,-10+1.48*r*cos(2*pi*s)),complexion(x)*.75
        surface('Shoulder',skin,40,72,arm)

    if refine:
        from contour import groom
        groom(tree,world,scale,spline,interp,smooth,hair,portrait,fit_output)
        return
    rng = random.Random(127)
    gold = Vector((.30,.143,.057))
    streak = [rng.uniform(.54,1.33) for _ in range(600)]
    def cap(t,s):
        a = 2*pi*s
        h = cos(a)
        start = interp(h,[-1,-.4,-.1,.15,.5,.75,1],[2.24,1.78,1.3,1.04,.96,.78,.68])
        start += .009*sin(14*a)+.004*sin(39*a)+.002*sin(87*a)
        root = smooth((.075-t)/.075)
        t = max(0,(t-.075)/.925)
        b = start+(pi-.015-start)*t
        a += .11*sin(pi*t)
        x = 378+181*sin(a)*sin(b)
        y = 244-203*cos(a)*sin(b)+115*t**3+7*smooth((h-.65)/.35)*(1-smooth(t*5))
        z = 195*cos(b)+8
        x += (378-x)*root*.29
        y += (244-y)*root*.11
        z -= 43*root
        tone = (.72+.14*sin(83*a)+.10*sin(39*a)+.1*cos(9*a))*streak[round(s*600)%600]
        return (x,y,z),gold*tone*(.47+.53*smooth(t*6))
    surface('Swept crown',hair,65,600,cap)
    path = [(378,350,-176),(436,413,-142),(505,456,-42),(498,495,87),
            (447,553,151),(423,614,183),(441,674,198),(416,752,201)]
    for lock in range(24):
        phase = 2*pi*lock/24
        radius = rng.uniform(33,43) if lock%2 else 19
        hue = rng.uniform(.57,1.22)
        def strand(t,s):
            t *= 1-.046*(.5+.5*sin(phase*7))*t**4
            c = spline(path,t)
            tangent = (spline(path,min(1,t+.001))-spline(path,max(0,t-.001))).normalized()
            side = tangent.cross(Vector((.8,-.5,.15))).normalized()
            across = side.cross(tangent)
            angle = phase+1.2*t+.38*sin(t*10+phase)
            w = radius*(.72+.35*sin(t*pi))*(1-.30*smooth((t-.8)*5))
            c += w*(side*sin(angle)+across*cos(angle))
            r = 15*(1-.86*smooth((t-.8)*5))
            c += r*(side*sin(2*pi*s)+across*cos(2*pi*s))
            return c,gold*hue*(.82+.18*cos(6*phase+12*pi*s))*streak[(int(s*48)+lock*19)%600]
        surface('Wave',hair,90,48,strand)
