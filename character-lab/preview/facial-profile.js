import {bilateral,createMuscleSolver,strokes} from './muscle-solver.js';
import {createSpeechTissue,tissueModes,writeTissueDeltas} from './speech-tissue.js';
import {BufferAttribute,BufferGeometry,MathUtils,Vector3} from './vendor/three.module.js';

// Shared across rigs. Values describe surface actions, independent of vertex order.
// Contact-sensitive channels fade out during articulation.
export const musclePresets={
  Neutral:{},
  Friendly:{CheekLift:.45,CornerLiftL:.24,CornerLiftR:.24},
  Joyful:{CheekLift:1,CornerLiftL:.78,CornerLiftR:.85,NoseWrinkle:.24},
  Curious:{CheekLift:.17,CornerLiftL:.65,ChinRaise:.18},
  Surprised:{NostrilFlare:.75,CheekStretch:.83},
  Concerned:{ChinRaise:.57,CornerDepress:.48,CheekStretch:.22},
  Angry:{NoseWrinkle:1,NostrilFlare:1,ChinRaise:.48,LipPress:.95,CornerDepress:.42},
  Skeptical:{LipPress:.45,CornerLiftL:.72,ChinRaise:.45,NoseWrinkle:.38},
  Sad:{ChinRaise:1,CornerDepress:.92,CheekStretch:.43},
  Playful:{CornerLiftR:1,CheekLift:.7,DimpleR:1,NostrilFlare:.22},
};
const keys=Object.keys(strokes);
const modes=[...keys,...bilateral.map(key=>'Side_'+key),...tissueModes];
const smooth=MathUtils.smoothstep;
const bell=(x,y)=>Math.exp(-x*x-y*y);
function center(mesh,name,side=0,mid=0){
  const g=mesh.geometry, a=g.morphAttributes.position[mesh.morphTargetDictionary[name]], p=g.attributes.position;
  if(!a)return null;
  let x=0,y=0,z=0,total=0;
  for(let i=0;i<p.count;i++){
    if(side && side*(p.getX(i)-mid)<0)continue;
    const weight=a.getX(i)**2+a.getY(i)**2+a.getZ(i)**2;
    x+=p.getX(i)*weight;y+=p.getY(i)*weight;z+=p.getZ(i)*weight;total+=weight;
  }
  return total>0 ? {x:x/total,y:y/total,z:z/total} : null;
}
export function measureFace(mesh){
  const mouth=center(mesh,'Smile');
  const left=center(mesh,'BlinkL') || center(mesh,'Blink_4',1,mouth?.x);
  const right=center(mesh,'BlinkR') || center(mesh,'Blink_4',-1,mouth?.x);
  if(!left||!right||!mouth)return null;
  const half=(left.x-right.x)/2,height=(left.y+right.y)/2-mouth.y;
  if(!(half>0 && height>half && height<3*half))return null;
  return {left,right,mouth,half,height,mid:(left.x+right.x)/2};
}

// Use the neutral mesh's smoothing and UV seams when deriving normal deltas.
function normalBuilder(g){
  const p=g.attributes.position;
  const temp=new BufferGeometry();
  temp.setIndex(g.index);
  const moved=p.clone();
  temp.setAttribute('position',moved);
  temp.computeVertexNormals();
  const normal=temp.attributes.normal.clone();
  return offset=>{
    for(let i=0;i<p.count;i++)moved.setXYZ(i,p.getX(i)+offset.getX(i),p.getY(i)+offset.getY(i),p.getZ(i)+offset.getZ(i));
    temp.computeVertexNormals();
    const delta=temp.attributes.normal.clone();
    for(let i=0;i<normal.array.length;i++)delta.array[i]-=normal.array[i];
    return delta;
  };
}
function build(mesh,landmarks){
  const g=mesh.geometry,p=g.attributes.position,attrs=g.morphAttributes;
  const {mouth,mid,half,height}=landmarks;
  const deltas=Object.fromEntries(modes.map(key=>[key,new BufferAttribute(new Float32Array(p.count*3),3)]));
  const sealIndex=mesh.morphTargetDictionary.LipSeal;
  const seal=attrs.position[sealIndex];
  let peak=0;
  if(seal)for(let i=0;i<seal.count;i++)peak=Math.max(peak,Math.hypot(seal.getX(i),seal.getY(i),seal.getZ(i)));
  // A broken transferred seal can move the upper lip by an entire eye width.
  // Keep its spatial falloff but rebuild closure around the measured mouth.
  const repair=peak>half*.30 ? seal.clone() : null;
  for(let i=0;i<p.count;i++){
    const x=(p.getX(i)-mid)/half,y=(p.getY(i)-mouth.y)/height;
    // Blend the two insertions continuously across the nose and lip midline.
    const a=Math.abs(x), side=2*smooth(x,-.16,.16)-1;
    const front=smooth((p.getZ(i)-mouth.z)/half,-1.15,-.22);
    if(repair) {
      const w=Math.min(1,Math.abs(seal.getY(i))/(peak*.14));
      const lower=1-2*smooth(y,-.02,.035);
      repair.setXYZ(i,0,lower*w*half*.072*front,lower*w*half*.025*front);
    }
    if(!front || a>2.1 || y<-.64 || y>1.04)continue;
    const scale=half*front*smooth(y,-.64,-.45)*(1-smooth(y,.81,1.04))*(1-smooth(a,1.7,2.1));
    const set=(key,w)=>{
      const [x0,y0,z0]=strokes[key];
      const diff=deltas['Side_'+key];
      const dx=x0*(diff||key==='LipPress'?side:1);
      const dy=y0*(key==='LipPress'?Math.tanh(12*y):1);
      const k=scale*w;
      deltas[key].setXYZ(i,k*dx,k*dy,k*z0);
      if(diff)diff.setXYZ(i,side*k*dx,side*k*dy,side*k*z0);
    };
    const corner=bell((a-.74)/.39,(y-.02)/.24)*smooth(a,.15,.58);
    const cheek=bell((a-1.03)/.67,(y-.45)/.32);
    const nose=bell((a-.39)/.32,(y-.42)/.19);
    const chin=bell(x/.62,(y+.26)/.19);
    set('CornerLiftL',x>0?corner:0);
    set('CornerLiftR',x<0?corner:0);
    set('DimpleR',bell((x+.95)/.21,(y-.11)/.15));
    set('CornerDepress',corner);
    set('CheekLift',cheek);
    set('CheekStretch',cheek);
    set('NoseWrinkle',nose+.4*bell(x/.38,(y-.63)/.15));
    set('NostrilFlare',nose);
    set('ChinRaise',chin);
    set('LipPress',bell(x/.79,y/.20));
    writeTissueDeltas(deltas,i,x,y,scale);
  }
  const normalDelta=attrs.normal && normalBuilder(g);
  if(repair){
    attrs.position[sealIndex]=repair;
    if(attrs.normal)attrs.normal[sealIndex]=normalDelta(repair);
  }
  for(const key of modes){
    const name='Act_'+key;
    if(mesh.morphTargetDictionary[name]!==undefined)continue;
    const delta=deltas[key];
    delta.name=name;
    mesh.morphTargetDictionary[name]=attrs.position.length;
    mesh.morphTargetInfluences.push(0);
    attrs.position.push(delta);
    if(attrs.normal)attrs.normal.push(normalDelta(delta));
  }
  return {sealPeak:peak,sealRepaired:!!repair};
}

