const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function readIdentity(folder) {
  const bytes = fs.readFileSync(path.join(__dirname, 'output', folder, 'female-lab.glb'));
  assert.equal(bytes.toString('utf8', 0, 4), 'glTF');
  const length = bytes.readUInt32LE(12);
  const document = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  const binary = bytes.subarray(28 + length);
  function values(index) {
    const accessor = document.accessors[index];
    assert.ok(!accessor.sparse, 'Structural comparison requires dense base data');
    const view = document.bufferViews[accessor.bufferView];
    const components = { SCALAR: 1, VEC3: 3, VEC4: 4 }[accessor.type];
    const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
    assert.ok(components && size);
    return Array.from({ length: accessor.count * components }, (_, index) => {
      const row = Math.floor(index / components), column = index % components;
      const offset = (view.byteOffset || 0) + (accessor.byteOffset || 0)
        + row * (view.byteStride || components * size) + column * size;
      const value = accessor.componentType === 5126 ? binary.readFloatLE(offset) : binary.readUIntLE(offset, size);
      assert.ok(Number.isFinite(value));
      return value;
    });
  }
  return { document, values, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
}

const original = readIdentity('female-lab'), variant = readIdentity('identity-variant');
const joints = identity => identity.document.skins[0].joints.map(index => identity.document.nodes[index].name);
assert.deepEqual(joints(original), joints(variant));
assert.equal(joints(variant).length, 163);
assert.deepEqual(original.document.animations.map(clip => clip.name), variant.document.animations.map(clip => clip.name));
assert.deepEqual(original.document.meshes.map(mesh => mesh.name), variant.document.meshes.map(mesh => mesh.name));
for (const originalMesh of original.document.meshes) {
  const variantMesh = variant.document.meshes.find(mesh => mesh.name === originalMesh.name);
  assert.deepEqual(originalMesh.extras?.targetNames, variantMesh.extras?.targetNames);
  assert.equal(originalMesh.primitives.length, variantMesh.primitives.length);
  const triangleCount = (identity, mesh) => mesh.primitives.reduce((total, primitive) => total + identity.document.accessors[primitive.indices].count, 0);
  assert.equal(triangleCount(original, originalMesh), triangleCount(variant, variantMesh));
  originalMesh.primitives.forEach((primitive, index) => {
    const other = variantMesh.primitives[index];
    const otherIndices = variant.values(other.indices);
    const weights = variant.values(other.attributes.WEIGHTS_0);
    const boneIndices = variant.values(other.attributes.JOINTS_0);
    assert.ok(boneIndices.every(value => value >= 0 && value < 163));
    for (let offset = 0; offset < weights.length; offset += 4) {
      assert.ok(weights.slice(offset, offset + 4).every(value => value >= 0 && value <= 1));
      assert.ok(Math.abs(weights.slice(offset, offset + 4).reduce((sum, value) => sum + value, 0) - 1) < 1e-5);
    }
    const otherPositions = variant.values(other.attributes.POSITION);
    assert.equal(otherPositions.length / 3 * 4, weights.length);
    assert.ok(otherIndices.every(value => Number.isInteger(value) && value >= 0 && value < otherPositions.length / 3));
  });
}
assert.notEqual(original.sha256, variant.sha256);
console.log(`Identity runtime contracts passed: 163 joint names, morph names, triangle totals and normalized skin weights. Material partitions and hair triangulation may differ. Run check_character_topology.py for source correspondence. Not a collision or realism approval.`);
