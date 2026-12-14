import {MathUtils, Quaternion, Euler, Vector3, Matrix4} from './vendor/three.module.js';
import {resolveJoint} from './joint-profile.js';

// Values in model space, +Y up and +Z forward. Mouth poses are idle only.
export const expressions = {
  Neutral: {face:{}, head:[0,0,0]},
  Friendly: {face:{Smile:.68,BrowRaise:.17}, head:[.012,-.025,.03]},
  Joyful: {face:{Smile:1,BrowRaise:.38,BlinkL:.14,BlinkR:.14}, mouth:{JawOpen:.32,UpperLipRaise:.78,LipStretch:.18}, head:[-.07,.02,-.055]},
  Curious: {face:{BrowRaise:.28,OneBrow:.66,Smile:.16}, head:[.04,.12,.135]},
  Surprised: {face:{BrowRaise:1}, mouth:{JawOpen:.64,LipPucker:.48}, head:[-.105,0,0]},
  Concerned: {face:{InnerBrow:.94,BrowFrown:.36,Downturn:.7}, head:[.072,-.07,-.063]},
  Angry: {face:{BrowFrown:1,BlinkL:.18,BlinkR:.18,Downturn:.34}, mouth:{LipSeal:.63,LipStretch:.42}, head:[.135,.045,-.022]},
  Skeptical: {face:{OneBrow:1,BrowFrown:.42,BlinkR:.31}, mouth:{LipPucker:.18}, head:[-.035,-.18,-.11]},
  Sad: {face:{InnerBrow:.85,BlinkL:.27,BlinkR:.27,Downturn:.68}, head:[.155,.085,.075]},
  Playful: {face:{Smile:.46,OneBrow:.7,BlinkR:.93}, mouth:{JawOpen:.16,UpperLipRaise:.6}, head:[-.035,-.095,-.085]},
};
// Forward lean, turn and shoulder lifts in radians, relative to the animated base.
const posture={
  Angry:[.062,-.032,.075,.074], Playful:[.023,.075,.012,.135],
  Sad:[.058,0,-.08,-.072], Joyful:[-.034,-.02,.062,.047],
  Surprised:[-.065,0,.102,.102], Curious:[.028,.065,.065,0],
  Skeptical:[-.03,-.068,.008,.081], Concerned:[.042,-.048,.018,.026],
};
export function speakingStyle(name) {
  if (['Sad','Angry','Concerned'].includes(name)) return 'concerned';
  if (['Curious','Surprised','Skeptical'].includes(name)) return 'curious';
  return name==='Neutral' ? 'neutral' : 'friendly';
}

