import {Quaternion, Euler, Vector3} from './vendor/three.module.js';
import {resolveJoint} from './joint-profile.js';

// Convert offsets from the model's coordinate frame so the two arms mirror
// each other even when their exported bone axes differ.
export function createVoiceGestures(model) {
  const arms = [],hands=[];
  const fingers=new Map();
  model.traverse(o=>{if(o.isBone)fingers.set(o.name.toLowerCase().replace(/[._ -]/g,''),o);});
  const point=o=>o.getWorldPosition(new Vector3());
  for (const sign of [1,-1]) {
    const side = sign === 1 ? 'left' : 'right';
    for (const joint of ['UpperArm','Forearm']) {
      const bone = resolveJoint(model, side + joint);
      if (bone) arms.push({bone, sign, elbow:joint==='Forearm',
        base:new Quaternion(), applied:new Quaternion(), active:false});
    }
    const wrist=resolveJoint(model,side+'Wrist');
    if(!wrist)continue;
    const finger=(n,k)=>fingers.get('finger'+n+k+side[0]);
    const middle=finger(3,1),index=finger(2,1),little=finger(5,1);
    const axis=middle?point(middle).sub(point(wrist)).normalize():point(wrist).sub(point(wrist.parent)).normalize();
    const inverse=o=>o.getWorldQuaternion(new Quaternion()).invert();
    const palm=index&&little&&middle?axis.clone().cross(point(index).sub(point(little))).normalize().multiplyScalar(sign):null;
    const flex=palm?axis.clone().cross(palm).normalize():null;
    const track=(bone,direction,kind,curl=0)=>hands.push({bone,kind,sign,curl,
      axis:direction.applyQuaternion(inverse(bone)),base:new Quaternion(),applied:new Quaternion(),active:false});
    if(axis.lengthSq()>.9)track(wrist,axis.clone(),'roll');
    if(!flex||flex.lengthSq()<.9)continue;
    track(wrist,flex.clone(),'bend');
    const thumb=finger(1,1),tip=finger(1,3);
    if(thumb&&tip){
      const thumbDir=point(tip).sub(point(thumb)).projectOnPlane(palm).normalize();
      const tuck=Math.atan2(palm.dot(thumbDir.clone().cross(axis)),thumbDir.dot(axis));
      track(thumb,palm.clone(),'thumb',Math.max(-.55,Math.min(.55,.48*tuck)));
    }
    // Bring splayed fingers toward the middle finger in the palm plane.
    // Measure the bind pose so already relaxed hands need little adjustment.
    const heading=n=>{
      const a=finger(n,1),b=finger(n,2);
      return a&&b?point(b).sub(point(a)).projectOnPlane(palm).normalize():null;
    };
    const center=heading(3);
    for(let n=2;n<=5;n++){
      const direction=heading(n);
      if(n!==3&&direction&&center){
        const angle=Math.atan2(palm.dot(direction.clone().cross(center)),direction.dot(center));
        if(Math.abs(angle)<.65)track(finger(n,1),palm.clone(),'spacing',.87*angle);
      }
    }
    for(let n=2;n<=5;n++)for(let k=1;k<=3;k++){
      const bone=finger(n,k);
      if(bone)track(bone,flex.clone(),'curl',(.10+.027*(n-2))*[0,.75,1,.62][k]);
    }
  }
  const restore=[...arms,...hands].reverse();
  const frame=new Quaternion(), local=new Quaternion(), rotation=new Quaternion(), angles=new Euler();
  function beforeFrame() {
    for (const arm of restore) {
      if (arm.active && arm.bone.quaternion.equals(arm.applied)) arm.bone.quaternion.copy(arm.base);
      arm.active=false;
    }
  }
  function apply({left,right,spread=0,speaking=false,paths,wave=0,time=0}, weight) {
    beforeFrame();
    model.getWorldQuaternion(frame);
    for (const arm of arms) {
      const {sign,bone,elbow}=arm;
      const lift=sign===1 ? left : right;
      const reach=speaking?lift:0;
      const rest=(1-(sign<0?wave:0))*Math.max(0,1-lift*1.32);
      const drift=.67*Math.sin(time*(1.13+sign*.14))+.33*Math.sin(.68*time*sign);
      const pitch=elbow ? -.08-.72*lift-.17*reach+rest*(.45+.042*drift) : -.16*lift-.055*reach;
      const path=paths?.[sign>0?0:1];
      const yaw=elbow ? -sign*(.18+.37*lift+.28*reach+(path?.[2]||0)) : 0;
      const roll=elbow ? 0 : sign*(-.52+rest*(.022+.014*drift)+.12*lift+spread-.12*reach+(path?.[1]||0));
      bone.parent.getWorldQuaternion(local).invert().multiply(frame);
      // Turn the raised forearm inward after flexion, keeping the elbow out.
      rotation.setFromEuler(angles.set(pitch*weight,yaw*weight,roll*weight,speaking?'YXZ':'XYZ'));
      arm.base.copy(bone.quaternion);
      arm.applied.copy(local).multiply(rotation).multiply(local.invert()).multiply(arm.base);
      bone.quaternion.copy(arm.applied);
      arm.active=true;
    }
    for(const h of hands){
      const path=paths?.[h.sign>0?0:1];
      const open=h.sign<0?wave:0;
      const angle=h.kind==='thumb'?h.curl*(1-open)*(1-(path?.[0]||0)):
        h.kind==='spacing'?h.curl*(1-.23*open):h.kind==='curl'?h.curl*(.42-.3*(path?.[0]||0)-1.14*open):
        h.kind==='roll'?h.sign*(path?.[3]||0):(path?.[4]||0);
      if(!angle)continue;
      h.base.copy(h.bone.quaternion);
      h.applied.copy(h.base).multiply(rotation.setFromAxisAngle(h.axis,angle*weight));
      h.bone.quaternion.copy(h.applied);
      h.active=true;
    }
  }
  return {beforeFrame,apply};
}
