import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from './preview/vendor/three.module.js';
import { parseBVH, sampleBVHRotations, createMotionSkeleton, retargetUpperBody, encodeMotionGLB } from './preview/bvh-retarget.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';

const fixture = `HIERARCHY ROOT hip {
OFFSET 0 0 0 CHANNELS 6 Xposition Yposition Zposition Yrotation Zrotation Xrotation
JOINT abdomen { OFFSET 0 1 0 CHANNELS 3 Zrotation Xrotation Yrotation
JOINT chest { OFFSET 0 1 0 CHANNELS 3 Zrotation Xrotation Yrotation
End Site { OFFSET 0 1 0 } } } }
MOTION Frames: 3 Frame Time: 0.1
0 0 0 0 0 0 0 0 0 0 0 0
100 200 300 90 0 0 90 0 0 0 0 0
200 300 400 180 0 0 90 0 0 0 0 0`;
const source = parseBVH(fixture);
assert.equal(source.frameCount, 3);
assert.equal(source.joints.length, 3);
assert.throws(() => parseBVH(fixture.replace('Frames: 3', 'Frames: 4')));
assert.throws(() => parseBVH(fixture.replace('Zrotation Xrotation Yrotation', 'Zrotation Zrotation Yrotation')));
assert.throws(() => parseBVH(fixture.replace('Frame Time: 0.1', 'Frame Time: 0')));
assert.throws(() => sampleBVHRotations(source, -1));
const orderedSource = parseBVH(fixture);
orderedSource.values[19] = 90;
const orderedRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
assert.ok(sampleBVHRotations(orderedSource, 1)[1].angleTo(orderedRotation) < 1e-6, 'BVH Euler channels must multiply in declared order');
const gltf = { asset: { version: '2.0' }, scenes: [{ nodes: [0] }], skins: [{ joints: [1, 2, 3, 4] }], nodes: [
  { name: 'Rig', children: [1] }, { name: 'Hips', children: [2, 4], translation: [0, 1, 0] },
  { name: 'Spine', children: [3], translation: [0, .2, 0] },
  { name: 'Chest', translation: [0, .2, 0] }, { name: 'Foot_l', translation: [.1, -1, 0] },
] };
const config = { referenceJoint: 'hip', fps: 30, maximumAngularSpeedDegrees: 1440, bones: { Spine: 'abdomen', Chest: 'chest' } };
const result = retargetUpperBody(source, gltf, config);
const first = new THREE.Quaternion().fromArray(result.tracks[0].values, 4);
const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
assert.ok(first.angleTo(expected) < 1e-6, 'Remove source root rotation, retaining spine rotation');
assert.ok(new THREE.Quaternion().fromArray(result.tracks[1].values, 4).angleTo(new THREE.Quaternion()) < 1e-6,
  'Parent motion must not be applied twice to the chest');
const limited = retargetUpperBody(source, gltf, { ...config, smoothingSeconds: .1, maximumAngularSpeedDegrees: 90 });
assert.ok(limited.tracks[0].limitedFrames > 0);
assert.ok(limited.tracks[0].maximumStepRadians <= Math.PI / 20 + 1e-6);
for (let frame = 0; frame < limited.times.length; frame++) {
  assert.ok(new THREE.Quaternion().fromArray(limited.tracks[1].values, frame * 4).angleTo(new THREE.Quaternion()) < 1e-6,
    'A rigid child must not counter-rotate to compensate for its filtered parent');
}
assert.throws(() => retargetUpperBody(source, gltf, { ...config, bones: { Hips: 'hip' } }));
assert.throws(() => retargetUpperBody(source, gltf, { ...config, bones: { Spine: 'missing' } }));
assert.throws(() => retargetUpperBody(source, gltf, { ...config, sourceToTarget: [0, 0, 0, 0] }));
const aligned = retargetUpperBody(source, gltf, { ...config, sourceToTarget: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] });
const axisExpected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, -1, 0), Math.PI / 2);
assert.ok(new THREE.Quaternion().fromArray(aligned.tracks[0].values, 4).angleTo(axisExpected) < 1e-6);
const rotatedTarget = structuredClone(gltf);
rotatedTarget.nodes[0].rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
rotatedTarget.nodes[2].rotation = [Math.sin(.2), 0, 0, Math.cos(.2)];
const rotatedMotion = retargetUpperBody(source, rotatedTarget, config);
const rotatedSkeleton = createMotionSkeleton(rotatedTarget);
const rotatedSpine = rotatedSkeleton.root.getObjectByName('Spine');
const rotatedRest = rotatedSpine.getWorldQuaternion(new THREE.Quaternion());
rotatedSpine.quaternion.fromArray(rotatedMotion.tracks[0].values, 4);
assert.ok(rotatedSpine.getWorldQuaternion(new THREE.Quaternion()).angleTo(expected.clone().multiply(rotatedRest)) < 1e-6,
  'Transfer world-space deltas through a rotated target root and non-identity bone rest pose');
