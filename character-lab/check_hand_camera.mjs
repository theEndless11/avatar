import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { frameHand } from './preview/hand-camera.js';

for (const side of ['l', 'r']) for (const aspect of [.4, 1, 2]) for (const angle of [0, .7, 2]) {
  const model = new THREE.Group();
  model.rotation.set(angle, angle / 2, -angle);
  model.position.set(.3, 1.2, -.7);
  const wrist = new THREE.Bone();
  wrist.name = `Hand_${side}`;
  model.add(wrist);
  for (let digit = 1; digit <= 5; digit++) for (let segment = 1; segment <= 3; segment++) {
    const bone = new THREE.Bone();
    bone.name = `Finger${digit}_${segment}_${side}`;
    bone.position.set((digit - 3) * .02 * (side === 'l' ? 1 : -1), .04 + segment * .025, .01 * segment);
    model.add(bone);
  }
  const camera = new THREE.PerspectiveCamera(35, aspect, .01, 50);
  const frame = frameHand(model, side, camera);
  camera.position.copy(frame.position);
  camera.lookAt(frame.target);
  camera.updateMatrixWorld(true);
  for (const bone of model.children) {
    const projected = bone.getWorldPosition(new THREE.Vector3()).project(camera);
    assert.ok(Math.abs(projected.x) < .95 && Math.abs(projected.y) < .95);
    assert.ok(projected.z > -1 && projected.z < 1);
  }
  assert.deepEqual(frameHand(model, side, camera).target.toArray(), frame.target.toArray());
}
assert.throws(() => frameHand(new THREE.Group(), 'l', new THREE.PerspectiveCamera()));
console.log('Hand camera: both sides, rotated poses, portrait/landscape framing and missing-landmark handling pass.');
