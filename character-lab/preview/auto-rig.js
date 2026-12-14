import {Matrix4,Vector3,Quaternion,Box3,MathUtils} from './vendor/three.module.js';
import {readManifest} from './rig-profile.js';

const smooth=MathUtils.smoothstep;
const channels=['Smile','LipSeal','LipPucker','LipStretch','UpperLipRaise','BlinkL','BlinkR','BrowRaise','BrowFrown','CheekRaiseL','CheekRaiseR','LidTightenL','LidTightenR'];
function requireInput(ok,detail){if(!ok)throw new Error(detail);}
function readGeometry(bytes) {
  const doc=readManifest(bytes),view=new DataView(bytes);
  requireInput(!doc.skins?.length && !doc.animations?.length,'Use a static model with no existing skeleton or animations.');
  requireInput(doc.buffers?.length===1 && !doc.buffers[0].uri && !doc.images?.some(i=>i.uri),'Embed all images and geometry in the GLB.');
  requireInput(!doc.extensionsRequired?.length,'Export an uncompressed GLB without required extensions.');
  const offset=28+view.getUint32(12,true);
  requireInput(offset<=bytes.byteLength && view.getUint32(offset-4,true)===0x004e4942 && offset+doc.buffers[0].byteLength<=bytes.byteLength,'Invalid binary chunk.');
  const nodes=doc.nodes,scene=doc.scenes[doc.scene??0],parts=[],bounds=new Box3(),visited=new Set();
  let count=0;
  function visit(index,parent){
    requireInput(!visited.has(index),'Invalid node hierarchy.');
    visited.add(index);
    const n=nodes[index];
    const transform=n.matrix ? new Matrix4().fromArray(n.matrix) : new Matrix4().compose(
      new Vector3().fromArray(n.translation||[0,0,0]),new Quaternion().fromArray(n.rotation||[0,0,0,1]),new Vector3().fromArray(n.scale||[1,1,1]));
    transform.premultiply(parent);
    if(n.mesh!==undefined){
      requireInput(Math.abs(transform.determinant())>1e-12,'Degenerate mesh transform.');
      for(const primitive of doc.meshes[n.mesh].primitives){
        const a=doc.accessors[primitive.attributes.POSITION];
        requireInput((primitive.mode??4)===4 && !primitive.targets && !a.sparse && a.type==='VEC3' && a.componentType===5126,'Expected unrigged triangle meshes with float positions and no blendshapes.');
        const b=doc.bufferViews[a.bufferView],stride=b.byteStride||12;
        const start=offset+(b.byteOffset||0)+(a.byteOffset||0);
        count+=a.count;
        requireInput(count<=500000 && count>0,'Preview limit is 500,000 vertices. Simplify the mesh before binding.');
        const points=new Float32Array(a.count*3),v=new Vector3();
        for(let i=0;i<a.count;i++){
          const j=start+i*stride;
          v.set(view.getFloat32(j,true),view.getFloat32(j+4,true),view.getFloat32(j+8,true)).applyMatrix4(transform);
          bounds.expandByPoint(v);v.toArray(points,i*3);
        }
        parts.push({node:n,primitive,transform,points});
      }
    }
    for(const child of n.children||[])visit(child,transform);
  }
  for(const root of scene.nodes)visit(root,new Matrix4());
  const extent=bounds.getSize(new Vector3()),height=extent.y;
  requireInput(count>=100 && height>0 && Number.isFinite(extent.length()) && extent.x>height*.12 && extent.z>height*.045,'No usable 3D character surface.');
  const origin=bounds.getCenter(new Vector3());origin.y=bounds.min.y;
  for(const {points} of parts)for(let i=0;i<points.length;i+=3){
    points[i]=(points[i]-origin.x)/height;points[i+1]=(points[i+1]-origin.y)/height;points[i+2]=(points[i+2]-origin.z)/height;
  }
  return {doc,scene,parts,count,height,origin,extent,offset};
}