const offsetTarget = structuredClone(gltf);
offsetTarget.nodes[3].translation = [.2, 0, 0];
const directionConfig = { ...config, directionPairs: { Spine: 'Chest' } };
const directionMotion = retargetUpperBody(source, offsetTarget, directionConfig);
const directionSkeleton = createMotionSkeleton(offsetTarget);
for (let frame = 0; frame < directionMotion.times.length; frame++) {
  for (const track of directionMotion.tracks) directionSkeleton.nodes[track.targetIndex].quaternion.fromArray(track.values, frame * 4);
  directionSkeleton.root.updateMatrixWorld(true);
  const direction = directionSkeleton.nodes[3].getWorldPosition(new THREE.Vector3())
    .sub(directionSkeleton.nodes[2].getWorldPosition(new THREE.Vector3())).normalize();
  const sourceWorld = sampleBVHRotations(source, frame);
  const sourceDirection = new THREE.Vector3(0, 1, 0).applyQuaternion(sourceWorld[0].clone().invert().multiply(sourceWorld[1]));
  assert.ok(direction.distanceTo(sourceDirection) < 1e-6, 'Alignment must reproduce source segment directions, not target rest-pose offsets');
}
assert.throws(() => retargetUpperBody(source, gltf, { ...config, directionPairs: { Chest: 'Spine' } }));
const zeroLengthTarget = structuredClone(gltf);
zeroLengthTarget.nodes[3].translation = [0, 0, 0];
assert.throws(() => retargetUpperBody(source, zeroLengthTarget, directionConfig));
const calibrationSource = parseBVH(fixture);
calibrationSource.values[6] = 30;
const calibrated = retargetUpperBody(calibrationSource, gltf, { ...config, sourceRestFrame: 0, firstMotionFrame: 1 });
assert.deepEqual(calibrated.times, [0, .1]);
assert.equal(calibrated.firstMotionFrame, 1);
assert.equal(calibrated.sourceRestFrame, 0);
const calibrationExpected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 3);
assert.ok(new THREE.Quaternion().fromArray(calibrated.tracks[0].values).angleTo(calibrationExpected) < 1e-6,
  'Motion must be relative to the supplied calibration pose and start after its excluded frame');
for (const invalid of [{ sourceRestFrame: -1 }, { sourceRestFrame: 3 }, { firstMotionFrame: 2 },
  { firstMotionFrame: -1 }, { lastMotionFrame: 0 }, { firstMotionFrame: .5 }]) {
  assert.throws(() => retargetUpperBody(source, gltf, { ...config, ...invalid }));
}

