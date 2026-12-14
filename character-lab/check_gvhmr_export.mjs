import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { parseBVH, retargetUpperBody, encodeMotionGLB, createMotionSkeleton } from './preview/bvh-retarget.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';
import { validateSkeleton } from './preview/motion-review-data.js';

const [bvhPath, expectedPath] = process.argv.slice(2);
const source = parseBVH(fs.readFileSync(bvhPath, 'utf8'));
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
const names = ['Pelvis', 'LeftHip', 'RightHip', 'Spine1', 'LeftKnee', 'RightKnee',
  'Spine2', 'LeftAnkle', 'RightAnkle', 'Spine3', 'LeftFoot', 'RightFoot', 'Neck',
  'LeftCollar', 'RightCollar', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftElbow',
  'RightElbow', 'LeftWrist', 'RightWrist'];
assert.equal(source.frameCount, 8);
for (let frame = 0; frame < source.frameCount; frame++) {
  for (const joint of source.joints) {
    const rotation = new THREE.Quaternion();
    joint.channels.forEach((channel, offset) => {
      const value = source.values[frame * source.channelCount + joint.channelOffset + offset];
      if (channel.endsWith('rotation')) {
        const axis = channel[0] === 'X' ? [1, 0, 0] : channel[0] === 'Y' ? [0, 1, 0] : [0, 0, 1];
        rotation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), value * Math.PI / 180));
      } else assert.ok(Math.abs(value - expected.translation[frame][offset]) < 1e-8);
    });
    const reference = new THREE.Quaternion(...expected.quaternions[frame][names.indexOf(joint.name)]);
    assert.ok(rotation.normalize().angleTo(reference.normalize()) < 1e-6, `${joint.name} frame ${frame}`);
  }
}
const target = fs.readFileSync(new URL('./output/combined-lab/combined-lab.glb', import.meta.url));
const gltf = JSON.parse(target.subarray(20, 20 + target.readUInt32LE(12)));
const mapping = JSON.parse(fs.readFileSync(new URL('./source/motion/gvhmr-upper-body.json', import.meta.url)));
const motion = retargetUpperBody(source, gltf, mapping);
assert.equal(motion.firstMotionFrame, 0);
assert.equal(motion.tracks.length, 12);
const encoded = encodeMotionGLB(gltf, motion, 'Synthetic GVHMR format validation');
importMotionGLB(encoded, captureMotionRig(createMotionSkeleton(gltf).root), 'Validation');
const data = { fps: 30, names, parents: [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19],
  joints: Array.from({ length: 2 }, () => names.map((name, index) => [index / 20, 1, 0])) };
assert.ok(validateSkeleton(data).span > 0);
assert.throws(() => validateSkeleton({ ...data, fps: 0 }));
assert.throws(() => validateSkeleton({ ...data, parents: Array(22).fill(30) }));
assert.throws(() => validateSkeleton({ ...data, joints: [[[NaN, 0, 0]]] }));
console.log('PASS: BVH quaternion/order roundtrip, full avatar import and skeleton validation (synthetic data only)');
