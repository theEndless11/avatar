"""Check whether the outline-derived cameras agree on image features."""
from sculpt import cv, np, out, img, mask, train, json
poses = np.load(out/'cameras.npz')
def camera(i):
    yaw,pitch,x,y,s = poses[str(i)]
    a,b = np.deg2rad([yaw,pitch])
    right = np.array([np.cos(a),0,np.sin(a)])
    depth = np.array([-np.sin(a),0,np.cos(a)])
    down = np.array([0,1,0])
    R = np.array([right,np.cos(b)*down+np.sin(b)*depth,np.sin(b)*down-np.cos(b)*depth])
    K = np.array([[2600*s,0,x],[0,2600*s,y],[0,0,1]])
    return K @ np.column_stack([R,[0,0,2600]])
sift = cv.SIFT_create(contrastThreshold=.018)
def features(i):
    k,d = sift.detectAndCompute(img[i].astype('uint8'),cv.erode(mask[i],np.ones((21,21),'uint8')))
    return np.array([p.pt for p in k]),d
feat = {i:features(i) for i in train}
def matches(i,j):
    return {m.queryIdx:m.trainIdx for m,n in cv.BFMatcher().knnMatch(feat[i][1],feat[j][1],k=2) if m.distance < .75*n.distance}
def check(i,j):
    reverse=matches(j,i)
    pairs=[(a,b) for a,b in matches(i,j).items() if reverse.get(b)==a]
    row={'source':i,'target':j,'matches':len(pairs)}
    if len(pairs)<8:return row
    a,b=np.array(pairs).T
    u,v=feat[i][0][a],feat[j][0][b]
    F,m=cv.findFundamentalMat(u,v,cv.USAC_MAGSAC,2,.999)
    if F is None:return row
    u,v=u[m.ravel()==1],v[m.ravel()==1]
    P,Q=camera(i),camera(j)
    center=np.linalg.svd(P,full_matrices=True)[2][-1]
    x,y,z=Q@center
    G=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])@Q@np.linalg.pinv(P)
    def distance(M):
        lines=cv.computeCorrespondEpilines(u[:,None],1,M).reshape(-1,3)
        return np.abs((lines[:,:2]*v).sum(1)+lines[:,2])
    row.update(inliers=len(u),fitted_px=float(np.median(distance(F))),outline_px=float(np.median(distance(G))))
    if i==62:
        x,y=u.T
        row['central_face_inliers']=int(((x>255)&(x<455)&(y>205)&(y<400)).sum())
    return row
rows=[check(i,j) for i,j in zip(train,train[1:]+train[:1])]+[check(62,j) for j in [61,2,16]]
(out/'tracks.json').write_text(json.dumps(rows,indent=2))
for r in rows:
    print(*[round(v,2) for v in r.values()])
