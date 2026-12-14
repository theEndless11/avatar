import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const output = new URL('./output/combined-lab/', import.meta.url);
const report = JSON.parse(fs.readFileSync(new URL('hand-deformation.json', output)));
assert.equal(report.sourceSha256, crypto.createHash('sha256').update(fs.readFileSync(new URL('combined-lab.blend', output))).digest('hex'));
assert.equal(report.samples.length, 8);
assert.equal(report.trialRepair, null, 'Validation must use the published source, not an in-memory trial');
const baseline = JSON.parse(fs.readFileSync(new URL('hand-deformation-baseline.json', output)));
const build = JSON.parse(fs.readFileSync(new URL('combined-lab.json', output)));
assert.equal(build.handWebWeights.distalWeightsUntouched, true);
assert.ok(build.handWebWeights.modifiedVertices > 0);
const jointBaseline = JSON.parse(fs.readFileSync(new URL('hand-deformation-web-baseline.json', output)));
assert.ok(build.handJointWeights.modifiedVertices > 0);
assert.equal(build.handJointWeights.fingerOwnershipPreserved, true);
assert.equal(build.handJointWeights.singleBoneVerticesPreserved, true);
for (const pose of ['open', 'relaxed', 'point', 'curl']) for (const side of ['l', 'r']) {
  const samples = report.samples.filter(sample => sample.pose === pose && sample.side === side);
  assert.equal(samples.length, 1);
  const sample = samples[0];
  const previous = baseline.samples.find(entry => entry.pose === pose && entry.side === side);
  const beforeJoints = jointBaseline.samples.find(entry => entry.pose === pose && entry.side === side);
  assert.ok(sample.minimumRatio >= beforeJoints.minimumRatio - .0001, 'Worst joint compression must not worsen beyond 0.0001 ratio tolerance');
  assert.ok(sample.maximumRatio <= beforeJoints.maximumRatio + 1e-5, 'Joint smoothing must not increase peak stretch');
  assert.ok(sample.edgesBelowHalfLength <= beforeJoints.edgesBelowHalfLength);
  assert.ok(sample.edgesAboveOneAndHalfLength <= beforeJoints.edgesAboveOneAndHalfLength);
  assert.ok(sample.maximumRatio <= previous.maximumRatio + 1e-5, 'Peak stretching must not increase');
  assert.ok(sample.edgesBelowHalfLength <= previous.edgesBelowHalfLength, 'Severely compressed edge count must not increase');
  assert.ok(sample.edgesAboveOneAndHalfLength <= previous.edgesAboveOneAndHalfLength, 'Severely stretched edge count must not increase');
  assert.ok(sample.vertices > 100 && sample.edges > 100);
  assert.ok(Number.isFinite(sample.minimumRatio) && sample.minimumRatio >= 0);
  assert.ok(Number.isFinite(sample.maximumRatio) && sample.maximumRatio >= sample.minimumRatio);
  for (const count of [sample.edgesBelowHalfLength, sample.edgesAboveOneAndHalfLength]) {
    assert.ok(Number.isInteger(count) && count >= 0 && count <= sample.edges);
  }
  if (pose === 'open') {
    assert.ok(Math.abs(sample.minimumRatio - 1) < 1e-5);
    assert.ok(Math.abs(sample.maximumRatio - 1) < 1e-5);
  }
  assert.equal(sample.worstEdges.length, 12);
  for (const edge of sample.worstEdges) {
    assert.ok(Number.isInteger(edge.edge) && edge.edge >= 0);
    assert.equal(edge.vertices.length, 2);
    assert.equal(edge.endpointWeights.length, 2);
    assert.ok(edge.restLengthMeters >= .0001 && Number.isFinite(edge.ratio));
    for (const weights of edge.endpointWeights) {
      const values = Object.values(weights);
      assert.ok(values.every(value => Number.isFinite(value) && value > 0 && value <= 1));
      assert.ok(Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) < 1e-4);
    }
  }
}
console.log('Hand audit: source hash, eight poses, rest invariance, finite measurements and normalized endpoint weights pass; deformation quality is NOT approved.');