function fit({parts,extent},mode,landmarks){
  let gap=Infinity,legWidth=0;
  for(const {points:p} of parts)for(let i=0;i<p.length;i+=3)if(p[i+1]>.15&&p[i+1]<.32){
    gap=Math.min(gap,Math.abs(p[i]));legWidth=Math.max(legWidth,Math.abs(p[i]));
  }
  const full=mode==='full' || (mode==='auto' && extent.z/extent.y<.39 && legWidth<.24 && gap<.18);
  const unit=full ? .145:.59;
  let x=0,y=1-unit*.65,z=-Infinity;
  for(const {points:p} of parts)for(let i=0;i<p.length;i+=3){
    if(Math.abs(p[i])<unit*.27 && p[i+1]>1-unit*.81 && p[i+1]<1-unit*.49 && p[i+2]>z)
      [x,y,z]=[p[i],p[i+1],p[i+2]];
  }
  requireInput(Number.isFinite(z),'Could not locate the face. Check framing and orientation.');
  const face=landmarks||{x,eyes:y+unit*.15,mouth:y-unit*.09,half:unit*.143};
  const h=face.half;
  requireInput([face.x,face.eyes,face.mouth,h].every(Number.isFinite) && h>unit*.05 && h<unit*.29 && face.eyes>face.mouth+h && face.eyes<1,'Invalid facial landmark estimates.');
  return {full,unit, ...face,front:z,chin:face.mouth-h*1.42,method:landmarks?'detected':'estimated'};
}
export function estimateRig(bytes,mode='auto'){return fit(readGeometry(bytes),mode);}

// Estimate joint centres from cross sections. Use separate sides for asymmetric poses.
function limbFit(parts,sign){
  let end=1;
  for(const {points:p} of parts)for(let i=0;i<p.length;i+=3){
    if(sign*p[i]>.17 && p[i+1]>.29)end=Math.min(end,p[i+1]);
  }
  requireInput(end<.65,'Full body requires separated arms angled down in an A-pose.');
  const wrist=end+.079,elbow=.79-(.79-wrist)*.54;
  function slice(y,lo,hi){
    const box=new Box3(),v=new Vector3();
    for(const {points:p} of parts)for(let i=0;i<p.length;i+=3){
      if(sign*p[i]>lo&&sign*p[i]<hi&&Math.abs(p[i+1]-y)<.018)box.expandByPoint(v.fromArray(p,i));
    }
    requireInput(!box.isEmpty(),'Missing limb section. Use a complete upright A-pose.');
    const centre=box.getCenter(v);
    return [centre.x,y,centre.z];
  }
  return {shoulder:slice(.79,.081,.19),elbow:slice(elbow,.115,.4),wrist:slice(wrist,.132,.48),
    hip:slice(.48,.012,.122),knee:slice(.277,.003,.19),ankle:slice(.057,.003,.22)};
}
function skeleton(f){
  const list=[],ids={};
  function joint(name,parent,x,y,z){
    ids[name]=list.length;list.push({name,parent:ids[parent],p:new Vector3(x,y,z)});
  }
  const mid=f.front-f.half*2.95,headX=f.x;
  joint('pelvis',null,0,f.full ? .51:0,0);
  joint('spine01','pelvis',0,f.full ? .70:.17,0);
  joint('neck','spine01',headX*.65,f.chin-.65*f.half,mid);
  joint('head','neck',headX,f.chin+.86*f.half,mid);
  joint('jaw','head',headX,f.mouth+.87*f.half,f.front-2.64*f.half);
  if(f.full)for(const s of [1,-1]){
    const side=s>0?'L':'R';
    joint('clavicle'+side,'spine01',s*.035,.807,0);
    const limb=f.limbs[side];
    joint('upperarm01'+side,'clavicle'+side,...limb.shoulder);
    joint('lowerarm01'+side,'upperarm01'+side,...limb.elbow);
    joint('wrist'+side,'lowerarm01'+side,...limb.wrist);
    joint('thigh'+side,'pelvis',limb.hip[0],.51,limb.hip[2]);
    joint('shin'+side,'thigh'+side,...limb.knee);
    joint('foot'+side,'shin'+side,...limb.ankle);
  }
  return {list,ids};
}

