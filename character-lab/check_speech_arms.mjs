import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { armActivity, createSpeechArms } from './preview/speech-arms.js';
import { createBodyHands } from './preview/body-hands.js';

const events = [{ kind: 'offer', side: 'r', peak: 2, amplitude: 1 }];
assert.deepEqual(armActivity(events, 2, 'l'), { lift: 0, openness: 0 });
assert.deepEqual(armActivity(events, 4, 'r'), { lift: 0, openness: 0 });
assert.deepEqual(armActivity(events, NaN, 'r'), { lift: 0, openness: 0 });
assert.ok(armActivity(events, 2, 'r').lift > .8);
const overlapping = [...events, { kind: 'present', side: 'r', peak: 3.5, amplitude: .7 }];
const step = .0001;
let lower = 2.8;
let upper = 3.3;
for (let iteration = 0; iteration < 50; iteration++) {
  const middle = (lower + upper) / 2;
  const first = armActivity([overlapping[0]], middle, 'r').openness;
  const second = armActivity([overlapping[1]], middle, 'r').openness;
  if (first > second) lower = middle;
  else upper = middle;
}
const crossover = (lower + upper) / 2;
const opening = time => armActivity(overlapping, time, 'r').openness;
assert.ok(Math.abs((opening(crossover + step) - 2 * opening(crossover) + opening(crossover - step)) / step ** 2) < 30,
  'Hand opening must retain continuous velocity at the exact envelope crossover');
for (let time = 1; time < 5; time += .001) {
  const before = armActivity(overlapping, time - step, 'r');
  const current = armActivity(overlapping, time, 'r');
  const after = armActivity(overlapping, time + step, 'r');
  const reversed = armActivity([...overlapping].reverse(), time, 'r');
  for (const channel of ['lift', 'openness']) {
    assert.ok(current[channel] >= 0 && current[channel] <= 1);
    assert.ok(Math.abs(current[channel] - reversed[channel]) < 1e-12);
    const acceleration = (after[channel] - 2 * current[channel] + before[channel]) / step ** 2;
    assert.ok(Math.abs(acceleration) < 30, 'Overlapping hand gestures must not switch velocity abruptly');
  }
}
for (const boundary of [1.3, 2, 3.3]) {
  for (const channel of ['lift', 'openness']) {
    const before = armActivity(events, boundary - step, 'r')[channel];
    const current = armActivity(events, boundary, 'r')[channel];
    const after = armActivity(events, boundary + step, 'r')[channel];
    assert.ok(Math.abs((after - 2 * current + before) / step ** 2) < .02);
  }
}
for (let time = 0; time < 5; time += .01) {
  const pose = armActivity(events, time, 'r');
  const next = armActivity(events, time + .001, 'r');
  assert.ok(pose.lift >= 0 && pose.lift <= 1 && pose.openness >= 0 && pose.openness <= 1);
  assert.ok(Math.abs(pose.lift - next.lift) < .003);
}
const model = new THREE.Group();
const names = ['UpperArm_r', 'UpperArm_l', 'Finger3_1_r'];
for (const name of names) {
  const bone = new THREE.Bone(); bone.name = name; model.add(bone);
}
const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .6);
const clips = ['Idle', 'Explain'].map(name => new THREE.AnimationClip(name, 4, names.map(bone => {
  const value = name === 'Idle' ? new THREE.Quaternion() : target;
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 4], [...value, ...value]);
})));
const arms = createSpeechArms(model, clips);
arms.apply(events, 2, 1);
const right = model.getObjectByName('UpperArm_r');
const left = model.getObjectByName('UpperArm_l');
const finger = model.getObjectByName('Finger3_1_r');
assert.ok(right.quaternion.angleTo(new THREE.Quaternion()) > .4);
assert.ok(left.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
assert.ok(finger.quaternion.angleTo(new THREE.Quaternion()) > .01);
const pose = right.quaternion.clone();
for (let frame = 0; frame < 100; frame++) arms.apply(events, 2, 1);
assert.ok(right.quaternion.angleTo(pose) < 1e-6);
arms.apply(events, 4, 1);
assert.ok(right.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
arms.apply(events, 2, 1);
assert.ok(right.quaternion.angleTo(pose) < 1e-6);
arms.restore();
for (const bone of [right, left, finger]) assert.ok(bone.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
const handModel = new THREE.Group();
for (const side of ['l', 'r']) for (let digit = 1; digit <= 5; digit++) for (let segment = 1; segment <= 3; segment++) {
  const bone = new THREE.Bone();
  bone.name = `Finger${digit}_${segment}_${side}`;
  bone.position.set((side === 'l' ? 1 : -1) * (digit === 1 ? .03 * segment : 0), digit === 1 ? .01 * segment : .08, 0);
  bone.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), .7);
  handModel.add(bone);
}
const manualModel = handModel.clone(true);
const handClips = ['Idle', 'Explain'].map(name => new THREE.AnimationClip(name, 4, handModel.children.map(bone =>
  new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, [0, 4], [...bone.quaternion, ...bone.quaternion]))));
const speechHands = createSpeechArms(handModel, handClips);
const manualHands = createBodyHands(manualModel);
for (const side of ['l', 'r']) manualHands.set(side, 'relaxed');
manualHands.update(0, true);
speechHands.apply([], 0, 1);
for (const bone of handModel.children) {
  assert.ok(bone.quaternion.angleTo(manualModel.getObjectByName(bone.name).quaternion) < 1e-6,
    `${bone.name}: speech rest must match the calibrated manual relaxed pose`);
}
const relaxedThumb = handModel.getObjectByName('Finger1_1_r').quaternion.clone();
speechHands.apply(events, 2, 1);
const offeredThumb = handModel.getObjectByName('Finger1_1_r').quaternion.clone();
assert.ok(offeredThumb.angleTo(relaxedThumb) > .01);
speechHands.apply(events, 4, 1);
assert.ok(handModel.getObjectByName('Finger1_1_r').quaternion.angleTo(relaxedThumb) < 1e-6);
speechHands.apply(events, 2, 1);
assert.ok(handModel.getObjectByName('Finger1_1_r').quaternion.angleTo(offeredThumb) < 1e-6);
console.log('Speech arms: independent sides, bounded smooth envelopes, calibrated relaxed fingers/thumbs, no accumulation, seek and restore pass.');
