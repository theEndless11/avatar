import * as T from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {autoRig,estimateRig} from './auto-rig.js';
import {readManifest} from './rig-profile.js';
import {detectFace} from './face-detector.js';
import {expressions,actions,actionPose,applyExpression,addExpressionTargets,createActingMotion} from './acting-library.js';
import {createFacialProfile} from './facial-profile.js';
import {createFemalePerformance} from './female-performance.js';
import {createVoiceGestures} from './voice-gestures.js';
import {gestureAt} from './gesture-library.js';
import {createConversationBody} from './conversation-body.js';
import {connectVoiceInput,decodeVoice} from './voice-input.js';

const el=id=>document.getElementById(id);
const view=el('view'),status=el('status'),audio=el('audio');
const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
view.append(renderer.domElement);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.005,50);
const orbit=new OrbitControls(camera,renderer.domElement);
const key=new T.DirectionalLight(0xfff5ea,2.1);
key.position.set(-2,4,4);
const fill=new T.DirectionalLight(0xcadaff,1.1);
fill.position.set(3,1,2);
scene.add(key,fill,new T.HemisphereLight(0xffffff,0xb8bdcb,1.85));
function resize(){
  const w=Math.max(1,view.clientWidth),h=Math.max(1,view.clientHeight);
  camera.aspect=w/h;
  camera.updateProjectionMatrix();renderer.setSize(w,h);
}
new ResizeObserver(resize).observe(view);resize();
let current,raw,fit,download,action,version=0,voice;
for(const name in expressions)el('mood').add(new Option(name,name));
function frame(close=false){
  if(!current)return;
  const f=current.fit;
  const distance=(close?f.unit*2.6:2.24)/Math.min(1,camera.aspect);
  orbit.target.set(close?f.x:0,close?(f.mouth+f.eyes)*.5:.5,close?f.front:0);
  camera.position.copy(orbit.target).add(new T.Vector3(0,0,distance));
  orbit.update();
}
el('reset').onclick=()=>frame();
el('face').onclick=()=>frame(true);
el('bones').onchange=()=>current.helper.visible=el('bones').checked;
function dispose(root){
  root.removeFromParent();
  root.traverse(o=>{
    o.geometry?.dispose();o.skeleton?.dispose();
    for(const m of [o.material].flat())if(m){
      for(const value of Object.values(m))if(value?.isTexture)value.dispose();
      m.dispose();
    }
  });
}
async function load(bytes){
  const {scene:root}=await new GLTFLoader().parseAsync(bytes,'');
  root.traverse(m=>{
    if(!m.isMesh||m.geometry.attributes.normal)return;
    m.geometry.computeVertexNormals();
    for(const material of [m.material].flat()){material.flatShading=false;material.needsUpdate=true;}
  });
  root.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(root,true),size=bounds.getSize(new T.Vector3());
  const holder=new T.Group(),center=bounds.getCenter(new T.Vector3());
  center.y=bounds.min.y;
  holder.scale.setScalar(1/size.y);
  holder.position.copy(center).multiplyScalar(-1/size.y);
  holder.add(root);holder.updateMatrixWorld(true);
  return holder;
}
async function locate(bytes,f){
  const holder=await load(bytes);
  // An orthographic crop gives a direct pixel-to-bind-space mapping.
  const span=1.18*f.unit,cy=1-f.unit*.54;
  const cam=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,.01,10);
  cam.position.set(f.x,cy,2);
  const stage=new T.Scene();
  stage.background=new T.Color(0x40444c);
  stage.add(holder,key.clone(),new T.HemisphereLight(0xffffff,0xaaaabb,1.8));
  const image=new Image();
  try{
    renderer.setSize(512,512,false);renderer.render(stage,cam);
    image.src=renderer.domElement.toDataURL();
  }finally{resize();dispose(holder);}
  const points=await detectFace(image);
  const avg=(axis,...ids)=>ids.reduce((v,i)=>v+points[i][axis],0)/ids.length;
  const left=avg('x',33,133),right=avg('x',263,362);
  const result={x:f.x+(avg('x',61,291)-.5)*span,half:Math.abs(right-left)*span/2,
    eyes:cy+(.5-avg('y',33,133,263,362))*span,mouth:cy+(.5-avg('y',13,14,61,291))*span};
  if(result.half<f.unit*.08||result.half>f.unit*.23||result.eyes-result.mouth<result.half)throw new Error('Uncertain face landmarks');
  return result;
}
function release(){
  window.autoRigPreview=null;
  audio.pause();action=null;
  if(current){dispose(current.helper);dispose(current.model);current=null;}
  if(download)URL.revokeObjectURL(download);
  download=null;el('save').hidden=true;el('tools').disabled=true;
}
async function build(detect=true){
  const request=++version;
  release();
  try{
    if(!raw)throw new Error('Choose a GLB first.');
    const doc=readManifest(raw),bound=doc.asset.extras?.autoRig;
    if(doc.buffers?.some(b=>b.uri)||doc.images?.some(i=>i.uri))throw new Error('Embed all resources in the GLB.');
    el('mode').disabled=el('rebind').closest('details').hidden=!!bound;
    let result;
    if(bound){
      const bones=bound.full?19:5;
      if(bound.version!==1||doc.skins?.[0]?.joints.length!==bones||
        ![bound.x,bound.mouth,bound.eyes,bound.front,bound.unit].every(Number.isFinite)||
        !doc.meshes.some(m=>m.extras?.targetNames?.includes('Smile')))throw new Error('Invalid automatic rig.');
      result={buffer:raw,fit:bound,bones,targets:13};
    }else{
    const mode=el('mode').value;
    if(detect){
      for(const id of ['dx','dy','my','spacing'])el(id).value=el(id).defaultValue;
      const f=estimateRig(raw,mode);
      status.textContent='Locating the eyes and lips…';
      let landmarks;
      try{landmarks=await locate(raw,f);}catch(e){console.warn('Using geometric estimate',e.message);}
      if(request!==version)return;
      fit={...f,...landmarks,method:landmarks?'detected':'estimated'};
    }
    if(!fit)throw new Error('Select a valid model first.');
    const anchors={x:fit.x+el('dx').value/100,eyes:fit.eyes+el('dy').value/100,
      mouth:fit.mouth+el('my').value/100,half:fit.half*Number(el('spacing').value)};
    result=autoRig(raw,{mode,landmarks:anchors,method:detect?fit.method:'adjusted'});
    }
    const model=await load(result.buffer);
    if(request!==version){dispose(model);return;}
    const helper=new T.SkeletonHelper(model);
    helper.material.depthTest=false;helper.renderOrder=100;helper.visible=el('bones').checked;
    addExpressionTargets(model);
    const profile=createFacialProfile(model);
    const face=createFemalePerformance(model);
    current={model,helper,profile,face,fit:result.fit,motion:createActingMotion(model),arms:createVoiceGestures(model)};
    current.body=createConversationBody(model);
    scene.add(model,helper);
    frame();
    el('actions').replaceChildren();
    for(const name of actions){
      if(!result.fit.full&&['Shrug','Wave','Present','Welcome'].includes(name))continue;
      const button=document.createElement('button');
      button.textContent=name;
      button.onclick=()=>action={name,start:performance.now()};
      el('actions').append(button);
    }
    download=URL.createObjectURL(new Blob([result.buffer],{type:'model/gltf-binary'}));
    el('save').href=download;el('save').hidden=false;el('tools').disabled=false;
    status.textContent=[result.fit.full?'Full body':'Bust',result.bones+' joints',result.targets+' shapes',result.fit.method+' face anchors'].join(' · ');
    current.buffer=result.buffer;
    window.autoRigPreview=current;
  }catch(e){status.textContent=e.message;console.error(e);}
}
el('file').onchange=async()=>{
  const file=el('file').files[0];
  if(!file)return;
  const request=++version;
  const bytes=await file.arrayBuffer();
  if(request!==version)return;
  raw=bytes;fit=null;await build();
};
el('mode').onchange=()=>build();
el('rebind').onclick=()=>build(false);
const input=connectVoiceInput(audio,track=>{voice=track;audio.controls=true;});
audio.controls=false;
async function initVoice(){
  try{
    const [data,clip]=await Promise.all([fetch('../output/speech-sample.json').then(r=>r.json()),fetch(audio.src).then(r=>r.blob())]);
    input.ready(await decodeVoice(clip,data));
  }catch(e){input.ready(null);el('voice-info').textContent=e.message;}
}
initVoice();
let previous=0;
renderer.setAnimationLoop(now=>{
  const dt=Math.min(.1,(now-previous)/1000);previous=now;
  if(!current)return;
  const {profile,face,motion,arms,fit}=current;
  current.body.beforeFrame();motion.beforeFrame();arms.beforeFrame();
  const name=el('mood').value;
  const beat=voice&&!audio.paused?voice.sample(audio.currentTime):null;
  if(beat)Object.assign(beat,gestureAt(voice.gestures,audio.currentTime));
  const speech=beat?.pose??null;
  face.setSpeechPose(speech);
  applyExpression(face,name,speech?{expression:{},blink:0}:null,1);
  face.update(dt,now/1000);
  profile.update(name,1,dt,speech);
  const t=action?Math.min(1,(now-action.start)/1850):0;
  const pose=actionPose(action?.name,t);
  if(fit.full){
    current.weight=T.MathUtils.damp(current.weight||0,1,16,dt);
    const mix=action&&pose.left+pose.right>0?Math.sin(Math.PI*t)**2:0;
    const weight=mix+(1-mix)*current.weight;
    if(weight>.001){
      const combine=k=>((beat?.[k]||0)*current.weight*(1-mix)+(pose[k]||0)*mix)/weight;
      arms.apply({left:combine('left'),right:combine('right'),spread:combine('spread'),speaking:!!beat&&!action,paths:action?null:beat?.paths},weight);
    }
  }
  motion.update(name,1,pose,t,true,dt);
  current.body.update(dt,beat,{action:!!action,gain:fit.full?1:.65});
  if(t>=1)action=null;
  orbit.update();renderer.render(scene,camera);
});
async function start(){
  const local=new URLSearchParams(location.search).has('localRig');
  const request=++version;
  try{
    const bytes=local?await window.parent.actingFile.arrayBuffer():await (await fetch('../output/auto-rig/hy3d-source.glb')).arrayBuffer();
    if(request!==version)return;
    raw=new Uint8Array(bytes).slice().buffer;
    await build();
  }catch(e){status.textContent=e.message;}
}
start();
