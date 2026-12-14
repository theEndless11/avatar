import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { distributeLimbTwist } from './preview/limb-twist.js';

for (const share of [0, .25, .5, 1]) {
  for (const angle of [-2.8, -.7, 0, .7, 2.8]) {
    const parent = new THREE.Bone(), first = new THREE.Bone(), second = new THREE.Bone(), wrist = new THREE.Bone();
    parent.add(first); first.add(second); second.add(wrist);
    parent.rotation.set(.2, -.3, .4);
    second.position.y = .13;
    wrist.position.y = .12;
    const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(.3, .1, -.2));
    first.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), .7))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle));
    second.rotation.set(.03, .04, -.02);
    wrist.rotation.set(.2, .1, -.1);
    parent.updateMatrixWorld(true);
    const position = wrist.getWorldPosition(new THREE.Vector3());
    const rotation = wrist.getWorldQuaternion(new THREE.Quaternion());
    const transferred = distributeLimbTwist(first, second, rest, share);
    assert.ok(Math.abs(transferred - Math.abs(angle) * (1 - share)) < 1e-6);
    assert.ok(wrist.getWorldPosition(new THREE.Vector3()).distanceTo(position) < 1e-7);
    assert.ok(wrist.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation) < 1e-6);
    assert.ok(Math.abs(first.quaternion.length() - 1) < 1e-7);
    assert.ok(Math.abs(second.quaternion.length() - 1) < 1e-7);
  }
}
const first = new THREE.Bone(), second = new THREE.Bone();
first.add(second);
assert.throws(() => distributeLimbTwist(first, second, new THREE.Quaternion(), NaN));
second.position.x = .01;
assert.throws(() => distributeLimbTwist(first, second, new THREE.Quaternion()), /local Y/);
second.position.set(0, .1, 0);
first.rotation.x = Math.PI;
assert.equal(distributeLimbTwist(first, second, new THREE.Quaternion()), 0);
console.log('Twist checks passed: signed twists, swing, rotated rest frames, share bounds, singularity and preserved distal transform.');
