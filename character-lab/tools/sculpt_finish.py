"""Surface relief and vertex appearance for the recording-only hull."""
from sculpt import *
poses={int(k):v for k,v in np.load(out/'cameras.npz').items()}
field=np.load(out/'field.npy')
# Smooth the silhouette intersections before adding local facial relief.
field=gaussian_filter(np.clip(field,-18,18),2.9)
verts,faces,_,_=marching_cubes(field,0)
mesh=trimesh.Trimesh(verts*2.5-[365,406,268],faces,process=False)
if mesh.volume<0:mesh.invert()
trimesh.smoothing.filter_taubin(mesh,iterations=9)
v=mesh.vertices.copy()
def sample(a,uv):
    return map_coordinates(a,uv[:,::-1].T,order=1,mode='nearest',output=float)
def ramp(x):
    t=np.clip(x,0,1)
    return t*t*(3-2*t)
def gauss(x,y,w,h):
    return np.exp(-((x/w)**2+(y/h)**2))
uv,d=project(v,poses[62])
x,y=uv.T
u=x-355
# The profile constrains the nose tip but the hull spreads it over both cheeks.
# Constrain the raised region with the visible alar boundaries in frame 62.
front=ramp((v[:,2]-54)/53)*ramp((145-abs(u))/40)*ramp((450-y)/34)
w=abs(u)
drop=26*gauss(u,y-336,84,26)*(1-np.exp(-(u/22)**2))
drop+=17*gauss(u,y-345,31,12)-11*gauss(u,y-313,17,21)
drop+=12*gauss(w-58,y-247,41,24)+8*gauss(w-36,y-283,23,40)
drop+=9*gauss(w-47,y-361,29,22)
relief=sample(img[62]-cv.GaussianBlur(img[62],(0,0),8),uv)
drop-=np.clip(relief*.052,-4,3)*ramp((y-160)/25)
# Move on camera rays to keep the recorded front registration.
a,b=np.deg2rad(poses[62][:2])
eye=2600*np.array([-np.sin(a)*np.cos(b),-np.sin(b),np.cos(a)*np.cos(b)])
v+=(v-eye)*(front*drop/(2600-d))[:,None]
mesh.vertices=v
trimesh.smoothing.filter_taubin(mesh,iterations=5)
v=mesh.vertices.copy()
norm=mesh.vertex_normals
def poly(points,blur=3):
    m=np.zeros_like(img[62])
    cv.fillPoly(m,[np.array(points,np.int32)],1)
    return cv.GaussianBlur(m,(0,0),blur)
# Material borders traced on the four recorded views.
hair={
62:[(0,0),(820,0),(820,198),(487,209),(462,128),(410,97),(378,110),(332,114),(285,101),(251,133),(224,219),(0,196)],
63:[(0,0),(620,0),(540,94),(509,99),(460,186),(388,252),(367,228),(341,222),(317,245),(332,296),(340,313),(275,350),(267,410),(0,430)],
74:[(0,0),(822,0),(822,457),(617,460),(517,417),(481,383),(444,310),(438,282),(449,248),(435,217),(412,219),(382,252),(329,211),(276,98),(241,107),(0,120)],
9:[(0,0),(820,0),(820,195),(557,199),(548,256),(511,320),(473,357),(391,355),(329,281),(310,197),(0,195)]}
tail=poly([(453,336),(505,372),(498,440),(461,491),(451,533),(485,630),(492,739),(439,733),(382,654),(369,610),(385,488),(419,429)],4)
shirt=poly([(94,511),(244,427),(284,480),(329,496),(401,490),(484,407),(660,461),(619,566),(603,760),(167,760),(148,631)],4)
lum=np.zeros(len(v));weight=lum.copy();gold=lum.copy()
for i,outline in hair.items():
    p=poses[i]
    uv,depth=project(v,p)
    az,el=np.deg2rad(p[:2])
    axis=np.array([-np.sin(az)*np.cos(el),-np.sin(el),np.cos(az)*np.cos(el)])
    facing=norm@axis
    # reject points behind an occluder and erode the sampling edge
    xx,yy=np.rint(uv).astype(int).T
    Z=np.full(mask[i].shape,-999,'f')
    np.maximum.at(Z,(yy.clip(0,761),xx.clip(0,821)),depth)
    dz=sample(cv.dilate(Z,np.ones((5,5),'uint8')),uv)-depth
    influence=ramp((sample(sdf[i],uv)-1)/9)*ramp((20-dz)/14)*ramp((761-uv[:,1])/9)
    f=np.maximum(facing,0)**5
    if i==62:
        face=ramp((v[:,2]-50)/42)*ramp((135-w)/28)*ramp((455-y)/45)
        f+=face*14*ramp((450-y)/42)*ramp((v[:,2]-79)/45)*ramp((129-w)/56)
        influence*=1-ramp((w-75)/53)*ramp((y-178)/47)*ramp((466-y)/48)
    if i in (63,74):
        influence*=1-ramp((v[:,2]-69)/49)*ramp((y-190)/40)*ramp((465-y)/48)
    alpha=influence*f
    lum+=alpha*sample(img[i],uv)
    gold+=alpha*sample(poly(outline),uv)
    weight+=alpha
