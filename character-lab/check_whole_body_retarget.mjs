import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { parseBVH, retargetUpperBody, encodeMotionGLB, createMotionSkeleton } from './preview/bvh-retarget.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';

const bytes = fs.readFileSync(new URL('./output/combined-lab/combined-lab.glb', import.meta.url));
const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
const original = parseBVH(fs.readFileSync(new URL('../more/motion3.bvh', import.meta.url), 'utf8'));
const upper = JSON.parse(fs.readFileSync(new URL('./source/motion/gvhmr-upper-body.json', import.meta.url)));
const whole = JSON.parse(fs.readFileSync(new URL('./source/motion/gvhmr-whole-body.json', import.meta.url)));
const neutral = { ...original, frameCount: 2, values: new Float64Array(original.channelCount * 2) };
const before = retargetUpperBody(neutral, gltf, upper);
const after = retargetUpperBody(neutral, gltf, whole);
for (const name of ['Hand_l', 'Hand_r', 'Foot_l', 'Foot_r']) {
  const node = gltf.nodes.find(node => node.name === name);
  const rest = new THREE.Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]);
  const track = after.tracks.find(track => track.target === name);
  assert.ok(new THREE.Quaternion().fromArray(track.values).angleTo(rest) < 1e-6, `${name}: neutral source must not bend the endpoint`);
  const prior = before.tracks.find(track => track.target === name);
  if (prior) assert.ok(new THREE.Quaternion().fromArray(prior.values).angleTo(rest) > .5, 'Fixture must reproduce the old wrist mismatch');
}
assert.throws(() => retargetUpperBody(neutral, gltf, { ...whole, inheritRestAlignment: { Hand_l: 'UpperArm_l' } }));
const moving = { ...neutral, values: neutral.values.slice() };
const rootYaw = moving.joints[0].channelOffset + moving.joints[0].channels.indexOf('Yrotation');
moving.values[moving.channelCount + rootYaw] = 20;
const hipMotion = retargetUpperBody(moving, gltf, whole).tracks.find(track => track.target === 'Hips');
assert.ok(Math.abs(new THREE.Quaternion().fromArray(hipMotion.values).angleTo(new THREE.Quaternion().fromArray(hipMotion.values, 4)) - Math.PI / 9) < 1e-6);
const result = retargetUpperBody(original, gltf, whole);
assert.equal(result.tracks.length, 19);
for (const name of ['Thigh_l', 'Thigh_r', 'Shin_l', 'Shin_r']) {
  const values = result.tracks.find(track => track.target === name).values;
  const first = new THREE.Quaternion().fromArray(values);
  assert.ok(values.some((value, index) => index % 4 === 0 && first.angleTo(new THREE.Quaternion().fromArray(values, index)) > .01), `${name} must move`);
}
importMotionGLB(encodeMotionGLB(gltf, result, 'Whole-body regression'), captureMotionRig(createMotionSkeleton(gltf).root), 'Test');
console.log('PASS: old wrist mismatch reproduced; inherited hand/foot rest frames, pelvis yaw, moving legs, and GLB import verified. No contact or anatomical approval.');
