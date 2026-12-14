import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as THREE from './preview/vendor/three.module.js';
import { parseBVH, sampleBVHRotations, createMotionSkeleton, encodeMotionGLB } from './preview/bvh-retarget.js';
import { distributeLimbTwist } from './preview/limb-twist.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const fullBody = process.argv.includes('--full-body');
const sourceOption = process.argv.find(argument => argument.startsWith('--source='));
const sourceName = sourceOption ? sourceOption.slice('--source='.length) : 'motion3';
if (!['motion', 'motion1', 'motion3', 'motion4', 'motion5', 'motion6', 'motion7'].includes(sourceName)) throw new Error('Unknown source capture');
const sourcePath = path.resolve(root, `../more/${sourceName}.bvh`);
const targetPath = path.join(root, 'output/female-lab/female-lab.glb');
const targetBytes = fs.readFileSync(targetPath);
const sourceBytes = fs.readFileSync(sourcePath);
const gltf = JSON.parse(targetBytes.subarray(20, 20 + targetBytes.readUInt32LE(12)));
const source = parseBVH(sourceBytes.toString('utf8'));
const skeleton = createMotionSkeleton(gltf);
const targetNames = new Map(skeleton.nodes.map((node, index) => [node.name, index]));
const sourceNames = new Map(source.joints.map((joint, index) => [joint.name, index]));
const mappings = {
  spine04: 'Spine1', spine01: 'Spine3', neck01: 'Neck', head: 'Head',
  'clavicle.L': 'LeftCollar', 'upperarm01.L': 'LeftShoulder', 'lowerarm01.L': 'LeftElbow', 'wrist.L': 'LeftWrist',
  'clavicle.R': 'RightCollar', 'upperarm01.R': 'RightShoulder', 'lowerarm01.R': 'RightElbow', 'wrist.R': 'RightWrist',
};
if (fullBody) Object.assign(mappings, {
  root: 'Pelvis',
  'upperleg01.L': 'LeftHip', 'lowerleg01.L': 'LeftKnee', 'foot.L': 'LeftAnkle',
  'upperleg01.R': 'RightHip', 'lowerleg01.R': 'RightKnee', 'foot.R': 'RightAnkle',
});
for (const [target, name] of Object.entries(mappings)) {
  if (!targetNames.has(target) || !sourceNames.has(name)) throw new Error(`Missing motion joint: ${target}/${name}`);
}
const restWorld = skeleton.nodes.map(node => node.getWorldQuaternion(new THREE.Quaternion()).normalize());
const restLocal = skeleton.nodes.map(node => node.quaternion.clone().normalize());
const corrections = new Map();
for (const side of ['L', 'R']) {
  const pairs = [[`upperarm01.${side}`, `lowerarm01.${side}`], [`lowerarm01.${side}`, `wrist.${side}`]];
  if (fullBody) pairs.push([`upperleg01.${side}`, `lowerleg01.${side}`], [`lowerleg01.${side}`, `foot.${side}`]);
  for (const [parent, child] of pairs) {
    const target = skeleton.nodes[targetNames.get(parent)];
    const end = skeleton.nodes[targetNames.get(child)];
    const targetDirection = end.getWorldPosition(new THREE.Vector3()).sub(target.getWorldPosition(new THREE.Vector3()));
    const sourceDirection = new THREE.Vector3().fromArray(source.joints[sourceNames.get(mappings[child])].offset);
    if (targetDirection.length() < 1e-6 || sourceDirection.length() < 1e-6) throw new Error('Degenerate limb direction');
    corrections.set(parent, new THREE.Quaternion().setFromUnitVectors(targetDirection.normalize(), sourceDirection.normalize()));
  }
  corrections.set(`wrist.${side}`, corrections.get(`lowerarm01.${side}`).clone());
  if (fullBody) corrections.set(`foot.${side}`, corrections.get(`lowerleg01.${side}`).clone());
}
const tracks = Object.entries(mappings).map(([target, name]) => ({
  target, targetIndex: targetNames.get(target), sourceIndex: sourceNames.get(name), values: [], previous: null, maximumStepDegrees: 0,
}));
const byObject = new Map(tracks.map(track => [skeleton.nodes[track.targetIndex], track]));
const splitParts = fullBody ? ['upperarm', 'lowerarm', 'upperleg', 'lowerleg'] : ['upperarm', 'lowerarm'];
const splits = ['L', 'R'].flatMap(side => splitParts.map(part => ({
  first: targetNames.get(`${part}01.${side}`), second: targetNames.get(`${part}02.${side}`),
})));
for (const split of splits) {
  if (split.first === undefined || split.second === undefined) throw new Error('Missing split limb segment');
  tracks.push({ target: skeleton.nodes[split.second].name, targetIndex: split.second, values: [], previous: null, maximumStepDegrees: 0 });
}
let maximumWristPositionError = 0, maximumWristAngleError = 0, maximumTransferredTwist = 0;
let maximumFootPositionError = 0, maximumFootAngleError = 0;
const pelvis = sourceNames.get('Pelvis');
if (pelvis === undefined) throw new Error('Missing source pelvis');
const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(sampleBVHRotations(source, 0)[pelvis]);
const heading = Math.hypot(forward.x, forward.z) > 1e-5 ? Math.atan2(forward.x, forward.z) : 0;
const initialHeadingCorrection = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading);
const feetBounds = { minimumHeightMetres: Infinity, maximumHeightMetres: -Infinity, maximumStepMetres: 0 };
let previousFeet = null;
for (let frame = 0; frame < source.frameCount; frame++) {
  const rotations = sampleBVHRotations(source, frame);
  const inverseReference = fullBody ? initialHeadingCorrection : rotations[pelvis].clone().invert();
  skeleton.nodes.forEach((node, index) => node.quaternion.copy(restLocal[index]));
  skeleton.root.traverse(node => {
    const track = byObject.get(node);
    if (track) {
      const desired = inverseReference.clone().multiply(rotations[track.sourceIndex])
        .multiply(corrections.get(track.target) || new THREE.Quaternion()).multiply(restWorld[track.targetIndex]);
      const parentRotation = node.parent.getWorldQuaternion(new THREE.Quaternion());
      node.quaternion.copy(parentRotation.invert().multiply(desired).normalize());
    }
    node.updateWorldMatrix(false, false);
  });
  const wrists = ['L', 'R'].map(side => skeleton.nodes[targetNames.get(`wrist.${side}`)]);
  const before = wrists.map(bone => ({ position: bone.getWorldPosition(new THREE.Vector3()), rotation: bone.getWorldQuaternion(new THREE.Quaternion()).normalize() }));
  const feet = fullBody ? ['L', 'R'].map(side => skeleton.nodes[targetNames.get(`foot.${side}`)]) : [];
  const feetBefore = feet.map(bone => ({ position: bone.getWorldPosition(new THREE.Vector3()), rotation: bone.getWorldQuaternion(new THREE.Quaternion()).normalize() }));
  for (const split of splits) {
    const moved = distributeLimbTwist(skeleton.nodes[split.first], skeleton.nodes[split.second], restLocal[split.first]);
    maximumTransferredTwist = Math.max(maximumTransferredTwist, moved);
  }
  wrists.forEach((bone, index) => {
    maximumWristPositionError = Math.max(maximumWristPositionError, bone.getWorldPosition(new THREE.Vector3()).distanceTo(before[index].position));
    maximumWristAngleError = Math.max(maximumWristAngleError, bone.getWorldQuaternion(new THREE.Quaternion()).normalize().angleTo(before[index].rotation));
  });
  const feetPositions = feet.map(bone => bone.getWorldPosition(new THREE.Vector3()));
  feet.forEach((bone, index) => {
    maximumFootPositionError = Math.max(maximumFootPositionError, feetPositions[index].distanceTo(feetBefore[index].position));
    maximumFootAngleError = Math.max(maximumFootAngleError, bone.getWorldQuaternion(new THREE.Quaternion()).normalize().angleTo(feetBefore[index].rotation));
    feetBounds.minimumHeightMetres = Math.min(feetBounds.minimumHeightMetres, feetPositions[index].y);
    feetBounds.maximumHeightMetres = Math.max(feetBounds.maximumHeightMetres, feetPositions[index].y);
    if (previousFeet) feetBounds.maximumStepMetres = Math.max(feetBounds.maximumStepMetres, feetPositions[index].distanceTo(previousFeet[index]));
  });
  previousFeet = feetPositions;
  for (const track of tracks) {
    const rotation = skeleton.nodes[track.targetIndex].quaternion.clone().normalize();
    if (!rotation.toArray().every(Number.isFinite)) throw new Error('Non-finite retargeted rotation');
    if (track.previous) {
      track.maximumStepDegrees = Math.max(track.maximumStepDegrees, THREE.MathUtils.radToDeg(track.previous.angleTo(rotation)));
      if (rotation.dot(track.previous) < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w);
    }
    track.values.push(...rotation);
    track.previous = rotation;
  }
}
const motion = { tracks, times: Array.from({ length: source.frameCount }, (_, index) => index * source.frameTime) };
if (maximumWristPositionError > 1e-5 || maximumWristAngleError > 1e-5) throw new Error(`Twist distribution changed the wrist transform: ${maximumWristPositionError} metres, ${maximumWristAngleError} radians`);
if (maximumFootPositionError > 1e-5 || maximumFootAngleError > 1e-5) throw new Error('Twist distribution changed a foot transform');
const output = new Uint8Array(encodeMotionGLB(gltf, motion, `Captured ${sourceName} — female ${fullBody ? 'whole body (in place)' : 'upper body'}`));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const report = {
  source: `more/${sourceName}.bvh`, sourceSha256: hash(sourceBytes), targetSha256: hash(targetBytes), outputSha256: hash(output),
  fullBody, initialHeadingCorrectionDegrees: fullBody ? -THREE.MathUtils.radToDeg(heading) : null,
  footJointBounds: fullBody ? feetBounds : null,
  frames: source.frameCount, duration: motion.times.at(-1), mappings,
  tracks: tracks.map(({ target, maximumStepDegrees }) => ({ target, maximumStepDegrees })),
  twistDistribution: { firstSegmentShare: .5, maximumTransferredDegrees: THREE.MathUtils.radToDeg(maximumTransferredTwist),
    maximumWristPositionErrorMetres: maximumWristPositionError, maximumWristAngleErrorDegrees: THREE.MathUtils.radToDeg(maximumWristAngleError),
    maximumFootPositionErrorMetres: maximumFootPositionError, maximumFootAngleErrorDegrees: THREE.MathUtils.radToDeg(maximumFootAngleError) },
  status: `Experimental ${fullBody ? 'whole-body' : 'upper-body'} retarget; requires pose and collision review`,
  policy: 'World rotation transfer through the split-bone hierarchy; wrist inherits forearm rest alignment. Local Y twist is shared equally between limb segments while preserving distal world rotations. Unmapped bones retain their local rest pose.',
  limitations: ['No finger reconstruction, anatomical joint limits or contacts; equal twist split is a heuristic, not muscle simulation',
    fullBody ? 'Pelvis/legs rotate; root translation is discarded. Feet may slide or penetrate the floor; no foot locking or ground correction' : 'Pelvis and legs remain at rest; no root travel',
    'Not speech-conditioned or synchronized to the sample audio'],
};
const outputName = `captured-${sourceName}${fullBody ? '-whole' : ''}`;
fs.writeFileSync(path.join(root, `output/female-lab/${outputName}.glb`), output);
fs.writeFileSync(path.join(root, `output/female-lab/${outputName}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
