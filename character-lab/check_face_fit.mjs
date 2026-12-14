import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fitGLB, profileFromLandmarks, referenceProfile, fitError } from './preview/face-fit.js';
import { calibration } from './preview/face-calibration.js';

const file = name => new URL('./output/female-lab/' + name, import.meta.url);
const template = readFileSync(file('female-lab.glb'));
const digest = bytes => createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
const sourceHash = digest(template);
const input = template.buffer.slice(template.byteOffset, template.byteOffset + template.byteLength);
const profile = rows => profileFromLandmarks(rows.map(([x, y, z]) => ({ x, y, z })), 768, 768);
const baseline = profile(calibration.base);
assert.equal(fitGLB(input, baseline).report.changedVertices, 0);
const { buffer, report } = fitGLB(input, referenceProfile);
assert.equal(digest(input), sourceHash);
assert.equal(digest(buffer), digest(fitGLB(input, JSON.parse(JSON.stringify(referenceProfile))).buffer));
assert.throws(() => fitGLB(buffer, referenceProfile), /original/);
assert.throws(() => profileFromLandmarks([], 1, 1), /478/);
assert.throws(() => profileFromLandmarks(Array(478).fill({ x: 0, y: 0, z: 0 }), 640, 640), /larger/);
assert.throws(() => profileFromLandmarks(referenceProfile.points, NaN, 640), /finite/);
assert.ok(report.changedVertices > 0 && report.maxDisplacementMm < 12);
function parse(bytes) {
  const size = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  return { document: JSON.parse(bytes.toString('utf8', 20, 20 + size)), binary: bytes.subarray(28 + size) };
}
const original = parse(template), fitted = parse(Buffer.from(buffer));
for (const key of ['nodes', 'skins', 'animations', 'meshes', 'materials', 'bufferViews']) {
  assert.deepEqual(original.document[key], fitted.document[key]);
}
const changed = new Set();
for (const mesh of original.document.meshes) {
  for (const primitive of mesh.primitives) {
    for (const attribute of ['POSITION', 'NORMAL']) {
      changed.add(original.document.accessors[primitive.attributes[attribute]].bufferView);
    }
  }
}
for (const [index, view] of original.document.bufferViews.entries()) {
  if (changed.has(index)) continue;
  const start = view.byteOffset || 0;
  assert.ok(original.binary.subarray(start, start + view.byteLength).equals(
    fitted.binary.subarray(start, start + view.byteLength)), 'Unexpected change in buffer view ' + index);
}
if (process.argv.includes('--textured')) {
  const textured = parse(readFileSync(file('portrait-textured.glb')));
  for (const key of ['nodes','skins','meshes','animations','accessors','textures']) {
    assert.deepEqual(textured.document[key], fitted.document[key]);
  }
  const skin = textured.document.materials.find(material => material.name === 'Female skin');
  const texture = textured.document.textures[skin.pbrMetallicRoughness.baseColorTexture.index];
  const skinView = textured.document.images[texture.source].bufferView;
  function readView(asset, index) {
    const view = asset.document.bufferViews[index];
    const start = view.byteOffset || 0;
    assert.ok(start + view.byteLength <= asset.binary.length);
    return asset.binary.subarray(start, start + view.byteLength);
  }
  for (const index of fitted.document.bufferViews.keys()) {
    const modified = !readView(fitted, index).equals(readView(textured, index));
    assert.equal(modified, index === skinView, 'Unexpected atlas change at buffer view ' + index);
  }
  const png = readView(textured, skinView);
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 2048);
  assert.equal(png.readUInt32BE(20), 2048);
  console.log('Verified embedded portrait PNG and unchanged geometry, animation, skin weights and morphs.');
}
if (process.argv.includes('--export')) {
  const detections = JSON.parse(readFileSync(file('fit-detections.json')));
  const target = profile(detections.reference);
  const before = fitError(profile(detections.base), target);
  const after = fitError(profile(detections.fitted), target);
  assert.ok(after < before);
  const validation = { ...report, before, after, templateSha256: sourceHash, outputSha256: digest(buffer),
    method: 'Mean projected error over 20 symmetric landmark pairs divided by iris spacing, evaluated with the fitting detector' };
  writeFileSync(file('portrait-fit.glb'), new Uint8Array(buffer));
  writeFileSync(file('portrait-fit.json'), JSON.stringify(referenceProfile));
  writeFileSync(file('fit-validation.json'), JSON.stringify(validation, null, 2));
  console.log(validation);
}
console.log('Fitting, profile validation, rig, animation and morph buffer checks passed.');
