import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const directory = path.join(root, 'output/female-lab');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const targetHash = hash(fs.readFileSync(path.join(directory, 'female-lab.glb')));
for (const source of ['motion1', 'motion3']) for (const whole of [false, true]) {
  const name = `captured-${source}${whole ? '-whole' : ''}`;
  const report = JSON.parse(fs.readFileSync(path.join(directory, `${name}.json`)));
  const bytes = fs.readFileSync(path.join(directory, `${name}.glb`));
  assert.equal(hash(bytes), report.outputSha256);
  assert.equal(targetHash, report.targetSha256);
  assert.equal(hash(fs.readFileSync(path.join(root, `../more/${source}.bvh`))), report.sourceSha256);
  assert.equal(report.fullBody, whole);
  assert.equal(report.tracks.length, whole ? 27 : 16);
  const size = bytes.readUInt32LE(12);
  const document = JSON.parse(bytes.subarray(20, 20 + size));
  const binary = bytes.subarray(28 + size);
  function readAccessor(index) {
    const accessor = document.accessors[index];
    const view = document.bufferViews[accessor.bufferView];
    assert.equal(accessor.componentType, 5126);
    const width = accessor.type === 'VEC4' ? 4 : 1;
    return Array.from({ length: accessor.count * width }, (_, offset) => binary.readFloatLE((view.byteOffset || 0) + (accessor.byteOffset || 0) + offset * 4));
  }
  const animation = document.animations[0];
  assert.equal(animation.channels.length, whole ? 27 : 16);
  const targets = new Set();
  for (const channel of animation.channels) {
    assert.equal(channel.target.path, 'rotation', 'Root translation must remain absent');
    const name = document.nodes[channel.target.node].name;
    assert.ok(!targets.has(name));
    targets.add(name);
    const sampler = animation.samplers[channel.sampler];
    const times = readAccessor(sampler.input), values = readAccessor(sampler.output);
    assert.equal(times.length, report.frames);
    assert.equal(values.length, times.length * 4);
    assert.ok(Math.abs(times.at(-1) - report.duration) < 1e-5);
    assert.ok(times.every((time, index) => Number.isFinite(time) && (!index || time > times[index - 1])));
    for (let offset = 0; offset < values.length; offset += 4) {
      const rotation = values.slice(offset, offset + 4);
      assert.ok(rotation.every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(...rotation) - 1) < 1e-5);
      if (offset) {
        const dot = rotation.reduce((sum, value, axis) => sum + value * values[offset - 4 + axis], 0);
        assert.ok(dot >= 0, 'Quaternion signs must remain continuous');
      }
    }
    if (whole && /^(root|upperleg01|lowerleg01)/.test(name)) {
      assert.ok(values.some((value, index) => Math.abs(value - values[index % 4]) > .001), `${name} did not move`);
    }
  }
  assert.equal(targets.has('root'), whole);
  assert.equal(targets.has('foot.L'), whole);
  assert.ok(!targets.has('jaw'));
  assert.ok(report.twistDistribution.maximumWristPositionErrorMetres < 1e-5);
  assert.ok(report.twistDistribution.maximumWristAngleErrorDegrees < .001);
  if (whole) {
    assert.ok(report.twistDistribution.maximumFootPositionErrorMetres < 1e-5);
    assert.ok(report.twistDistribution.maximumFootAngleErrorDegrees < .001);
    assert.ok(Number.isFinite(report.initialHeadingCorrectionDegrees));
    assert.ok(Number.isFinite(report.footJointBounds.maximumStepMetres));
  }
}
console.log('Female motion assets passed: four captures, source/target hashes, 16/27 tracks, normalized continuous rotations, moving pelvis/legs, no root translation and preserved twist endpoints.');
