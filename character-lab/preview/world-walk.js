import { Vector3, Quaternion, Euler, MathUtils, Matrix4 } from './vendor/three.module.js';
import {seat} from './seated-poses.js';

const rotation = (x, y, z) => new Quaternion().setFromEuler(new Euler(x, y, z));
const smooth = t => t * t * (3 - 2 * t);
const difference = (a, b) => a.clone().sub(b);

// Construct in the neutral pose. Call beforeFrame before other animation layers,
// then update after them. The parent travels along its local +Z in metres.
export function createWorldWalk(model) {
  const bones = new Map();
  model.traverse(o => { if (o.isBone) bones.set(o.name.replaceAll('.', ''), o); });
  const female = bones.has('upperleg01L');
  function joint(maleName, femaleName, side = '') {
    const name = female ? femaleName + side : maleName + (side && '_' + side.toLowerCase());
    const bone = bones.get(name);
    if (!bone) throw new Error('Missing walk joint ' + name);
    return bone;
  }

  // Express the solve in the carrier frame, independent of its heading.
  const inverse = new Quaternion();
  function refresh() {
    inverse.identity();
    if (model.parent) model.parent.getWorldQuaternion(inverse).invert();
  }
  refresh();
  function point(bone) {
    const p = bone.getWorldPosition(new Vector3());
    return model.parent ? model.parent.worldToLocal(p) : p;
  }
  function orientation(bone) {
    return bone.getWorldQuaternion(new Quaternion()).premultiply(inverse).normalize();
  }
  function orient(bone, q) {
    bone.quaternion.copy(orientation(bone.parent).invert().multiply(q));
  }
  function turn(bone, x, y, z) {
    orient(bone, rotation(x, y, z).multiply(orientation(bone)));
  }
  // Use endpoint vectors so the intermediate female twist bones keep their
  // original local transforms, including the non-collinear thigh segments.
  function aim(bone, end, direction) {
    const axis = point(end).sub(point(bone)).normalize();
    const delta = new Quaternion().setFromUnitVectors(axis, direction.normalize());
    orient(bone, delta.multiply(orientation(bone)));
  }

  const hips = joint('Hips', 'root');
  const spine = joint('Spine', 'spine04');
  const neck = joint('Neck', 'neck01');
  const rest = point(hips);
  const hipsRotation = orientation(hips);
  const legs = ['L', 'R'].map((side, i) => {
    const thigh = joint('Thigh', 'upperleg01', side);
    const knee = joint('Shin', 'lowerleg01', side);
    const foot = joint('Foot', 'foot', side);
    const home = point(foot);
    return {
      thigh, knee, foot, home, sign: i ? -1 : 1,
      arm: joint('UpperArm', 'upperarm01', side),
      elbow: joint('Forearm', 'lowerarm01', side),
      wrist: joint('Hand', 'wrist', side),
      index:joint('Finger2_1','finger2-1',side),
      pinky:joint('Finger5_1','finger5-1',side),
      upper: point(thigh).distanceTo(point(knee)),
      lower: point(knee).distanceTo(home),
      flat: orientation(foot), offset: new Vector3(), pitch: 0,
    };
  });
  const length = legs[0].upper + legs[0].lower;
  const saved = [hips, spine, neck, ...legs.flatMap(l => [l.thigh, l.knee, l.foot, l.arm, l.elbow,l.wrist])]
    .map(bone => ({ bone, q: new Quaternion() }));
  const position = new Vector3();
  let applied = false;
  function beforeFrame() {
    if (!applied) return;
    hips.position.copy(position);
    for (const { bone, q } of saved) bone.quaternion.copy(q);
    applied = false;
  }

  let swing = 0, step = null, weight = 0, balance = 0;
  function begin(speed) {
    const leg = legs[swing], support = legs[1 - swing];
    const half = Math.min(.31 * length, .105 + .15 * speed);
    // A step ends when the support foot reaches the back of its stride.
    // Freeze this distance through speed changes to avoid shifting contact.
    step = {
      walking: speed > 0, progress: 0, start: leg.offset.clone(), pitch: leg.pitch, balance,
      overlap: leg.offset.y ? 0 : (speed ? .11 : .16),
      distance: Math.max(.08, support.offset.z + half),
      end: speed ? new Vector3(-leg.sign * .09 * length, 0, half) : new Vector3(),
      lift: speed ? Math.min(.09, .035 + .04 * speed) : Math.max(0, .045 - leg.offset.y),
    };
  }
  function advance(dt, speed) {
    const moving = speed > 0;
    if (step && moving !== step.walking) step = null;
    let remaining = moving ? dt * speed : dt;
    while (remaining > 0) {
      if (!moving && !step && legs[swing].offset.lengthSq() === 0) {
        if (legs[1 - swing].offset.lengthSq() === 0) {
          weight = Math.max(0, weight - remaining * 5);
          break;
        }
        swing = 1 - swing;
      }
      if (!step) begin(speed);
      const leg = legs[swing], support = legs[1 - swing];
      const span = moving ? step.distance : .23;
      const left = (1 - step.progress) * span;
      const amount = Math.min(left, remaining);
      remaining -= amount;
      if (moving) {
        support.offset.z -= amount;
        weight = Math.min(1, weight + amount / .28);
      }
      const phase = step.progress = amount === left ? 1 : step.progress + amount / span;
      // Keep both feet planted through load transfer before toe-off.
      const t = Math.max(0, (phase - step.overlap) / (1 - step.overlap));
      const s = smooth(t);
      balance = MathUtils.lerp(step.balance, -leg.sign * Math.sin(Math.PI * phase), Math.min(1, phase * 3));
      const arc = 16 * t * t * (1 - t) * (1 - t);
      leg.offset.lerpVectors(step.start, step.end, s);
      // Interpolate in ground coordinates for zero horizontal velocity at contact.
      if (moving) leg.offset.z += (s - phase) * span;
      leg.offset.y += step.lift * arc;
      leg.pitch = step.pitch * (1 - s) + arc * (.16 - .23 * t);
      if (phase === 1) {
        balance = 0;
        leg.offset.copy(step.end);
        swing = 1 - swing;
        step = null;
      }
    }
  }

  function solve(leg, target, spread=.09*leg.sign) {
    const { thigh, knee, foot, upper, lower } = leg;
    const hip = point(thigh);
    const axis = difference(target, hip);
    const d = axis.length();
    axis.normalize();
    const along = (upper ** 2 - lower ** 2 + d ** 2) / (2 * d);
    const pole = new Vector3(spread, 0, 1);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
    aim(thigh, knee, axis.multiplyScalar(along).addScaledVector(pole, bend));
    aim(knee, foot, difference(target, point(knee)));
    orient(foot, rotation(leg.pitch, 0, 0).multiply(leg.flat));
  }

  function update(dt, speed, arms = true) {
    if (![dt, speed, dt * speed].every(Number.isFinite) || dt < 0 || speed < 0)
      throw new RangeError('Expected nonnegative seconds and metres per second');
    beforeFrame();
    advance(dt, speed);
    if (!weight) return;
    refresh();
    for (const entry of saved) entry.q.copy(entry.bone.quaternion);
    position.copy(hips.position);
    applied = true;

    const w = smooth(weight);
    const stride = MathUtils.clamp((legs[0].offset.z - legs[1].offset.z) / length, -.7, .7);
    const sway = balance * w;
    const twist = -.16 * stride;
    orient(hips, rotation(0, twist, .035 * sway).multiply(hipsRotation));
    turn(spine, .055 * w, -2 * twist, -.055 * sway);
    turn(neck, -.045 * w, twist, .02 * sway);

    const targets = legs.map(l => l.home.clone().add(l.offset));
    const shift = difference(rest, point(hips));
    shift.x += .035 * sway;
    // Lower the pelvis enough to reach both ankles without stretching.
    let drop = .014 * w + .11 * stride ** 2;
    legs.forEach((leg, i) => {
      const v = point(leg.thigh).add(shift).sub(targets[i]);
      const reach = leg.upper + leg.lower - .002 * w;
      drop = Math.max(drop, v.y - Math.sqrt(Math.max(0, reach ** 2 - v.x ** 2 - v.z ** 2)));
    });
    shift.y -= drop;
    const p = point(hips).add(shift);
    if (model.parent) model.parent.localToWorld(p);
    hips.position.copy(hips.parent.worldToLocal(p));
    legs.forEach((leg, i) => {
      solve(leg, targets[i]);
      if (!arms) return;
      const { arm, elbow, wrist, sign } = leg;
      const a = arm.quaternion.clone(), e = elbow.quaternion.clone();
      const swingZ = -.63 * stride * sign;
      aim(arm, elbow, new Vector3(.17 * sign, -1, swingZ - .12));
      aim(elbow, wrist, new Vector3(.03 * sign, -1, .27 + swingZ * 1.3));
      const amount=w*MathUtils.clamp(Number(arms),0,1);
      arm.quaternion.slerp(a, 1 - amount);
      elbow.quaternion.slerp(e, 1 - amount);
    });
  }
  const hipHeight=(point(legs[0].thigh).y+point(legs[1].thigh).y)/2;
  const drop=hipHeight-seat.height-(female?.075:.088);
  const upperRest=legs.map(l=>[l.arm.quaternion.clone(),l.elbow.quaternion.clone()]);
  // Calibrate the palm plane from the knuckles. Keep the fingers free.
  const palmRest=legs.map(l=>{
    const index=point(l.index),pinky=point(l.pinky);
    const z=index.clone().lerp(pinky,.5).sub(point(l.wrist)).normalize();
    const y=z.clone().cross(pinky.sub(index).multiplyScalar(l.sign)).normalize();
    const basis=new Matrix4().makeBasis(y.clone().cross(z),y,z);
    return new Quaternion().setFromRotationMatrix(basis).invert().multiply(orientation(l.wrist));
  });
  function sit({pose,time,weight:w},motion={}){
    beforeFrame();
    if(!w)return;
    refresh();
    for(const entry of saved)entry.q.copy(entry.bone.quaternion);
    position.copy(hips.position);
    applied=true;
    const [lean,yaw,tilt,width,gap,shift,left,right,edge,cross,open]=pose;
    const breath=Math.sin(time*1.65),sway=Math.sin(time*.93+.3*breath);
    const effort=Math.sin(Math.PI*w);
    const pitch=.36*effort+w*(lean+.012*breath+.032*(motion.accent||0));
    // Keep ankles near the approach point as the hips travel back to the seat.
    const target=rest.clone();
    target.y-=drop*w;
    target.z+=w*(seat.z-seat.front+edge)+.05*effort;
    if(model.parent)model.parent.localToWorld(target);
    hips.position.copy(hips.parent.worldToLocal(target));
    turn(spine,pitch,w*(yaw+.024*sway),w*(tilt+.012*breath));
    turn(neck,-.68*pitch,-.45*yaw*w,-.47*tilt*w);
    for(const [i,l] of legs.entries()){
      const {thigh,knee,foot,sign,arm,elbow,wrist}=l;
      const ankle=l.home.clone().lerp(new Vector3(sign*gap+shift,l.home.y,l.home.z+(i?right:left)),w);
      solve(l,ankle,sign*(.09*(1-w)+width*w)+shift*w*1.5);
      const crossing=Math.max(0,sign*cross)*w;
      if(crossing){
        const a=thigh.quaternion.clone(),b=knee.quaternion.clone(),c=foot.quaternion.clone();
        aim(thigh,knee,new Vector3(-.55*sign,.28+.35*Math.sin(crossing*Math.PI),.81));
        aim(knee,foot,new Vector3(-.26*sign,-1,.06));
        orient(foot,rotation(.41,-.23*sign,0).multiply(l.flat));
        const mix=1-smooth(crossing);
        thigh.quaternion.slerp(a,mix);knee.quaternion.slerp(b,mix);foot.quaternion.slerp(c,mix);
      }
      // Fold elbows over the lap. Bring a gesturing hand up from this rest
      // instead of reaching down toward the standing pose between phrases.
      const a=arm.quaternion.clone(),b=elbow.quaternion.clone();
      const lift=motion[i?'right':'left']||0;
      const spread=motion.paths?.[i]?.[1]||0;
      const free=motion.manual||(i?motion.wave:0)||0;
      arm.quaternion.copy(upperRest[i][0]);elbow.quaternion.copy(upperRest[i][1]);
      const beat=.015*Math.sin(1.7*time+sign)+lift;
      aim(arm,elbow,new Vector3(sign*(.14+open+.14*lift),-1,.24+.38*lift));
      const rise=Math.max(0,-sign*cross)*.73+Math.max(0,sign*cross)*.18
        +.32*Math.sin(Math.PI*Math.abs(cross));
      const inward=-.31+open+spread*2;
      aim(elbow,wrist,new Vector3(sign*inward+shift*.85,-.89+rise+beat*2.15+.26*lean,.89));
      const blend=1-w*(1-free);
      arm.quaternion.slerp(a,blend);elbow.quaternion.slerp(b,blend);
      const relaxed=rotation(.29+.18*open-.14*Math.max(0,-sign*cross),-.23*sign+shift,-.22*sign).multiply(palmRest[i]);
      orient(wrist,orientation(wrist).slerp(relaxed,(1-blend)*(1-smooth(Math.min(1,2*lift)))));
    }
  }
  return { beforeFrame, update, sit,drop };
}
