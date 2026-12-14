import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createFemaleSupport } from './preview/female-support.js';

const model = new THREE.Group();
const carrier = new THREE.Group();
carrier.add(model);
for (const [side, horizontal] of [['L', -.1], ['R', .1]]) {
  const bone = new THREE.Bone();
  bone.name = `foot.${side}`;
  bone.position.set(horizontal, .08, 0);
  model.add(bone);
}
const support = createFemaleSupport(model, carrier);
for (let frame = 0; frame < 60; frame++) {
  model.position.x = frame * .001;
  support.update(1/30);
}
assert.ok(support.state.contacts > 0);
assert.ok(carrier.position.x < -.04 && carrier.position.x > -.08);
assert.ok(Math.abs(support.sample()[0].x - (model.position.x - .1)) < 1e-8, 'Sampling included previous correction');
const before = { ...support.state };
support.update(0);
assert.deepEqual(support.state, before, 'Zero elapsed time must hold support');
carrier.position.y = .03;
assert.ok(Math.abs(support.sample()[0].height) < 1e-8, 'Ground clearance lift changed contact estimate');
assert.ok(model.children.every(bone => bone.quaternion.angleTo(new THREE.Quaternion()) === 0));
support.reset({ preserveOffset: true });
assert.equal(support.state.contacts, 0);
assert.equal(carrier.position.x, before.x);
support.reset();
assert.equal(carrier.position.x, 0);
assert.equal(carrier.position.z, 0);
assert.equal(carrier.position.y, .03, 'Horizontal correction altered grounding');
for (const bone of model.children) bone.name = THREE.PropertyBinding.sanitizeNodeName(bone.name);
assert.equal(createFemaleSupport(model, carrier).sample().length, 2, 'GLTF sanitized joint names must work');
assert.throws(() => createFemaleSupport(new THREE.Group(), carrier));
console.log('Female support adapter passed: drift correction, no feedback, frozen pose, independent grounding, unchanged joints and reset.');
