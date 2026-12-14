import assert from 'node:assert/strict';
import { Group, Bone } from './preview/vendor/three.module.js';
import { createCharacterPerformanceLayer } from './preview/character-performance-layer.js';
import { withReplyMotion } from './preview/reply-motion.js';

const model = new Group();
function joint(parent, name) {
  const bone = new Bone();
  bone.name = name;
  parent.add(bone);
  return bone;
}
const chest = joint(model, 'spine01');
const head = joint(chest, 'head');
const eye = joint(head, 'eyeL');
joint(head, 'eyeR');
model.rotation.y = .4;
chest.rotation.z = .28;
const base = chest.quaternion.clone();
const gaze = eye.getWorldQuaternion(base.clone());
const layer = withReplyMotion(createCharacterPerformanceLayer(model, {}), model);
const neutral = { head: [0, 0, 0], gaze: [0, 0], blink: 0, expression: { Smile: 0, BrowRaise: 0, BrowFrown: 0 } };
for (let frame = 0; frame < 100; frame++) {
  layer.setBones(neutral, .26);
  assert.ok(Math.abs(chest.quaternion.angleTo(base) - .021) < 1e-6);
  assert.ok(eye.getWorldQuaternion(base.clone()).angleTo(gaze) < 1e-6);
}
layer.clear();
assert.ok(chest.quaternion.equals(base));
layer.setBones(neutral, .26);
chest.rotation.x = .1;
const edit = chest.quaternion.clone();
layer.beforeFrame();
assert.ok(chest.quaternion.equals(edit));
console.log('Reply onset, gaze stability, repeated application, cleanup and manual edit passed.');
