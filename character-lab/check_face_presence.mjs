import assert from 'node:assert/strict';
import { samplePresence, expressionPresets, createFacePresence, createExpressionTimeline } from './preview/face-presence.js';
import * as THREE from './preview/vendor/three.module.js';
import { createFaceTiming } from './preview/face-timing.js';

for (const time of [-1, NaN, Infinity]) assert.deepEqual(samplePresence(time), { blink: 0, yaw: 0, pitch: 0 });
assert.equal(samplePresence(2.5).blink, 1);
assert.equal(samplePresence(6.9).blink, 1);
assert.equal(samplePresence(2.5, false).blink, 0);
for (let time = 0; time < 30; time += .01) {
  const pose = samplePresence(time);
  assert.ok(pose.blink >= 0 && pose.blink <= 1 && Math.abs(pose.yaw) <= .045 && Math.abs(pose.pitch) <= .012);
  const next = samplePresence(time + .001);
  assert.ok(Math.abs(pose.blink - next.blink) < .02);
  assert.ok(Math.abs(pose.yaw - next.yaw) < .001);
  assert.deepEqual(pose, samplePresence(time));
}
const rig = { weights: { jaw: 0, seal: 1 }, set(pose) { this.weights = pose; } };
const timing = createFaceTiming(rig, [{ time: 0, viseme: 0 }, { time: .1, viseme: 2 }, { time: .4, viseme: 0 }]);
timing.sample(.2, true);
const baseline = { ...rig.weights };
for (const { smile } of Object.values(expressionPresets)) {
  timing.sample(.2, true, smile);
  assert.equal(rig.weights.jaw, baseline.jaw);
  assert.equal(rig.weights.seal, baseline.seal);
  assert.equal(rig.weights.smile, smile * .65);
}
timing.sample(0, false, .5);
assert.equal(rig.weights.seal, 1);
assert.equal(rig.weights.smile, .5);
const model = new THREE.Group();
const surfaces = [];
for (const name of ['Skin', 'Eyebrows']) {
  const surface = new THREE.Object3D(); surface.name = name;
  surface.morphTargetDictionary = Object.fromEntries(['Blink_1','Blink_2','Blink_3','Blink_4','BrowRaise','BrowInnerUp','BrowLower'].map((shape, index) => [shape, index]));
  surface.morphTargetInfluences = Array(7).fill(0);
  model.add(surface); surfaces.push(surface);
}
for (const name of ['Eye_L', 'Eye_R']) {
  const eye = new THREE.Object3D(); eye.name = name; model.add(eye);
}
const presence = createFacePresence(model);
const expressions = createExpressionTimeline();
expressions.select('bright', 1);
assert.equal(expressions.sample(1).smile, 0);
assert.equal(expressions.sample(2).smile, .5);
const halfway = expressions.sample(1.325);
assert.ok(Math.abs(halfway.smile - .25) < 1e-10);
assert.equal(halfway.BrowRaise, .15, 'Brows should arrive before the smile rather than moving as one mask');
assert.ok(expressions.sample(1.16).BrowRaise / .15 > expressions.sample(1.16).smile / .5);
expressions.select('focused', 1.325);
assert.deepEqual(expressions.sample(1.325), halfway);
assert.equal(expressions.sample(2).BrowLower, .65);
const settled = expressions.sample(2);
expressions.sample(1.1);
assert.deepEqual(expressions.sample(2), settled);
assert.equal(expressions.sample(.5).smile, 0);
expressions.select('warm', 1.2, true);
assert.equal(expressions.sample(3).smile, .25);
assert.equal(expressions.sample(3).BrowLower, 0);
assert.throws(() => expressions.select('missing', 0));
assert.throws(() => expressions.select('warm', NaN));
expressions.reset('curious');
assert.equal(expressions.sample(0).BrowRaise, .65);
presence.sample(6.9, true, 'curious');
for (const surface of surfaces) assert.equal(surface.morphTargetInfluences[4], .65);
presence.sample(6.9, false, 'focused');
for (const surface of surfaces) {
  assert.equal(surface.morphTargetInfluences[4], 0);
  assert.equal(surface.morphTargetInfluences[6], .65);
  assert.deepEqual(surface.morphTargetInfluences.slice(0,4), [0,0,0,0]);
}
presence.sample(0, false, 'neutral');
for (const surface of surfaces) assert.deepEqual(surface.morphTargetInfluences, Array(7).fill(0));
console.log('Facial presence: bounded continuous blinks/gaze, deterministic sampling, smile limits and speech preservation pass.');
