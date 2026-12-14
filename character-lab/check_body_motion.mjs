import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createBodyMotion, speechWindows, sampleBodySpeech } from './preview/body-motion.js';

const windows = speechWindows([
  { time: 0, viseme: 0 }, { time: 1, viseme: 0 }, { time: 1, viseme: 2 },
  { time: 2, viseme: 0 }, { time: 2.1, viseme: 3 }, { time: 3, viseme: 0 },
]);
assert.deepEqual(windows, [{ start: 1, end: 3 }]);
assert.throws(() => speechWindows([{ time: NaN, viseme: 1 }]));
assert.throws(() => speechWindows([{ time: 2, viseme: 1 }, { time: 1, viseme: 1 }]));
assert.throws(() => speechWindows([{ time: 0, viseme: 22 }]));
for (const time of [-1, NaN, Infinity, 0, 4]) assert.deepEqual(sampleBodySpeech(windows, time), { Idle: 1, Explain: 0 });
assert.equal(sampleBodySpeech(windows, 2).Explain, .85);
for (let time = 0; time < 4; time += .01) {
  const pose = sampleBodySpeech(windows, time);
  assert.ok(Math.abs(pose.Idle + pose.Explain - 1) < 1e-12);
  assert.ok(Math.abs(pose.Explain - sampleBodySpeech(windows, time + .001).Explain) < .004);
}
const model = new THREE.Group();
const bone = new THREE.Bone(); bone.name = 'Spine'; model.add(bone);
const clips = ['Idle', 'Explain', 'Wave'].map((name, index) => {
  const start = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), index * .2);
  const middle = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), index * .4);
  return new THREE.AnimationClip(name, 4, [new THREE.QuaternionKeyframeTrack('Spine.quaternion', [0, 2, 4], [...start, ...middle, ...start])]);
});
const motion = createBodyMotion(model, clips);
motion.select('Explain'); motion.update(.1);
const before = bone.quaternion.clone();
motion.select('Wave'); motion.update(0);
assert.ok(before.angleTo(bone.quaternion) < 1e-6, 'Interrupted transitions must preserve the current pose');
motion.update(.35);
assert.deepEqual(motion.weights, { Idle: 0, Explain: 0, Wave: 1 });
for (let index = 0; index < 100; index++) {
  motion.select(index % 2 ? 'Explain' : 'Wave'); motion.update(.01);
  assert.ok(Math.abs(Object.values(motion.weights).reduce((sum, value) => sum + value) - 1) < 1e-12);
}
motion.sampleSpeech(windows, 1.4);
const sampled = bone.quaternion.clone();
motion.sampleSpeech(windows, 2.8); motion.sampleSpeech(windows, 1.4);
assert.ok(sampled.angleTo(bone.quaternion) < 1e-6, 'Seeking back must reproduce the same pose');
motion.sampleSpeech(windows, 1.4);
assert.ok(sampled.angleTo(bone.quaternion) < 1e-6, 'Paused audio must freeze the pose');
motion.select('Idle'); motion.update(.35);
assert.equal(motion.weights.Idle, 1);
assert.throws(() => motion.select('missing'));
console.log('Body motion: cue validation, bounded envelopes, interrupted fades, repeated switches, pause and seek pass.');
