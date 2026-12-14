import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';
import { createBodyMotion } from './preview/body-motion.js';

const model = new THREE.Group();
const spine = new THREE.Bone();
spine.name = 'Spine';
model.add(spine);
const rig = captureMotionRig(model);
const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .4);
function fixture(change = () => {}) {
  const data = new Float32Array([0, 1, 0, 0, 0, 1, ...rotation]);
  const document = {
    asset: { version: '2.0' }, buffers: [{ byteLength: data.byteLength }],
    nodes: [{ name: 'Spine' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 8 }, { buffer: 0, byteOffset: 8, byteLength: 32 }],
    accessors: [{ bufferView: 0, componentType: 5126, type: 'SCALAR', count: 2 },
      { bufferView: 1, componentType: 5126, type: 'VEC4', count: 2 }],
    animations: [{ name: 'Turn', samplers: [{ input: 0, output: 1 }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }],
  };
  change(document, data);
  const json = new TextEncoder().encode(JSON.stringify(document));
  const padded = Math.ceil(json.length / 4) * 4;
  const buffer = new ArrayBuffer(28 + padded + data.byteLength);
  const view = new DataView(buffer);
  [0x46546c67, 2, buffer.byteLength, padded, 0x4e4f534a].forEach((value, index) => view.setUint32(index * 4, value, true));
  new Uint8Array(buffer, 20, padded).fill(32);
  new Uint8Array(buffer, 20, json.length).set(json);
  view.setUint32(20 + padded, data.byteLength, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  new Uint8Array(buffer, 28 + padded).set(new Uint8Array(data.buffer));
  return buffer;
}
const clips = importMotionGLB(fixture(), rig, 'Imported 1');
assert.equal(clips.length, 1);
assert.equal(clips[0].duration, 1);
assert.equal(clips[0].tracks[0].name, 'Spine.quaternion');
spine.rotation.x = .6;
assert.equal(importMotionGLB(fixture(), rig, 'Paused import').length, 1, 'Snapshot must not follow animated pose');
spine.quaternion.identity();
for (const change of [
  document => { document.nodes[0].translation = [.1, 0, 0]; },
  document => { document.nodes[0].name = 'Unknown'; },
  document => { document.nodes.push({ name: 'Spine' }); },
  document => { document.nodes[0].children = [0]; },
  document => { document.buffers[0].uri = 'https://example.com/motion.bin'; },
  document => { document.animations[0].channels[0].target.path = 'translation'; },
  document => { document.animations[0].samplers[0].interpolation = 'CUBICSPLINE'; },
  document => { document.animations[0].channels.push(document.animations[0].channels[0]); },
  document => { document.accessors[1].count = 3; },
  document => { document.bufferViews[1].byteOffset = 400; },
  document => { document.accessors[0].sparse = {}; },
  (document, data) => { data[1] = 0; },
  (document, data) => { data[1] = 121; },
  (document, data) => { data[2] = NaN; },
  (document, data) => { data[5] = 2; },
]) assert.throws(() => importMotionGLB(fixture(change), rig, 'Rejected'));
assert.throws(() => importMotionGLB(fixture().slice(0, -4), rig, 'Truncated'));
const base = ['Idle', 'Explain'].map(name => new THREE.AnimationClip(name, 2,
  [new THREE.QuaternionKeyframeTrack('Spine.quaternion', [0, 2], [0, 0, 0, 1, 0, 0, 0, 1])]));
const motion = createBodyMotion(model, base);
motion.select('Explain');
motion.update(.1);
motion.addClip(clips[0]);
motion.update(.1);
assert.ok(Object.values(motion.weights).every(Number.isFinite));
assert.equal(motion.weights[clips[0].name], 0);
assert.throws(() => motion.addClip(clips[0]));
motion.select(clips[0].name, true);
motion.update(.5);
assert.ok(spine.quaternion.angleTo(new THREE.Quaternion().slerp(rotation, .5)) < 1e-4);
const paused = spine.quaternion.clone();
motion.update(0);
assert.ok(spine.quaternion.angleTo(paused) < 1e-4);
motion.update(10);
assert.ok(spine.quaternion.angleTo(rotation) < 1e-4, 'Imported motion holds rather than snapping across an unreviewed loop seam');
motion.restart();
assert.ok(spine.quaternion.angleTo(new THREE.Quaternion()) < 1e-4);
motion.update(1);
motion.select('Idle');
motion.update(.175);
assert.ok(spine.quaternion.angleTo(new THREE.Quaternion().slerp(rotation, .5)) < 1e-4, 'Imported and built-in clips must share the same property binding when fading');
motion.update(.35);
assert.equal(motion.weights.Idle, 1);
console.log('Motion import: rest snapshot, malformed data rejection, runtime registration, pause, one-shot hold and restart pass.');
