import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { createSecondaryMotion } from './preview/secondary-motion.js';

const speech = { speaking: true, energy: 1, accent: 1 };
const frame = 1 / 60;

test('female GLB shoulders rise slightly without disturbing face or foot transforms', () => {
  const bytes = readFileSync(new URL('./output/female-lab/female-lab.glb', import.meta.url));
  const { nodes } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const bones = nodes.map(node => {
    const bone = new THREE.Bone();
    bone.name = THREE.PropertyBinding.sanitizeNodeName(node.name);
    if (node.rotation) bone.quaternion.fromArray(node.rotation).normalize();
    if (node.translation) bone.position.fromArray(node.translation);
    if (node.scale) bone.scale.fromArray(node.scale);
    return bone;
  });
  nodes.forEach((node, i) => node.children?.forEach(child => bones[i].add(bones[child])));
  const model = bones.find(b => b.name === 'root');
  const pose = () => {
    model.updateMatrixWorld(true);
    return ['jaw', 'head', 'tongue01', 'footL', 'footR'].map(name => model.getObjectByName(name).matrixWorld.clone());
  };
  const heights = () => ['shoulder01L', 'shoulder01R'].map(name =>
    model.getObjectByName(name).getWorldPosition(new THREE.Vector3()).y);
  const initial = pose(), rest = heights(), rotations = bones.map(b => b.quaternion.clone());
  const motion = createSecondaryMotion(model);
  for (let i = 0; i < 120; i++) motion.update(frame, speech);
  assert.deepEqual(pose(), initial);
  heights().forEach((y, i) => assert.ok(y > rest[i] && y < rest[i] + .002));
  motion.beforeFrame();
  motion.beforeFrame();
  bones.forEach((b, i) => assert.ok(b.quaternion.equals(rotations[i])));
});

function fixture() {
  const model = new THREE.Group(), shoulder = new THREE.Bone(), arm = new THREE.Bone(), wrist = new THREE.Bone();
  shoulder.name = 'clavicle.L';
  wrist.name = 'wrist.L';
  model.add(shoulder);
  shoulder.add(arm);
  arm.add(wrist);
  return { shoulder, arm, wrist, motion: createSecondaryMotion(model) };
}

test('silent transition lags the arm, follows through and settles exactly', () => {
  const { motion, arm, wrist, shoulder } = fixture();
  motion.update(frame);
  arm.rotation.x = .25;
  motion.update(frame);
  const first = wrist.rotation.x;
  assert.ok(first < 0);
  motion.update(frame);
  assert.ok(wrist.rotation.x < first);
  for (let i = 0; i < 120; i++) motion.update(frame, { ...speech, speaking: false });
  assert.ok(wrist.quaternion.equals(new THREE.Quaternion()));
  assert.ok(shoulder.quaternion.equals(new THREE.Quaternion()));
});

test('frame rate, pause, seek, reset and discontinuity handling', () => {
  const samples = [30, 60, 120].map(fps => {
    const { motion, shoulder } = fixture();
    for (let i = 0; i < fps / 10; i++) motion.update(1 / fps, speech);
    const angle = shoulder.rotation.z;
    assert.ok(angle > 0 && angle < .011);
    motion.beforeFrame();
    motion.update(0);
    assert.equal(shoulder.rotation.z, angle);
    shoulder.rotation.z = .5;
    const seek = shoulder.quaternion.clone();
    motion.reset();
    motion.update(frame);
    assert.ok(shoulder.quaternion.equals(seek));
    motion.update(frame, speech);
    motion.update(2);
    assert.ok(shoulder.quaternion.equals(seek));
    assert.throws(() => motion.update(NaN));
    return angle;
  });
  assert.equal(new Set(samples).size, 1);
});

test('abrupt rotations and out-of-range controls stay bounded', () => {
  const { motion, shoulder, arm, wrist } = fixture();
  for (let i = 0; i < 600; i++) {
    motion.beforeFrame();
    shoulder.rotation.z = Math.sin(i * .17);
    arm.rotation.x = Math.cos(i * .2);
    const base = shoulder.quaternion.clone();
    motion.update(frame, { speaking: true, energy: 20, accent: i % 2 ? NaN : -1 });
    assert.ok(shoulder.quaternion.angleTo(base) <= .016001);
    assert.ok(Math.abs(wrist.rotation.x) <= .032001);
  }
});