// Infer midline and scale from each character's actual eyelid displacement fields.
export function addExpressionTargets(model) {
  const meshes=[];
  let reference, largest=0;
  model.traverse(m=>{
    const dict=m.morphTargetDictionary, g=m.geometry;
    if (!dict || !g?.morphTargetsRelative || !g.morphAttributes.position ||
        !['BlinkL','BlinkR','Smile','BrowRaise'].every(k=>k in dict)) return;
    meshes.push(m);
    if (g.attributes.position.count>largest) { largest=g.attributes.position.count;reference=m; }
  });
  if (!reference) return false;
  function centroid(key) {
    const g=reference.geometry, delta=g.morphAttributes.position[reference.morphTargetDictionary[key]];
    const center=new Vector3(),point=new Vector3();
    let total=0;
    for(let i=0;i<delta.count;i++){
      const w=point.fromBufferAttribute(delta,i).lengthSq();
      center.addScaledVector(point.fromBufferAttribute(g.attributes.position,i),w);
      total+=w;
    }
    return total ? center.divideScalar(total) : null;
  }
  const l=centroid('BlinkL'),r=centroid('BlinkR'),mouth=centroid('Smile');
  if (!l || !r || !mouth || Math.abs(l.x-r.x)<1e-6) return false;
  const mid=(l.x+r.x)*.5, span=(l.x-r.x)*.5;
  const smooth=MathUtils.smoothstep;
  const processed=new Set();
  for(const mesh of meshes) {
    const g=mesh.geometry, dict=mesh.morphTargetDictionary;
    if ('OneBrow' in dict) continue;
    for (const [name,source] of [['OneBrow','BrowRaise'],['InnerBrow','BrowRaise'],['Downturn','Smile']]) {
      if (!processed.has(g)) {
        for(const [kind,attrs] of Object.entries(g.morphAttributes)) {
          const copy=attrs[dict[source]].clone();
          copy.name=name;
          for(let i=0;i<copy.count;i++) {
            const x=(g.attributes.position.getX(i)-mid)/span;
            const y=(g.attributes.position.getY(i)-mouth.y)/Math.abs(span);
            const factor=name==='OneBrow' ? smooth(x,-.22,.22) :
              name==='InnerBrow' ? 1-smooth(Math.abs(x),.4,1.34) :
              -smooth(Math.abs(x),.29,.74)*(1-smooth(Math.abs(y),.35,1.1));
            const lateral=name==='Downturn' && kind==='position' ? .15 : 1;
            copy.setXYZ(i,copy.getX(i)*factor*lateral,copy.getY(i)*factor,copy.getZ(i)*factor*lateral);
          }
          attrs.push(copy);
        }
      }
      dict[name]=mesh.morphTargetInfluences.length;
      mesh.morphTargetInfluences.push(0);
    }
    processed.add(g);
  }
  return true;
}

const faceKeys=[...new Set(Object.values(expressions).flatMap(e=>Object.keys(e.face)))];
const mouthKeys=['JawOpen','LipPucker','LipStretch','LipSeal','UpperLipRaise'];
export function applyExpression(face,name,sample=null,intensity=1) {
  const preset=expressions[name];
  for(const key of faceKeys) {
    const base=preset.face[key] || 0;
    const timed=sample?.expression[key] || 0;
    let value=sample ? .76*base+.24*timed : base;
    if (sample && key==='Downturn') value=0; // Keep the speech contact surface intact.
    if (key.startsWith('Blink') && sample) value=Math.max(sample.blink,value*intensity);
    else if (!['Smile','BrowRaise','BrowFrown'].includes(key)) value*=intensity;
    face.setShape(key,value);
  }
  face.setBlinkPose(null);
  for(const key of mouthKeys) face.setShape(key,sample ? 0 : intensity*(preset.mouth?.[key] || 0));
}
export function clearExpression(face) {
  for(const key of [...faceKeys,...mouthKeys]) face.setShape(key,0);
}

