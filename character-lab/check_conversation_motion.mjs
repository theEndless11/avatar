import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from './preview/vendor/three.module.js';
import { parseBVH, retargetUpperBody, encodeMotionGLB, createMotionSkeleton } from './preview/bvh-retarget.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';

const read = name => fs.readFileSync(new URL(name, import.meta.url));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sourceBytes = read('./source/motion/18_08.bvh');
const mappingBytes = read('./source/motion/cmu-conversation.json');
const targetBytes = read('./output/combined-lab/combined-lab.glb');
const output = read('./output/motion/conversation-calibrated.glb');
const report = JSON.parse(read('./output/motion/conversation-calibrated.glb.json'));
const provenance = JSON.parse(read('./source/motion/provenance.json'));
assert.equal(hash(sourceBytes), provenance['18_08.bvh'].sha256);
assert.equal(hash(sourceBytes), report.sourceSha256);
assert.equal(hash(mappingBytes), report.mappingSha256);
assert.equal(hash(targetBytes), report.targetSha256);
assert.equal(hash(output), report.outputSha256);
const gltf = JSON.parse(targetBytes.subarray(20, 20 + targetBytes.readUInt32LE(12)));
const config = JSON.parse(mappingBytes);
const motion = retargetUpperBody(parseBVH(sourceBytes.toString('utf8')), gltf, config);
const generated = encodeMotionGLB(gltf, motion, 'Experimental upper-body: 18_08');
assert.deepEqual(Buffer.from(generated), output);
assert.equal(motion.sourceRestFrame, 0);
assert.equal(motion.firstMotionFrame, 1);
assert.equal(motion.times[0], 0);
assert.equal(motion.times.length, 523);
assert.ok(motion.times.at(-1) > 17 && motion.times.at(-1) < 18);
assert.ok(report.tracks.every(track => track.maximumRawStepDegrees < 20), 'No artificial T-pose-to-recording jump');
assert.ok(report.tracks.every(track => track.maximumCorrectionDegrees < 35));
assert.ok(report.severeCorrections.includes('UpperArm_r'), 'Remaining correction warning must not be hidden');
const skeleton = createMotionSkeleton(gltf);
const clips = importMotionGLB(generated, captureMotionRig(skeleton.root), 'Conversation');
assert.equal(clips[0].tracks.length, 12);
assert.ok(clips[0].tracks.every(track => !/Finger|Jaw|FaceAnchor|Hips|Thigh|Shin|Foot/.test(track.name)));
const feet = ['Foot_l', 'Foot_r'].map(name => skeleton.root.getObjectByName(name));
const restFeet = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
const mixer = new THREE.AnimationMixer(skeleton.root);
mixer.clipAction(clips[0]).play();
for (let frame = 0; frame < motion.times.length; frame++) {
  mixer.setTime(motion.times[frame]);
  skeleton.root.updateMatrixWorld(true);
  feet.forEach((foot, index) => assert.ok(foot.getWorldPosition(new THREE.Vector3()).distanceTo(restFeet[index]) < 1e-7));
  for (const track of motion.tracks) {
    const rotation = new THREE.Quaternion().fromArray(track.values, frame * 4);
    assert.ok(Math.abs(rotation.length() - 1) < 1e-6);
    if (frame) {
      const previous = new THREE.Quaternion().fromArray(track.values, (frame - 1) * 4);
      assert.ok(rotation.angleTo(previous) <= config.maximumAngularSpeedDegrees * Math.PI / 180 *
        (motion.times[frame] - motion.times[frame - 1]) + 1e-6);
    }
  }
}
console.log('Conversation motion: source hashes, calibration exclusion, deterministic conversion, bounded rotations, importer compatibility and stationary feet pass; not contact or speech-sync approval.');
