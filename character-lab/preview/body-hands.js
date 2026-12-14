import * as THREE from './vendor/three.module.js';

export const handPoses = {
  animation: null,
  open: [0, 0, 0, 0, 0],
  relaxed: [.08, .18, .22, .26, .3],
  point: [.12, .02, .65, .65, .65],
  curl: [.2, .65, .65, .65, .65],
};

export function fingerFlexion(finger, segment, curl) {
  if (!Number.isInteger(finger) || finger < 1 || finger > 5 ||
      !Number.isInteger(segment) || segment < 1 || segment > 3 || !Number.isFinite(curl)) {
    throw new TypeError('Invalid finger flexion');
  }
  const factors = finger === 1 ? [.35, 1, .8] : [.8, 1.2, .75];
  const limits = finger === 1 ? [.15, .35, .3] : [.65, .9, .6];
  return Math.min(limits[segment - 1], Math.max(0, curl) * factors[segment - 1]);
}

export function oppositionAxis(model, side) {
  const thumb = model.getObjectByName(`Finger1_1_${side}`);
  const next = model.getObjectByName(`Finger1_2_${side}`);
  const middle = model.getObjectByName(`Finger3_1_${side}`);
  if (!thumb?.isBone || !next?.isBone || !middle?.isBone) return new THREE.Vector3();
  const origin = thumb.getWorldPosition(new THREE.Vector3());
  const forward = next.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
  const inward = middle.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
  const axis = new THREE.Vector3().crossVectors(forward, inward);
  if (axis.lengthSq() < 1e-10) return new THREE.Vector3();
  return axis.normalize().applyQuaternion(thumb.getWorldQuaternion(new THREE.Quaternion()).invert());
}

export function createBodyHands(model) {
  const axis = new THREE.Vector3(1, 0, 0);
  const sides = {};
  let applied = false;
  model.updateMatrixWorld(true);
  for (const side of ['l', 'r']) {
    const bones = [];
    for (let finger = 1; finger <= 5; finger++) {
      for (let segment = 1; segment <= 3; segment++) {
        const bone = model.getObjectByName(`Finger${finger}_${segment}_${side}`);
        if (!bone?.isBone) throw new Error(`Missing finger joint: ${finger}/${segment}/${side}`);
        bones.push({ bone, finger, segment, base: bone.quaternion.clone(), rest: bone.quaternion.clone() });
      }
    }
    sides[side] = { bones, pose: 'animation', weight: 0, curls: [0, 0, 0, 0, 0],
      oppositionAxis: oppositionAxis(model, side), opposition: 0 };
  }
  return {
    restore() {
      if (!applied) return;
      for (const state of Object.values(sides)) {
        for (const { bone, base } of state.bones) bone.quaternion.copy(base);
      }
      applied = false;
    },
    set(side, pose) {
      if (!Object.hasOwn(sides, side) || !Object.hasOwn(handPoses, pose)) throw new Error('Unknown hand or pose');
      sides[side].pose = pose;
    },
    update(delta, immediate = false) {
      if (!Number.isFinite(delta) || delta < 0) return;
      if (applied) throw new Error('Restore hand overlays before applying another frame');
      applied = true;
      const amount = immediate ? 1 : 1 - Math.exp(-14 * Math.min(delta, .1));
      for (const state of Object.values(sides)) {
        const target = handPoses[state.pose];
        state.weight += ((target ? 1 : 0) - state.weight) * amount;
        if (target) state.curls = state.curls.map((value, index) => value + (target[index] - value) * amount);
        const oppositionTarget = state.pose === 'curl' ? .25 : state.pose === 'point' ? .15 : state.pose === 'relaxed' ? .06 : 0;
        state.opposition += (oppositionTarget - state.opposition) * amount;
        for (const { bone, finger, segment, base, rest } of state.bones) {
          base.copy(bone.quaternion);
          const local = new THREE.Quaternion().setFromAxisAngle(axis, -fingerFlexion(finger, segment, state.curls[finger - 1]));
          if (finger === 1 && segment === 1 && state.oppositionAxis.lengthSq() > 0) {
            local.premultiply(new THREE.Quaternion().setFromAxisAngle(state.oppositionAxis, state.opposition));
          }
          const rotation = rest.clone().multiply(local);
          bone.quaternion.slerp(rotation, state.weight);
        }
      }
    },
  };
}
