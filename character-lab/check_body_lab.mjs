import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const directory = new URL('./output/body-lab/', import.meta.url);
const bytes = fs.readFileSync(new URL('body-lab.glb', directory));
const report = JSON.parse(fs.readFileSync(new URL('body-lab.json', directory)));
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), report.sha256);
assert.equal(bytes.readUInt32LE(8), bytes.length);
const jsonLength = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength));
assert.equal(gltf.skins.length, 1);
assert.equal(gltf.skins[0].joints.length, 49);
assert.equal(gltf.nodes.filter(node => node.name?.startsWith('Finger')).length, 30);
assert.deepEqual(gltf.animations.map(clip => clip.name).sort(), [...report.clips].sort());
assert.equal(report.unweightedVertices, 0);
assert.equal(report.outfit.length, 2);
for (const name of ['TrainingTop', 'TrainingShorts']) {
  const garment = gltf.nodes.find(node => node.name === name);
  assert.ok(garment && garment.skin === 0, `${name} must share the body skeleton`);
  assert.ok(report.outfit.find(item => item.name === name).vertices > 100);
  assert.ok(report.outfit.find(item => item.name === name).maximumHandInfluence <= .001);
  assert.equal(report.outfit.find(item => item.name === name).thicknessMeters, .001);
}
const outfitFit = JSON.parse(fs.readFileSync(new URL('outfit-fit.json', directory)));
assert.equal(outfitFit.sha256, report.sha256, 'Rerun inspect_outfit_fit.py after rebuilding');
assert.equal(outfitFit.samples.length, 45);
assert.deepEqual([...new Set(outfitFit.samples.map(sample => sample.clip))].sort(), [...report.clips].sort());
assert.ok(outfitFit.samples.every(sample => Object.values(sample.exposedSkinTriangleIntersections).every(count => count === 0)));
assert.equal(outfitFit.transitions.length, 180);
assert.equal(new Set(outfitFit.transitions.map(sample => `${sample.from}/${sample.to}`)).size, 20);
assert.ok(outfitFit.transitions.every(sample => Object.values(sample.exposedSkinTriangleIntersections).every(count => count === 0)));
assert.equal(outfitFit.garments.length, 2);
assert.ok(outfitFit.garments.every(garment => garment.boundaryEdges === 0));
const fingerReport = JSON.parse(fs.readFileSync(new URL('finger-weights.json', directory)));
assert.equal(fingerReport.sha256, report.sha256, 'Rerun inspect_body_weights.py after rebuilding');
assert.ok(report.isolatedDistalFingerVertices > 0);
assert.equal(fingerReport.hands.length, 2);
assert.ok(fingerReport.hands.every(hand => hand.distalVerticesWithForeignFingerWeights === 0));
const binary = 28 + jsonLength;
function floats(index) {
  const accessor = gltf.accessors[index];
  assert.equal(accessor.componentType, 5126);
  const view = gltf.bufferViews[accessor.bufferView];
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[accessor.type];
  assert.ok(width);
  return Array.from({ length: accessor.count }, (_, row) => Array.from({ length: width }, (_, column) =>
    bytes.readFloatLE(binary + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + row * (view.byteStride ?? width * 4) + column * 4)));
}
for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
  for (const weights of floats(primitive.attributes.WEIGHTS_0)) {
    assert.ok(weights.every(weight => Number.isFinite(weight) && weight >= 0));
    assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < 1e-5);
  }
}
for (const clip of gltf.animations) {
  for (const channel of clip.channels) {
    const sampler = clip.samplers[channel.sampler];
    const samples = floats(sampler.output);
    if (channel.target.path !== 'rotation') {
      assert.ok(['translation', 'scale'].includes(channel.target.path));
      for (const sample of samples) {
        assert.ok(sample.every((value, axis) => Number.isFinite(value) && Math.abs(value - samples[0][axis]) < 1e-6),
          'Exporter rest transforms must remain constant; no body scaling or sliding');
      }
      continue;
    }
    for (const rotation of samples) {
      assert.ok(Math.abs(Math.hypot(...rotation) - 1) < 1e-5);
    }
  }
}
console.log('Body lab: hash, 49 bones, 30 finger bones, five rotation-only clips and normalized skin weights pass.');