function skin(x,y,z,f,ids,out,joints,weights){
  const side=x>=0?'L':'R',a=Math.abs(x);
  const influence=[];
  function add(name,w){if(w>1e-6)influence.push([ids[name],w]);}
  const h=f.half,ax=Math.abs(x-f.x)/h;
  const limb=f.limbs?.[side];
  const edge=f.full?Math.min(.132,Math.abs(limb.shoulder[0])-.035+.22*Math.max(0,.72-y)):0;
  const arm=f.full?smooth(a,edge,edge+.039)*(1-smooth(y,.80,.87))*smooth(y,limb.wrist[1]-.13,limb.wrist[1]-.09):0;
  const leg=f.full?(1-arm)*(1-smooth(y,.44,.54)):0;
  const trunk=1-arm-leg;
  if(f.full){
    const w=limb.wrist[1],e=limb.elbow[1];
    const shoulder=smooth(y,.76,.84),hand=1-smooth(y,w-.018,w+.018),forearm=(1-hand)*(1-smooth(y,e-.036,e+.036));
    add('clavicle'+side,arm*shoulder); add('upperarm01'+side,arm*(1-shoulder)*(1-hand-forearm));
    add('lowerarm01'+side,arm*forearm);add('wrist'+side,arm*hand);
    const foot=1-smooth(y,.037,.078),shin=(1-foot)*(1-smooth(y,.236,.32));
    add('foot'+side,leg*foot);add('shin'+side,leg*shin);add('thigh'+side,leg*(1-foot-shin));
  }
  const head=smooth(y,f.chin-h*.48,f.chin+h*.64);
  const neck=(1-head)*smooth(y,f.chin-h*1.75,f.chin-h*.2)*(1-smooth(ax,1.2,2));
  const pelvis=(1-head-neck)*(1-smooth(y,f.full ? .51:0,f.full ? .67:.18));
  const jaw=head*(1-smooth((y-f.mouth)/h,-.52,.04))*smooth((z-f.front)/h,-2.45,-1.1)*(1-smooth(ax,.8,1.57));
  add('pelvis',trunk*pelvis);add('spine01',trunk*(1-pelvis-head-neck));add('neck',trunk*neck);
  add('head',trunk*(head-jaw));add('jaw',trunk*jaw);
  influence.sort((a,b)=>b[1]-a[1]);
  const n=Math.min(influence.length,4);
  let total=0;
  for(let i=0;i<n;i++)total+=influence[i][1];
  for(let i=0;i<n;i++){joints[out+i]=influence[i][0];weights[out+i]=influence[i][1]/total;}
}
const gaussian=(x,y)=>Math.exp(-x*x-y*y);
function faceDeltas(x,y,z,f){
  const h=f.half,u=(x-f.x)/h,v=(y-f.mouth)/h,t=(y-f.eyes)/h,a=Math.abs(u),s=Math.sign(u);
  const front=smooth((z-f.front)/h,-1.85,-.65);
  if(!front||a>2.08||v< -1||t>1.54)return null;
  const corner=gaussian((a-.7)/.5,v/.45),lip=gaussian(u/.76,v/.4);
  const eye=gaussian((a-1)/.63,t/.33),brow=gaussian((a-.87)/.74,(t-.6)/.42);
  const cheek=gaussian((a-1)/.7,(t+.77)/.7);
  const zero=[0,0,0],blink=[0,-.24*eye*Math.tanh(t*6),0];
  const lift=[s*.03*cheek,.083*cheek,.044*cheek],tight=[0,.045*eye,.013*eye];
  return {scale:h*front,values:[
    [s*.11*corner,.15*corner,-.03*corner],[0,-.06*lip*Math.tanh(v*6),0],
    [-u*.21*lip,0,.15*lip], [s*.13*corner,0,0],[0,.08*lip*smooth(v,-.09,.18),0],
    u>0?blink:zero,u<0?blink:zero,[0,.19*brow,0],[-s*.09*brow,-.13*brow,.02*brow],
    u>0?lift:zero,u<0?lift:zero,u>0?tight:zero,u<0?tight:zero
  ]};
}

