import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createArticulationGaze } from './preview/articulation-gaze.js';

const model = new THREE.Group();
const parent = new THREE.Group();
parent.rotation.x = -.5;
model.add(parent);
for (const [name, horizontal] of [['Eye_L', .03], ['Eye_R', -.03]]) {
  const eye = new THREE.Object3D();
  eye.name = name; eye.position.set(horizontal, .46, .12);
  eye.rotation.x = .2; parent.add(eye);
}
const gaze = createArticulationGaze(model);
const positions = gaze.eyes.map(({object}) => object.getWorldPosition(new THREE.Vector3()).clone());
const point = new THREE.Vector3(.4, .6, 1.2);
for (let frame = 0; frame < 180; frame++) gaze.update(point, 1 / 60);
for (const [index, {object, rest}] of gaze.eyes.entries()) {
  assert.ok(object.quaternion.angleTo(rest) > .01);
  assert.ok(object.quaternion.angleTo(rest) <= gaze.maximumAngle + 1e-6);
  assert.ok(object.getWorldPosition(new THREE.Vector3()).distanceTo(positions[index]) < 1e-9);
}
const before = gaze.eyes.map(({object}) => object.quaternion.clone());
gaze.update(new THREE.Vector3(NaN, 0, 0), .02);
gaze.update(point, NaN);
assert.ok(gaze.eyes.every(({object}, index) => object.quaternion.angleTo(before[index]) < 1e-7));
gaze.update(point, .02, false);
assert.ok(gaze.eyes.every(({object, rest}) => object.quaternion.equals(rest)));
assert.throws(() => createArticulationGaze(new THREE.Group()), /two/);
console.log('Gaze checks passed: bounded rotations, fixed pivots, invalid inputs and exact reset.');
