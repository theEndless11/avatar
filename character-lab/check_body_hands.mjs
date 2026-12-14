import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createBodyHands, fingerFlexion } from './preview/body-hands.js';

const model = new THREE.Group();
const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .7);
for (const side of ['l', 'r']) for (let finger = 1; finger <= 5; finger++) {
  for (let segment = 1; segment <= 3; segment++) {
    const bone = new THREE.Bone();
    bone.name = `Finger${finger}_${segment}_${side}`;
    bone.quaternion.copy(rest);
    model.add(bone);
  }
}
const hands = createBodyHands(model);
hands.set('l', 'point'); hands.update(0, true);
const index = model.getObjectByName('Finger2_1_l');
const middle = model.getObjectByName('Finger3_1_l');
const right = model.getObjectByName('Finger3_1_r');
assert.ok(index.quaternion.angleTo(rest) < .03);
assert.ok(Math.abs(middle.quaternion.angleTo(rest) - fingerFlexion(3, 1, .65)) < 1e-6);
assert.ok(right.quaternion.angleTo(rest) < 1e-6);
const pose = middle.quaternion.clone();
for (let frame = 0; frame < 120; frame++) { hands.restore(); hands.update(0); }
assert.ok(pose.angleTo(middle.quaternion) < 1e-6, 'Paused overlays must not accumulate rotation');
hands.set('l', 'animation'); hands.restore(); hands.update(0, true);
assert.ok(middle.quaternion.angleTo(rest) < 1e-6);
assert.throws(() => hands.set('unknown', 'point'));
assert.throws(() => hands.set('l', 'unknown'));
for (let finger = 1; finger <= 5; finger++) for (let segment = 1; segment <= 3; segment++) {
  assert.equal(fingerFlexion(finger, segment, -1), 0);
  assert.ok(fingerFlexion(finger, segment, 100) <= .9);
}
assert.ok(fingerFlexion(3, 2, .65) > fingerFlexion(3, 1, .65));
assert.ok(fingerFlexion(3, 3, .65) < fingerFlexion(3, 2, .65));
assert.throws(() => fingerFlexion(0, 1, .5));
assert.throws(() => fingerFlexion(2, 4, .5));
assert.throws(() => fingerFlexion(2, 1, NaN));
hands.restore();
hands.set('l', 'curl');
hands.update(0);
assert.ok(middle.quaternion.angleTo(rest) < 1e-6, 'A running pose change must not snap');
hands.restore(); hands.update(.016);
assert.ok(middle.quaternion.angleTo(rest) > 0 && middle.quaternion.angleTo(rest) < .52);
for (const side of ['l', 'r']) {
  const fixture = model.clone(true);
  const thumb = fixture.getObjectByName(`Finger1_1_${side}`);
  const next = fixture.getObjectByName(`Finger1_2_${side}`);
  const palm = fixture.getObjectByName(`Finger3_1_${side}`);
  const sign = side === 'l' ? 1 : -1;
  thumb.position.set(sign * .03, 0, 0);
  next.position.set(sign * .06, .01, 0);
  palm.position.set(0, .08, 0);
  const thumbRest = thumb.quaternion.clone();
  const forward = next.position.clone().sub(thumb.position).normalize();
  const inward = palm.position.clone().sub(thumb.position).normalize();
  const calibrated = createBodyHands(fixture);
  calibrated.set(side, 'curl'); calibrated.update(0, true);
  const delta = thumb.quaternion.clone().multiply(thumbRest.clone().invert());
  assert.ok(forward.clone().applyQuaternion(delta).dot(inward) > forward.dot(inward),
    `${side} thumb opposition must rotate toward the palm, not away`);
}
console.log('Body hands: independent sides, bounded curl, point pose, paused stability and animation restore pass.');
