import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const root=new URL('./',import.meta.url);
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const report=JSON.parse(fs.readFileSync(new URL('output/appearance/hair.json',root)));
const manifest=JSON.parse(fs.readFileSync(new URL('source/hair/manifest.json',root)));
for(const file of manifest.files) assert.equal(hash(fs.readFileSync(new URL('source/hair/'+file.path.replaceAll('\\','/'),root))),file.sha256);
for(const style of ['short01','short02','short03','short04']) {
  const data=fs.readFileSync(new URL(`output/appearance/${style}.glb`,root));
  assert.equal(data.toString('ascii',0,4),'glTF');
  assert.equal(data.readUInt32LE(8),data.length);
  assert.equal(hash(data),report.styles[style].sha256);
  const gltf=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)));
  assert.ok(gltf.images.every(image=>image.bufferView!==undefined));
  assert.ok(!gltf.buffers.some(buffer=>buffer.uri));
  assert.ok(!gltf.skins?.length && !gltf.animations?.length);
  for(const material of gltf.materials) {
    assert.equal(material.alphaMode,'MASK');
    assert.equal(material.alphaCutoff,.35);
    assert.equal(material.doubleSided,true);
    assert.ok(material.pbrMetallicRoughness.roughnessFactor>=.7);
  }
  if(style==='short02') assert.ok(gltf.materials[0].normalTexture);
  assert.ok(report.styles[style].triangles>1000 && report.styles[style].triangles<5000);
  assert.ok(data.length<6_000_000);
}
console.log('Appearance assets passed: source hashes, embedded textures, cutouts, roughness, normal map and mesh budgets.');