export const actions=['Nod','Shake head','Look left','Look right','Shrug','Wave','Present','Welcome','Bow'];
const pulse=(s)=>Math.sin(Math.PI*s)**2;
export function actionPose(action,progress) {
  const t=MathUtils.clamp(progress,0,1);
  const p=pulse(t), swing=Math.sin(4*Math.PI*t)*p;
  const out={pitch:0,yaw:0,roll:0,lean:0,turn:0,shrug:0,left:0,right:0,spread:0,wave:0};
  switch(action) {
    case 'Nod':out.pitch=.21*swing+.055*p;break;
    case 'Shake head':out.yaw=.32*swing;break;
    case 'Look left':case 'Look right':
      out.yaw=(action==='Look left'?1:-1)*.55*p;out.turn=.20*out.yaw;break;
    case 'Shrug':out.shrug=.27*p;out.roll=.11*p;out.left=out.right=.62*p;out.spread=.28*p;break;
    case 'Wave':out.wave=MathUtils.smoothstep(t,0,.29)*(1-MathUtils.smoothstep(t,.72,1));out.roll=-.06*p;out.turn=.09*p;break;
    case 'Present':out.left=.94*p;out.spread=.36*p;out.turn=.18*p;out.yaw=.21*p;break;
    case 'Welcome':out.left=out.right=.85*p;out.spread=.48*p;out.lean=.065*p;break;
    case 'Bow':out.lean=.25*p;out.pitch=.18*p;break;
  }
  return out;
}
export function createActingMotion(model) {
  const slots=[];
  const frame=new Quaternion(),local=new Quaternion(),angles=new Euler(),q=new Quaternion();
  function bind(role) {
    const joint=resolveJoint(model,role);
    if (!joint) return ()=>{};
    const base=new Quaternion(),applied=new Quaternion();
    let active=false;
    slots.push(()=>{if(active && joint.quaternion.equals(applied))joint.quaternion.copy(base);active=false;});
    return (x,y,z)=>{
      if (!(x||y||z)) return;
      joint.parent.getWorldQuaternion(local).invert().multiply(frame);
      base.copy(joint.quaternion);
      applied.copy(local).multiply(q.setFromEuler(angles.set(x,y,z))).multiply(local.invert()).multiply(base);
      joint.quaternion.copy(applied);active=true;
    };
  }
  const spine=bind('chest'),head=bind('head');
  const left=bind('leftClavicle'),right=bind('rightClavicle');
  const waveArm=bind('rightUpperArm'),waveElbow=bind('rightForearm');
  // Calibrate the open palm from the rig instead of assuming wrist axes.
  const wrist=resolveJoint(model,'rightWrist');
  const fingers=new Map();
  wrist?.traverse(b=>{if(b.isBone)fingers.set(b.name.replace(/[._ -]/g,'').toLowerCase(),b);});
  const point=b=>b.getWorldPosition(new Vector3());
  const [index,middle,little]=[2,3,5].map(n=>fingers.get('finger'+n+'1r'));
  let wavePalm;
  if(index&&middle&&little){
    const up=point(middle).sub(point(wrist)).normalize();
    const normal=up.clone().cross(point(little).sub(point(index))).normalize();
    if(normal.lengthSq()>.9){
      const basis=new Matrix4().makeBasis(up.clone().cross(normal),up,normal);
      const offset=new Quaternion().setFromRotationMatrix(basis).invert().multiply(wrist.getWorldQuaternion(new Quaternion()));
      const base=new Quaternion(),applied=new Quaternion();
      let active=false;
      slots.push(()=>{if(active&&wrist.quaternion.equals(applied))wrist.quaternion.copy(base);active=false;});
      wavePalm=(amount,t)=>{
        base.copy(wrist.quaternion);
        wrist.parent.getWorldQuaternion(local).invert().multiply(frame);
        const sweep=.29*Math.sin(8*Math.PI*t-.42);
        local.multiply(q.setFromEuler(angles.set(.14,.12,sweep))).multiply(offset);
        applied.copy(base).slerp(local,MathUtils.smoothstep(amount,.27,1));
        wrist.quaternion.copy(applied);active=true;
      };
    }
  }
  function beforeFrame(){for(const restore of slots)restore();}
  function update(name,strength,pose,t,allowBody,dt) {
    beforeFrame();
    model.getWorldQuaternion(frame);
    const target=expressions[name]?.head || [0,0,0];
    const alpha=1-Math.exp(-dt/.10);
    for(let i=0;i<3;i++)held[i]+=(strength*target[i]-held[i])*alpha;
    const body=posture[name];
    for(let i=0;i<4;i++)held[3+i]+=((body?.[i]||0)*strength-held[3+i])*(1-Math.exp(-dt/.19));
    if(allowBody){
      spine(pose.lean+held[3],pose.turn+held[4],0);
      left(0,0,pose.shrug+held[5]);right(0,0,-pose.shrug-held[6]);
      waveArm(-.38*pose.wave,0,-1.0*pose.wave);
      waveElbow(-.46*pose.wave,0,(-1.72+.24*Math.sin(8*Math.PI*t))*pose.wave);
      if(pose.wave)wavePalm?.(pose.wave,t);
    }
    head(held[0]+pose.pitch,held[1]+pose.yaw,held[2]+pose.roll);
  }
  const held=new Float32Array(7);
  return {beforeFrame,update,reset(){beforeFrame();held.fill(0);}};
}
