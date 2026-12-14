import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { planSpeechGestures, sampleGestures, createGestureOverlay } from './preview/body-gestures.js';
import { createBodyMotion } from './preview/body-motion.js';

const windows = [{ start: 1, end: 9 }, { start: 12, end: 14 }];
const events = planSpeechGestures(windows);
const single = [{ kind: 'beat', side: 'r', peak: 2, amplitude: 1 }];
const step = .0001;
for (const boundary of [1.6, 2, 2.55]) {
  const value = time => sampleGestures(single, time).Forearm_r?.[0] ?? 0;
  const acceleration = (value(boundary + step) - 2 * value(boundary) + value(boundary - step)) / step ** 2;
  assert.ok(Math.abs(acceleration) < .02, 'Gesture boundaries must ease acceleration as well as velocity');
}
assert.deepEqual(planSpeechGestures(windows), events);
assert.deepEqual(new Set(events.map(event => event.kind)), new Set(['beat', 'present', 'offer', 'nod']));
assert.deepEqual(new Set(events.filter(event => event.side).map(event => event.side)), new Set(['l', 'r']));
assert.throws(() => planSpeechGestures([{ start: 2, end: 1 }]));
assert.throws(() => planSpeechGestures([{ start: 2, end: 4 }, { start: 3, end: 5 }]));
assert.throws(() => planSpeechGestures(null));
assert.throws(() => planSpeechGestures([null]));
const fragments = [{ start: 0, end: .8 }, { start: .9, end: 1.7 }, { start: 1.8, end: 2.6 }, { start: 2.7, end: 3.5 }];
const accents = [{ time: .5, strength: .2 }, { time: 1.2, strength: .9 }, { time: 2.2, strength: .3 }, { time: 3, strength: .8 }];
const original = JSON.stringify({ fragments, accents });
const planned = planSpeechGestures(fragments, accents);
assert.deepEqual(planned.filter(event => event.side).map(event => event.peak), [1.2, 3]);
assert.deepEqual(planSpeechGestures(fragments, [...accents].reverse()), planned);
assert.equal(JSON.stringify({ fragments, accents }), original);
for (const plan of [planned, planSpeechGestures(fragments)]) {
  for (const subset of [plan.filter(event => event.side), plan.filter(event => event.kind === 'nod')]) {
    for (let index = 1; index < subset.length; index++) assert.ok(subset[index].peak - subset[index - 1].peak >= 1.5);
  }
  assert.deepEqual(plan.map(event => event.peak), plan.map(event => event.peak).sort((first, second) => first - second));
}
for (const time of [NaN, Infinity, -1, 0, 11, 16]) assert.deepEqual(sampleGestures(events, time), {});
for (let time = 0; time < 16; time += .01) {
  const pose = sampleGestures(events, time);
  const next = sampleGestures(events, time + .001);
  for (const name of new Set([...Object.keys(pose), ...Object.keys(next)])) {
    for (let axis = 0; axis < 3; axis++) {
      const value = pose[name]?.[axis] ?? 0;
      assert.ok(Number.isFinite(value) && Math.abs(value) <= .25);
      assert.ok(Math.abs(value - (next[name]?.[axis] ?? 0)) < .002);
    }
  }
}
const model = new THREE.Group();
const forearm = new THREE.Bone(); forearm.name = 'Forearm_r'; model.add(forearm);
forearm.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), .3);
const rest = forearm.quaternion.clone();
const overlay = createGestureOverlay(model);
const pose = sampleGestures(events, events[0].peak);
overlay.apply(pose);
const applied = forearm.quaternion.clone();
assert.ok(applied.angleTo(rest) > .1);
for (let index = 0; index < 100; index++) overlay.apply(pose);
assert.ok(applied.angleTo(forearm.quaternion) < 1e-6);
overlay.restore();
assert.ok(rest.angleTo(forearm.quaternion) < 1e-6);
const clips = ['Idle', 'Explain'].map(name => new THREE.AnimationClip(name, 4, [
  new THREE.QuaternionKeyframeTrack('Forearm_r.quaternion', [0, 4], [...rest, ...rest])
]));
const motion = createBodyMotion(model, clips);
motion.sampleSpeech(windows, events[0].peak);
assert.ok(applied.angleTo(forearm.quaternion) < 1e-6);
motion.sampleSpeech(windows, 7);
motion.sampleSpeech(windows, events[0].peak);
assert.ok(applied.angleTo(forearm.quaternion) < 1e-6);
motion.setGestureStrength(0);
motion.sampleSpeech(windows, events[0].peak);
assert.ok(rest.angleTo(forearm.quaternion) < 1e-6);
assert.throws(() => motion.setGestureStrength(NaN));
motion.setGestureStrength(1);
motion.sampleSpeech(windows, events[0].peak);
motion.select('Idle', true);
assert.ok(rest.angleTo(forearm.quaternion) < 1e-6);
console.log('Gestures: variation, timing, bounded continuity, rest-relative overlays, seek, strength and restoration pass.');
