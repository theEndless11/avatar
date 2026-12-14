import {Quaternion,Euler,MathUtils} from './vendor/three.module.js';
import {resolveJoint} from './joint-profile.js';

const unit=x=>Number.isFinite(x)?MathUtils.clamp(x,0,1):0;
const sin=Math.sin;

// Add rotations in character space. Restore in reverse layer order before
// animation sampling so that pauses, clip changes and seeks cannot add drift.
export function createConversationBody(model){
  const frame=new Quaternion(),q=new Quaternion(),angles=new Euler(),local=new Quaternion();
  const joints=new Map();
  model.traverse(o=>{if(o.isBone)joints.set(o.name.toLowerCase(),o);});
  const slots=[];
  function bind(role,rate){
    const bone=resolveJoint(model,role)||joints.get(role);
    if(!bone||slots.some(s=>s.bone===bone))return ()=>{};
    const slot={bone,base:new Quaternion(),applied:new Quaternion(),offset:new Quaternion(),active:false};
    slots.push(slot);
    return (x,y,z)=>{
      const {base,applied,offset}=slot;
      offset.slerp(q.setFromEuler(angles.set(x*gain,y*gain,z*gain)),1-Math.exp(-rate*dt));
      bone.parent.getWorldQuaternion(local).invert().multiply(frame);
      base.copy(bone.quaternion);
      applied.copy(local).multiply(offset).multiply(local.invert()).multiply(base).normalize();
      bone.quaternion.copy(applied);
      slot.active=true;
    };
  }
  const chest=bind('chest',13),head=bind('head',26);
  const waist=bind(joints.has('spine04')?'spine04':'spine',8);
  const neck=bind(joints.has('neck01')?'neck01':'neck',19);
  const sides=['left','right'].map((side,i)=>({
    sign:i?-1:1,shoulder:bind(side+'Clavicle',21),arm:bind(side+'UpperArm',16),elbow:bind(side+'Forearm',20)
  }));
  function beforeFrame(){
    for(const s of slots){
      if(s.active&&s.bone.quaternion.equals(s.applied))s.bone.quaternion.copy(s.base);
      s.active=false;
    }
  }
  let time=0,dt=0,gain=1;
  function reset(){
    beforeFrame();
    for(const s of slots)s.offset.identity();
    time=0;
  }
  function update(delta,voice,options={}){
    beforeFrame();
    dt=Number.isFinite(delta)?MathUtils.clamp(delta,0,.12):0;
    time+=dt;
    const t=time;
    gain=Math.min(1.5,Math.max(0,options.gain??1));
    if(!gain)return reset();
    model.getWorldQuaternion(frame);
    const left=unit(voice?.left),right=unit(voice?.right);
    const hit=unit(voice?.accent),energy=unit(voice?.energy);
    const emphasis=hit*.76+energy*.24;
    const breath=sin(1.63*t+.32*sin(.75*t));
    const sway=sin(1.21*t+.49*sin(.91*t))+.36*sin(2.48*t);
    const lead=left-right;
    const weight=.016*sway+.043*lead;
    const turn=.024*sin(1.51*t)+.108*lead;
    const pitch=.012*breath+.048*emphasis+.023*(left+right);
    // Split trunk bending over the available chain. Keep hips and feet planted.
    waist(.38*pitch,.36*turn,.37*weight);
    chest(.72*pitch,.74*turn,.76*weight);
    const free=options.action?0:1;
    neck(free*(.026*hit-.011*breath),-.34*turn*free,-.39*weight*free);
    head(free*(.041*hit-.026*energy+.012*sin(t*2.27)),free*(-.50*turn+.022*sin(1.86*t)),free*(-.45*weight+.017*sin(1.63*t+.7)));
    for(const {sign,shoulder,arm,elbow} of sides){
      const lift=sign>0?left:right;
      const lag=sin(1.65*t+sign*.27);
      const beat=lift*.72;
      shoulder(-.035*beat,sign*(.047*lift+.012*sway),sign*(.018*breath+.07*beat+.015*emphasis));
      arm(free*(-.031*lag-.095*beat),free*sign*(.032*sway+.054*lift),free*sign*(.019*lag+.093*beat));
      elbow(free*(-.031-.027*lag-.048*lift),free*sign*.044*lift,free*sign*.023*sway);
    }
  }
  return {update,beforeFrame,reset,bones:slots.map(s=>s.bone.name)};
}
