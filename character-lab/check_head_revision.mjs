import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const root = new URL('./output/', import.meta.url);
const sourceHashes = {
  'aster-human.glb': '8af632d062ecf9494103210d4e2d3ec25b54f57185608c3384657d8443622873',
  'aster-master.blend': 'b43eb6da44fefe8a5989e026a665b6e3d93c8814d70be493f0d9c4bfbb48208f'
};
for (const [file, expected] of Object.entries(sourceHashes)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file, root))).digest('hex'), expected, `Original changed: ${file}`);
}
const bytes = fs.readFileSync(new URL('head-v2/aster-head-v2.glb', root));
assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
assert.equal(bytes.readUInt32LE(8), bytes.length);
const length = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.subarray(20, 20 + length));
assert.equal(gltf.animations?.length ?? 0, 0);
assert.ok(gltf.nodes.some(node => node.name === 'Eye_L_Static'));
assert.ok(gltf.nodes.some(node => node.name === 'Eye_R_Static'));
assert.ok(!gltf.nodes.some(node => node.name?.startsWith('Android_')));
assert.ok(gltf.images.every(image => image.bufferView !== undefined));
assert.ok(gltf.materials.some(material => material.name === 'Eyes' && ['BLEND', 'MASK'].includes(material.alphaMode)));
for (const mesh of gltf.meshes) {
  for (const primitive of mesh.primitives) {
    assert.equal(primitive.targets?.length ?? 0, 0);
    const accessor = gltf.accessors[primitive.attributes.POSITION];
    assert.ok(accessor.min.every(Number.isFinite));
    assert.ok(accessor.max.every(Number.isFinite));
    assert.ok(accessor.count > 0);
  }
}
const report = JSON.parse(fs.readFileSync(new URL('head-v2/revision.json', root)));
assert.ok(report.fitted_lid_vertices > 0);
assert.ok(report.maximum_lid_offset_metres <= .002);
assert.ok(Object.values(report.eye_vertices).every(count => count > 100));
assert.ok(fs.statSync(new URL('head-v2/aster-head-v2.blend', root)).size > 100000);
console.log('Head revision passed: original hashes, embedded GLB, separate fitted eyes, bounded corrective and neutral-only export.');