// Anchor compression shading in rest space so the creases travel with the skin.
function bindCreases({mesh,landmarks},drive) {
  const material=mesh.material;
  if(!material?.isMeshStandardMaterial || material.userData.creaseBinding)return;
  material.userData.creaseBinding=true;
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey();
  const {mouth,mid,height,half}=landmarks;
  material.customProgramCacheKey=()=>key+'-crease';
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.faceDrive={value:drive};
    shader.uniforms.faceOrigin={value:new Vector3(mid,mouth.y,mouth.z)};
    shader.uniforms.faceUnit={value:new Vector3(half,height,half)};
    shader.vertexShader='varying vec3 faceUV; uniform vec3 faceOrigin,faceUnit;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nfaceUV=(position-faceOrigin)/faceUnit;');
    shader.fragmentShader='varying vec3 faceUV; uniform vec3 faceDrive;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      if(faceUV.z>-.9 && abs(faceUV.x)<1.8 && faceUV.y>-.15 && faceUV.y<1.75) {
        float fx=abs(faceUV.x), fy=faceUV.y;
        vec2 furrow=vec2((fx-.16-.22*(fy-1.18))/.052,(fy-1.22)/.16);
        vec2 fold=vec2((fx-.85+.8*fy+.48*fy*fy)/.09,(fy-.21)/.26);
        vec2 crease=vec2((fy-.64-.18*fx)/.04,fx/.36);
        float pressure=faceDrive.x*(.15*exp(-dot(furrow,furrow))+.09*exp(-dot(crease,crease)));
        pressure+=.15*faceDrive.y*exp(-dot(fold,fold));
        vec2 dimple=vec2((faceUV.x+.98)/.09,(fy-.12)/.105);
        pressure+=faceDrive.z*.19*exp(-dot(dimple,dimple));
        diffuseColor.rgb*=1.-pressure*smoothstep(-.9,-.25,faceUV.z);
      }`);
  };
  material.needsUpdate=true;
}
export function createFacialProfile(model){
  const records=[];
  model.traverse(mesh=>{
    if(!mesh.morphTargetDictionary || !mesh.geometry?.morphTargetsRelative || !mesh.geometry.morphAttributes.position)return;
    const landmarks=measureFace(mesh);
    if(!landmarks)return;
    const info=mesh.userData.facialCalibration ??= build(mesh,landmarks);
    records.push({mesh,landmarks,...info});
  });
  const solver=createMuscleSolver(),drive=new Vector3();
  const tissue=createSpeechTissue();
  const {state,difference}=solver;
  function update(name,strength,dt,speech=null,tissueGain=1){
    solver.update(musclePresets[name]||{},strength,dt,speech);
    tissue.update(speech,dt);
    for(const {mesh} of records){
      const weights=mesh.morphTargetInfluences,index=mesh.morphTargetDictionary;
      for(const key of keys)weights[index['Act_'+key]]=state[key];
      // Mean +/- half-difference reconstructs each side independently.
      for(const key of bilateral)weights[index['Act_Side_'+key]]=difference[key];
      for(const key of tissueModes)weights[index['Act_'+key]]=tissue.state[key]*MathUtils.clamp(tissueGain,0,1);
    }
    drive.set(state.NoseWrinkle,Math.max(state.CheekLift,state.NostrilFlare*.8),state.DimpleR);
  }
  function reset(){
    solver.reset();
    tissue.reset();
    update(null,0,0);
  }
  return {records,state,update,reset,bindSkin(){for(const record of records)bindCreases(record,drive);}};
}