const bytes = fs.readFileSync(new URL('./output/combined-lab/combined-lab.glb', import.meta.url));
const target = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
const actualSource = parseBVH(fs.readFileSync(new URL('./source/motion/pirouette.bvh', import.meta.url), 'utf8'));
const actualConfig = JSON.parse(fs.readFileSync(new URL('./source/motion/cmu-upper-body-aligned.json', import.meta.url)));
const actual = retargetUpperBody(actualSource, target, actualConfig);
const study = fs.readFileSync(new URL('./output/motion/pirouette-aligned-study.glb', import.meta.url));
const report = JSON.parse(fs.readFileSync(new URL('./output/motion/pirouette-aligned-study.glb.json', import.meta.url)));
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
assert.equal(hash(study), report.outputSha256);
assert.equal(hash(bytes), report.targetSha256);
assert.deepEqual(study, Buffer.from(encodeMotionGLB(target, actual, 'Experimental upper-body: pirouette')));
assert.ok(report.severeCorrections.includes('UpperArm_r'), 'Large filtering corrections must stay visible in the report');
const baseline = JSON.parse(fs.readFileSync(new URL('./output/motion/pirouette-study.glb.json', import.meta.url)));
assert.ok(report.tracks.find(track => track.target === 'Forearm_r').maximumCorrectionDegrees <
  baseline.tracks.find(track => track.target === 'Forearm_r').maximumCorrectionDegrees / 2);
assert.ok(report.tracks.find(track => track.target === 'UpperArm_r').maximumRawSpeedDegreesPerSecond > 3000,
  'Source spikes must remain visible rather than being hidden by filtering');
assert.equal(report.directionAlignment.length, 4);
const skeleton = createMotionSkeleton(target);
const clips = importMotionGLB(encodeMotionGLB(target, actual, 'Retarget test'), captureMotionRig(skeleton.root), 'Test');
assert.equal(clips[0].tracks.length, 12);
assert.ok(clips[0].tracks.every(track => !/Finger|Jaw|FaceAnchor|Hips|Thigh|Shin|Foot/.test(track.name)));
const feet = ['Foot_l', 'Foot_r'].map(name => skeleton.root.getObjectByName(name));
const restFeet = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
for (const track of actual.tracks) skeleton.nodes[track.targetIndex].quaternion.fromArray(track.values);
skeleton.root.updateMatrixWorld(true);
const sourceWorldFirst = sampleBVHRotations(actualSource, 0);
const sourceReference = actualSource.joints.findIndex(joint => joint.name === actualConfig.referenceJoint);
for (const [parentName, childName] of Object.entries(actualConfig.directionPairs)) {
  const parent = skeleton.root.getObjectByName(parentName);
  const child = skeleton.root.getObjectByName(childName);
  const actualDirection = child.getWorldPosition(new THREE.Vector3()).sub(parent.getWorldPosition(new THREE.Vector3())).normalize();
  const sourceParent = actualSource.joints.findIndex(joint => joint.name === actualConfig.bones[parentName]);
  const sourceChild = actualSource.joints.find(joint => joint.name === actualConfig.bones[childName]);
  const expectedDirection = new THREE.Vector3().fromArray(sourceChild.offset).normalize()
    .applyQuaternion(sourceWorldFirst[sourceReference].clone().invert().multiply(sourceWorldFirst[sourceParent]));
  assert.ok(actualDirection.distanceTo(expectedDirection) < 1e-5, `Calibrated segment direction: ${parentName}`);
}
const mixer = new THREE.AnimationMixer(skeleton.root);
mixer.clipAction(clips[0]).play();
for (let frame = 0; frame < actual.times.length; frame++) {
  mixer.setTime(actual.times[frame]);
  skeleton.root.updateMatrixWorld(true);
  feet.forEach((foot, index) => assert.ok(foot.getWorldPosition(new THREE.Vector3()).distanceTo(restFeet[index]) < 1e-7));
  for (const track of actual.tracks) {
    const rotation = new THREE.Quaternion().fromArray(track.values, frame * 4);
    assert.ok(Math.abs(rotation.length() - 1) < 1e-6);
    if (frame) {
      const previous = new THREE.Quaternion().fromArray(track.values, (frame - 1) * 4);
      const bound = actualConfig.maximumAngularSpeedDegrees * Math.PI / 180 * (actual.times[frame] - actual.times[frame - 1]);
      assert.ok(rotation.angleTo(previous) <= bound + 1e-6);
      assert.ok(rotation.dot(previous) >= 0);
    }
  }
}
console.log('BVH retarget: channel order, root removal, independent local filtering, rest-direction alignment, speed bounds, reproducible output and stationary feet pass. Not visual/contact approval.');
