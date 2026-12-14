import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const root = new URL('./', import.meta.url);
const folder = new URL('output/combined-lab/', root);
const report = JSON.parse(fs.readFileSync(new URL('combined-lab.json', folder)));
const neck = JSON.parse(fs.readFileSync(new URL('neck-fit.json', folder)));
const bytes = fs.readFileSync(new URL('combined-lab.glb', folder));
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
assert.equal(hash(bytes), report.sha256);
assert.equal(neck.sha256, report.sha256);
for (const [path, expected] of Object.entries(report.sources)) {
  assert.equal(hash(fs.readFileSync(new URL(path.replaceAll('\\', '/'), root))), expected);
}
assert.equal(bytes.readUInt32LE(8), bytes.length);
const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
assert.deepEqual(gltf.skins.map(skin => skin.joints.length), [51]);
assert.deepEqual(gltf.animations.map(clip => clip.name).sort(), ['Explain','HandOpenClose','Idle','Listening','Wave']);
for (const name of ['Jaw','FaceAnchor','FaceMount','Eye_L','Eye_R','Tongue','Hair_short01']) {
  assert.equal(gltf.nodes.filter(node => node.name === name).length, 1);
}
const mountIndex = gltf.nodes.findIndex(node => node.name === 'FaceMount');
for (const name of ['Eye_L', 'Eye_R', 'Eyebrows', 'Hair_short01']) {
  let index = gltf.nodes.findIndex(node => node.name === name);
  assert.ok(index >= 0);
  const visited = new Set();
  while (index !== mountIndex && index >= 0 && !visited.has(index)) {
    visited.add(index);
    index = gltf.nodes.findIndex(node => node.children?.includes(index));
  }
  assert.equal(index, mountIndex, `${name} must follow the neck-mounted facial attachments`);
}
assert.equal(neck.samples.length, 25);
assert.equal(report.neckFitMethod, 'tapered-boundary-displacement');
assert.equal(report.neckFitBandMeters, .025);
assert.equal(neck.nonManifoldSeamEdges, 0);
assert.equal(neck.weldedSeamEdges, report.weld.seamEdges);
assert.ok(neck.weldedSeamEdges > 100);
assert.ok(neck.samples.every(sample => sample.minimumNeckPolygonArea > 1e-12));
assert.ok(neck.preservedFaceVertices > 1000 && neck.maximumFaceShapeErrorMeters < 1e-6);
const hair = gltf.nodes.find(node => node.name === 'Hair_short01');
for (const primitive of gltf.meshes[hair.mesh].primitives) {
  assert.equal(gltf.materials[primitive.material].alphaMode, 'MASK');
}
const face = gltf.nodes.find(node => node.name === 'Aster_Bust');
const body = face;
const faceMaterial = gltf.materials.find(material => material.name === 'Skin');
const skinTexture = gltf.textures[faceMaterial.pbrMetallicRoughness.baseColorTexture.index];
const bodyPrimitives = gltf.meshes[body.mesh].primitives.filter(primitive => gltf.materials[primitive.material].name !== 'Skin');
assert.deepEqual(bodyPrimitives.map(primitive => gltf.materials[primitive.material].name).sort(),
  ['CombinedBodySkin', 'TrainingShorts_CoveredBody', 'TrainingTop_CoveredBody']);
const binaryOffset = 28 + bytes.readUInt32LE(12);
function values(index, width) {
  const accessor = gltf.accessors[index];
  assert.equal(accessor.componentType, 5126);
  assert.equal(accessor.type, `VEC${width}`);
  const view = gltf.bufferViews[accessor.bufferView];
  const result = Array.from({ length: accessor.count }, (_, row) =>
    Array.from({ length: width }, (_, column) => view ? bytes.readFloatLE(binaryOffset +
      (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) +
      row * (view.byteStride ?? width * 4) + column * 4) : 0));
  if (accessor.sparse) {
    const { count, indices, values: replacements } = accessor.sparse;
    const indexView = gltf.bufferViews[indices.bufferView];
    const valueView = gltf.bufferViews[replacements.bufferView];
    const size = { 5121: 1, 5123: 2, 5125: 4 }[indices.componentType];
    assert.ok(size);
    for (let entry = 0; entry < count; entry++) {
      const row = bytes.readUIntLE(binaryOffset + (indexView.byteOffset ?? 0) + (indices.byteOffset ?? 0) + entry * size, size);
      for (let column = 0; column < width; column++) result[row][column] = bytes.readFloatLE(
        binaryOffset + (valueView.byteOffset ?? 0) + (replacements.byteOffset ?? 0) + (entry * width + column) * 4);
    }
  }
  return result;
}
for (const primitive of bodyPrimitives) {
  const material = gltf.materials[primitive.material];
  assert.deepEqual(gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index], skinTexture);
  assert.ok(values(primitive.attributes.TEXCOORD_0, 2).every(uv =>
    uv.every(value => Number.isFinite(value) && value >= -1e-5 && value <= 1.00001)));
  assert.ok(values(primitive.attributes.COLOR_0, 3).every(color =>
    color.every(value => Math.abs(value - 1) < 1e-6)));
  for (const target of primitive.targets ?? []) {
    if (target.POSITION !== undefined) assert.ok(values(target.POSITION, 3).every(delta =>
      delta.every(value => Math.abs(value) < 1e-6)), 'Facial morphs must not deform the body');
  }
}
for (const node of [body, face]) for (const primitive of gltf.meshes[node.mesh].primitives) {
  assert.ok(values(primitive.attributes.NORMAL, 3).every(normal =>
    normal.every(Number.isFinite) && Math.abs(Math.hypot(...normal) - 1) < 1e-4));
}
assert.ok(report.skin.bodyUVLoops > 0);
assert.ok(report.skin.maximumSourceProjectionDistanceMeters < .003);
assert.ok(Object.values(report.skin.neckShadingVertices).every(count => count > 0));
for (const name of ['Aster_Bust', 'Eyebrows']) {
  const node = gltf.nodes.find(node => node.name === name);
  const mesh = gltf.meshes[node.mesh];
  for (const shape of ['BrowRaise', 'BrowInnerUp', 'BrowLower']) {
    const index = mesh.extras.targetNames.indexOf(shape);
    assert.ok(index >= 0, `${name} missing ${shape}`);
    let moved = 0;
    for (const primitive of mesh.primitives) {
      const deltas = values(primitive.targets[index].POSITION, 3);
      const positions = values(primitive.attributes.POSITION, 3);
      deltas.forEach((delta, vertex) => {
        const distance = Math.hypot(...delta);
        assert.ok(Number.isFinite(distance) && distance <= .00351);
        if (distance > 1e-6) {
          moved++;
          if (name === 'Aster_Bust') assert.ok(positions[vertex][1] > report.offsetMeters + .46, `Brow shapes must not affect mouth or body: ${shape}, ${positions[vertex]}, ${distance}`);
        }
      });
    }
    assert.ok(moved > 20);
  }
}
console.log('Combined asset: source hashes, rigs, clips, face shapes, sampled neck fit, skin atlas, UVs and normals pass.');
