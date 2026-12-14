import * as THREE from './vendor/three.module.js';
import { fingerFlexion, handPoses, oppositionAxis } from './body-hands.js';

const ease = value => {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded ** 3 * (bounded * (bounded * 6 - 15) + 10);
};

export function armActivity(events, time, side) {
  if (!Number.isFinite(time) || time < 0) return { lift: 0, openness: 0 };
  let lift = 0;
  let openness = 0;
  for (const event of events) {
    if (event.side !== side) continue;
    const duration = event.kind === 'offer' ? 1.3 : event.kind === 'present' ? 1.05 : .8;
    const envelope = ease((time - event.peak + .7) / .7) * ease((event.peak + duration - time) / duration);
    const contribution = envelope * (.65 + .25 * (event.amplitude ?? 1));
    lift += (1 - lift) * contribution;
    if (event.kind !== 'beat') openness += (1 - openness) * envelope * (event.kind === 'offer' ? 1 : .6);
  }
  return { lift, openness };
}

export function createSpeechArms(model, clips) {
  model.updateMatrixWorld(true);
  const opposition = Object.fromEntries(['l', 'r'].map(side => [side, oppositionAxis(model, side)]));
  const saved = new Map();
  const rest = new Map();
  const tracks = [];
  const idle = clips.find(clip => clip.name === 'Idle');
  const explain = clips.find(clip => clip.name === 'Explain');
  for (const track of explain?.tracks ?? []) {
    const match = /^(UpperArm|Forearm|Hand|Finger\d_\d)_([lr])\.quaternion$/.exec(track.name);
    const base = idle?.tracks.find(candidate => candidate.name === track.name);
    const bone = model.getObjectByName(track.name.split('.')[0]);
    if (!match || !base || !bone?.isBone) continue;
    tracks.push({ bone, side: match[2], name: match[1], idle: base.createInterpolant(), explain: track.createInterpolant() });
    rest.set(bone, bone.quaternion.clone());
  }
  const first = new THREE.Quaternion();
  const second = new THREE.Quaternion();
  const rotation = new THREE.Quaternion();
  const thumbRotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  function restore() {
    for (const [bone, quaternion] of saved) bone.quaternion.copy(quaternion);
    saved.clear();
  }
  return {
    restore,
    apply(events, time, strength) {
      restore();
      const clock = Number.isFinite(time) ? Math.max(0, time) : 0;
      for (const entry of tracks) {
        const { bone, side, name } = entry;
        saved.set(bone, bone.quaternion.clone());
        const activity = armActivity(events, time, side);
        const lift = activity.lift * strength;
        first.fromArray(entry.idle.evaluate(clock % idle.duration));
        second.fromArray(entry.explain.evaluate((clock * .55) % explain.duration));
        bone.quaternion.copy(first).slerp(second, lift);
        const finger = /^Finger(\d)_(\d)$/.exec(name);
        if (finger) {
          const digit = Number(finger[1]);
          const segment = Number(finger[2]);
          const relaxation = 1 - activity.openness * strength * .65;
          const curl = handPoses.relaxed[digit - 1] * relaxation;
          rotation.setFromAxisAngle(axis, -fingerFlexion(digit, segment, curl));
          if (digit === 1 && segment === 1 && opposition[side].lengthSq() > 0) {
            rotation.premultiply(thumbRotation.setFromAxisAngle(opposition[side], .06 * relaxation));
          }
          bone.quaternion.copy(rest.get(bone)).multiply(rotation);
        }
      }
      model.updateMatrixWorld(true);
      for (const side of ['l', 'r']) {
        const forearm = model.getObjectByName(`Forearm_${side}`);
        const hand = model.getObjectByName(`Hand_${side}`);
        const index = model.getObjectByName(`Finger2_1_${side}`);
        const little = model.getObjectByName(`Finger5_1_${side}`);
        const middle = model.getObjectByName(`Finger3_1_${side}`);
        if (!forearm || !hand || !index || !little || !middle || !saved.has(forearm)) continue;
        const wrist = hand.getWorldPosition(new THREE.Vector3());
        const forward = middle.getWorldPosition(new THREE.Vector3()).sub(wrist).normalize();
        const across = little.getWorldPosition(new THREE.Vector3()).sub(index.getWorldPosition(new THREE.Vector3())).normalize();
        const normal = new THREE.Vector3().crossVectors(forward, across).multiplyScalar(side === 'l' ? -1 : 1).normalize();
        const longitudinal = new THREE.Vector3(0, 1, 0).applyQuaternion(forearm.getWorldQuaternion(new THREE.Quaternion())).normalize();
        const projected = normal.clone().addScaledVector(longitudinal, -normal.dot(longitudinal)).normalize();
        const target = up.clone().addScaledVector(longitudinal, -up.dot(longitudinal)).normalize();
        if (projected.lengthSq() < .5 || target.lengthSq() < .5) continue;
        const angle = Math.atan2(longitudinal.dot(new THREE.Vector3().crossVectors(projected, target)), projected.dot(target));
        const amount = armActivity(events, time, side).openness * strength;
        forearm.quaternion.multiply(rotation.setFromAxisAngle(up, THREE.MathUtils.clamp(angle, -.8, .8) * amount));
      }
    }
  };
}
