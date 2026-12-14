import * as T from './vendor/three.module.js';
import {expressions, actions, actionPose, createActingMotion} from './acting-library.js';
import {createVoiceGestures} from './voice-gestures.js';
import {createFacialProfile} from './facial-profile.js';
import {createConversationBody} from './conversation-body.js';
import {createSocialGaze} from './social-gaze.js';

// The combined character has one four-channel expression timeline and a
// separate short hair mesh. Preserve its original skinning and hairline.
export function combinedExpression(name) {
  const f=expressions[name].face;
  return {smile:f.Smile||0,BrowRaise:f.BrowRaise||0,BrowLower:f.BrowFrown||0,
    BrowInnerUp:f.InnerBrow||f.OneBrow||0};
}

export function createShortStyles(model) {
  const hair=model.getObjectByName('Hair_short01');
  if(!hair?.isMesh)return null;
  const base=hair.geometry;
  const bounds=new T.Box3().setFromBufferAttribute(base.attributes.position);
  const size=bounds.getSize(new T.Vector3());
  const cache=new Map([['Original',base]]);
  function set(name) {
    if(!['Original','Side sweep','Quiff'].includes(name))return;
    if(!cache.has(name)) {
      const g=base.clone(), p=g.attributes.position;
      for(let i=0;i<p.count;i++) {
        const y=(p.getY(i)-bounds.min.y)/size.y,z=(p.getZ(i)-bounds.min.z)/size.z;
        const cap=T.MathUtils.smoothstep(y,.62,.96);
        const front=T.MathUtils.smoothstep(z,.33,.95);
        const lift=cap*(.35+.65*front);
        const sweep=name==='Side sweep';
        p.setXYZ(i,p.getX(i)+(sweep ? .15*size.x*lift:0),p.getY(i)+size.y*lift*(sweep ? .06:.19),
          p.getZ(i)-size.z*lift*(sweep ? .03:.10));
      }
      g.computeVertexNormals();g.computeBoundingSphere();g.computeBoundingBox();cache.set(name,g);
    }
    hair.geometry=cache.get(name);
  }
  return {set};
}

export function installCombinedStyles(model, presets, element,outfit) {
  const face=createFacialProfile(model);
  face.bindSkin();
  const motion=createActingMotion(model),arms=createVoiceGestures(model);
  const hair=createShortStyles(model);
  const clothes=[];
  model.traverse(o=>{
    if(!o.isMesh || !/^Training(Top|Shorts)_Fabric$/.test(o.material?.name))return;
    const top=o.material.name.startsWith('TrainingTop');
    const variants=[o.material,...(top?[0x1c6261,0x9a314c]:[0x152a34,0x32263a]).map(color=>
      new T.MeshStandardMaterial({color,roughness:.78,side:o.material.side}))];
    clothes.push({o,variants});
  });
  const form=element('combined-styles');
  form.hidden=false;
  for(const name of Object.keys(expressions)){
    presets[name]=combinedExpression(name);
    element('expression').add(new Option(name,name));
  }
  element('combined-face').onchange=e=>{
    element('expression').value=e.target.value;
    element('expression').onchange({target:element('expression')});
  };
  for(const name of Object.keys(expressions))element('combined-face').add(new Option(name,name));
  element('combined-hair').disabled=!hair;
  element('combined-hair').onchange=e=>hair?.set(e.target.value);
  const kit=element('combined-kit');
  for(const name of outfit.styles.slice(1))kit.add(new Option(name,name));
  if(outfit.style!=='Training')kit.value=outfit.style;
  kit.onchange=e=>{
    const index=e.target.selectedIndex;
    outfit.setStyle(index<3?'Training':kit.value);
    for(const {o,variants} of clothes)o.material=variants[index<3?index:0];
    element('outfit').checked=true;
    element('outfit').onchange({target:element('outfit')});
  };
  const body=createConversationBody(model);
  const gaze=createSocialGaze(model);
  let active=null;
  for(const name of actions) {
    const button=document.createElement('button');
    button.textContent=name;
    button.onclick=()=>{active={name,start:performance.now()};};
    element('combined-actions').append(button);
  }
  return {
    get active(){return !!active;},
    cancel(){active=null;},
    beforeFrame(){gaze.beforeFrame();body.beforeFrame();motion.beforeFrame();arms.beforeFrame();},
    update(dt,speech,live,camera,line){
      const name=element('expression').value;
      face.update(name,1,dt,speech);
      const t=active?Math.min(1,(performance.now()-active.start)/(active.name==='Wave'?2250:1650)):0;
      const pose=actionPose(active?.name,t);
      if(active && ['Present','Welcome','Shrug'].includes(active.name))
        arms.apply(pose, Math.sin(t*Math.PI)**2);
      else if(!active&&line)arms.apply(line,Math.min(1,2.1*Math.max(line.left,line.right)));
      motion.update(name,1,pose,t,true,dt);
      if(live){
        const frame=line||(speech?{energy:speech.jaw}:null);
        body.update(dt,frame,{gain:.58,action:!!active});
        if(!active)gaze.update(dt,camera,frame);
      }
      if(t>=1)active=null;
    }
  };
}