lum=(lum+7.75)/(weight+.05)
gold=gold/(weight+.01)
gold=np.maximum(gold,ramp((-v[:,1]-262)/50))
gold=np.maximum(gold,sample(tail,np.c_[x,y])*ramp((v[:,2]-25)/50))
side=poly([(583,267),(626,254),(629,351),(579,397),(475,455),(347,499),(194,605),(204,509),(321,423),(453,393),(553,366)],6)
wrap=ramp((v[:,0]-10)/55)*ramp((147-v[:,0])/51)*ramp((550-y)/50)
gold=np.maximum(gold,sample(side,project(v,poses[74])[0])*wrap)
neck=ramp((y-391)/44)*ramp((508-y)/35)*ramp((120-v[:,2])/38)*ramp((v[:,2]+5)/44)*(1-gold)
lum=lum*(1-neck)+neck*(144+16*norm[:,2])
cheek=ramp((w-49)/41)*ramp((148-w)/40)*ramp((y-230)/50)*ramp((425-y)/54)*front
lum+=cheek*(177-lum)*.75
# Diffuse across source-image transitions without blurring lips and eyelids.
blend=ramp((w-74)/40)*ramp((184-w)/45)*ramp((y-231)/61)*ramp((453-y)/52)
adj=trimesh.smoothing.laplacian_calculation(mesh)
for _ in range(16):
    lum+=blend*(adj@lum-lum)
    gold+=.65*(adj@gold-gold)
blue=sample(shirt,np.c_[x,y])
backcloth=ramp((v[:,1]-40)/22)*ramp((226-abs(v[:,0]))/24)
blue=backcloth+(blue-backcloth)*ramp((v[:,2]+35)/90)
gold=np.maximum(gold,ramp((-v[:,2]-87)/30)*ramp((85-v[:,1])/35))
color=np.tile([202.,143.,118.],(len(v),1))
def tint(m,rgb):
    color[:]+=m[:,None]*(np.array(rgb)-color)
tint(blue,[24,39,65])
tint(gold,[163,113,68])
tint(front*gauss(w-67,y-289,32,22)*.35,[209,87,71])
tint(front*gauss(w-60,y-224,39,6),[83,46,31])
tint(front*gauss(w-60,y-248,37,14),[66,43,44])
lid=front*ramp((1-((w-60)/27)**2-((y-249+.08*(w-60))/8.5)**2)*3)
tint(lid,[189,182,175])
r=np.hypot(w-60,y-248)
tint(lid*ramp((11-r)/3),[54,93,112])
tint(lid*ramp((6-r)/2),[23,22,25])
tint(lid*gauss(w-57,y-245,2.4,2.4),[255,255,255])
tint(front*sample(poly([(301,349),(333,354),(346,352),(356,355),(366,352),(380,355),(409,348),(393,374),(378,391),(349,395),(326,386)],2),np.c_[x,y]),[173,58,58])
tint(front*sample(poly([(308,354),(352,362),(400,353),(380,370),(352,375),(330,369)],1.4),np.c_[x,y]),[233,213,187])
shade=np.clip((lum+36)/224,.38,1.12)
def linear(rgb):
    return np.uint8(np.clip((np.maximum(rgb,0)/255)**2.2*255,0,255))
mesh.vertices=v*np.array([1,-1,1])/700
mesh.invert()
mesh.export(out/'plain.glb')
for name,rgb in [('clay',np.repeat(lum[:,None],3,axis=1)),('color',color*shade[:,None])]:
    mesh.visual.vertex_colors=linear(rgb)
    mesh.export(out/f'{name}.glb')
    print(name,mesh.is_watertight,mesh.volume,len(mesh.faces))
validate(v,poses)