// Bind in world space, retaining the source primitives and original binary data.
export function autoRig(bytes,{mode='auto',landmarks=null,method}={}){
  const source=readGeometry(bytes);
  const {doc,parts,scene,height,origin,offset}=source;
  const fitInfo=fit(source,mode,landmarks);
  if(fitInfo.full)fitInfo.limbs={L:limbFit(parts,1),R:limbFit(parts,-1)};
  const {list,ids}=skeleton(fitInfo);
  for(const [i,node] of doc.nodes.entries())if(Object.hasOwn(ids,node.name))node.name='source_'+i+'_'+node.name;
  if(method)fitInfo.method=method;
  const chunks=[];
  let length=0;
  function append(array){
    const i=doc.bufferViews.length;
    doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength});
    chunks.push([length,new Uint8Array(array.buffer,array.byteOffset,array.byteLength)]);
    length+=Math.ceil(array.byteLength/4)*4;
    return i;
  }
  function accessor(data,type,count,componentType=5126){
    return doc.accessors.push({bufferView:append(data),componentType,type,count})-1;
  }
  const original=new Uint8Array(bytes,offset,doc.buffers[0].byteLength);
  chunks.push([0,original]);length=Math.ceil(original.byteLength/4)*4;
  const first=doc.nodes.length;
  const world=list.map(b=>b.p.clone().multiplyScalar(height).add(origin));
  for(const [i,b] of list.entries()){
    const local=world[i].clone();
    if(b.parent!==undefined){
      local.sub(world[b.parent]);
      (doc.nodes[first+b.parent].children??=[]).push(first+i);
    }
    doc.nodes.push({name:b.name,translation:local.toArray()});
  }
  scene.nodes.push(first);
  const seen=new Set();
  doc.skins=[];
  for(const {node,primitive,transform,points} of parts){
    if(!seen.has(node)){
      requireInput(!doc.skins.some(s=>s.extras.sourceMesh===node.mesh),'Make instanced meshes unique before binding.');
      seen.add(node);
      const matrices=new Float32Array(list.length*16);
      world.forEach((point,i)=>new Matrix4().makeTranslation(-point.x,-point.y,-point.z).multiply(transform).toArray(matrices,i*16));
      node.skin=doc.skins.length;
      doc.skins.push({name:'Automatic binding',joints:list.map((_,i)=>first+i),skeleton:first,
        inverseBindMatrices:accessor(matrices,'MAT4',list.length),extras:{sourceMesh:node.mesh}});
      const mesh=doc.meshes[node.mesh];
      mesh.extras={...mesh.extras,targetNames:channels};
      mesh.weights=channels.map(()=>0);
    }
    const n=points.length/3,weights=new Float32Array(n*4),joints=new Uint16Array(n*4);
    const inverse=transform.clone().invert().elements;
    const targets=channels.map(()=>({indices:[],values:[],min:[0,0,0],max:[0,0,0]}));
    for(let i=0;i<n;i++){
      const x=points[i*3],y=points[i*3+1],z=points[i*3+2];
      skin(x,y,z,fitInfo,ids,4*i,joints,weights);
      const d=faceDeltas(x,y,z,fitInfo);
      if(!d)continue;
      for(let k=0;k<targets.length;k++){
        const [a,b,c]=d.values[k],record=targets[k];
        if(Math.abs(a)+Math.abs(b)+Math.abs(c)<.0001)continue;
        record.indices.push(i);
        for(let j=0;j<3;j++){
          const value=Math.fround((a*inverse[j]+b*inverse[j+4]+c*inverse[j+8])*height*d.scale);
          record.values.push(value);record.min[j]=Math.min(record.min[j],value);record.max[j]=Math.max(record.max[j],value);
        }
      }
    }
    primitive.attributes.JOINTS_0=accessor(joints,'VEC4',n,5123);
    primitive.attributes.WEIGHTS_0=accessor(weights,'VEC4',n);
    primitive.targets=targets.map(({indices,values,min,max})=>{
      const a={type:'VEC3',componentType:5126,count:n,min,max};
      if(indices.length)a.sparse={count:indices.length,indices:{bufferView:append(new Uint32Array(indices)),componentType:5125},values:{bufferView:append(new Float32Array(values))}};
      else a.bufferView=append(new Float32Array(n*3));
      return {POSITION:doc.accessors.push(a)-1};
    });
  }
  doc.buffers[0].byteLength=length;
  doc.asset.extras={...doc.asset.extras,autoRig:{version:1,...fitInfo}};
  const encoded=new TextEncoder().encode(JSON.stringify(doc)),size=Math.ceil(encoded.length/4)*4;
  const out=new Uint8Array(28+size+length),view=new DataView(out.buffer);
  [0x46546c67,2,out.length,size,0x4e4f534a].forEach((v,i)=>view.setUint32(i*4,v,true));
  out.fill(32,20,20+size);out.set(encoded,20);
  view.setUint32(20+size,length,true);view.setUint32(24+size,0x004e4942,true);
  for(const [j,chunk] of chunks)out.set(chunk,28+size+j);
  return {buffer:out.buffer,fit:fitInfo,bones:list.length,targets:channels.length,vertices:source.count};
}
