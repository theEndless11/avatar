import assert from 'node:assert/strict';
import * as T from './preview/vendor/three.module.js';
import { styleHair } from './preview/hair.js';
import { enhanceHair } from './preview/hair-detail.js';
import { createHairPresets } from './preview/hair-presets.js';
import { createPonytailMotion } from './preview/ponytail-motion.js';

function shaderFor(material) {
  const { vertexShader, fragmentShader } = T.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.match(/float hairLight =/g)?.length, 1);
  assert.ok(shader.fragmentShader.includes('roughnessFactor - .31 * hairLight'));
  return shader;
}

enhanceHair(new T.Group());
for (const name of ['Hair_short01', 'Female_Hair']) {
  const map = new T.Texture();
  const material = new T.MeshPhysicalMaterial({ map, alphaTest: .35, roughness: .72 });
  const card = new T.Mesh(new T.PlaneGeometry(), material);
  card.name = name;
  enhanceHair(card);
  enhanceHair(card);
  assert.equal(material.map, map);
  assert.equal(material.alphaTest, .35);
  assert.ok(material.roughness < .72);
  const shader = shaderFor(material);
  assert.ok(shader.fragmentShader.includes('#include <map_fragment>'));
  assert.ok(shader.fragmentShader.includes('hairMean'));
}

for (const motionFirst of [false, true]) {
  const model = new T.Group();
  const head = new T.Bone();
  head.name = 'head';
  const cap = new T.SkinnedMesh(new T.BoxGeometry(.18, .20, .21), new T.MeshStandardMaterial());
  cap.name = 'Female_Hair';
  model.add(head, cap);
  cap.bind(new T.Skeleton([head]));
  styleHair(model);
  const { geometry, material } = model.getObjectByName('HoneyPonytail');
  const { uv, position, skinWeight } = geometry.attributes;
  const { tailCurves } = geometry.userData;
  const original = [uv, position, skinWeight].map(a => a.array.slice());
  const presets = createHairPresets(model);
  const data = material.map.image.data;
  const pixels = data.slice();
  if (motionFirst) createPonytailMotion(model);
  enhanceHair(model);
  if (!motionFirst) createPonytailMotion(model);
  const version = uv.version;
  enhanceHair(model);
  assert.equal(uv.version, version);
  const shader = shaderFor(material);
  assert.ok(shader.vertexShader.includes('strandOffset'));
  assert.ok(shader.fragmentShader.includes('acrossHair'));
  assert.ok(shader.uniforms.tailBend);
  assert.equal(new Set(tailCurves.map(c => uv.getX(c.first))).size, tailCurves.length);
  for (let i = 0; i < uv.count; i++) assert.equal(uv.getY(i), original[0][2*i+1]);
  for (let i = 0; i < data.length; i += 4) {
    assert.equal(data[i], pixels[i]);
    assert.equal(data[i+3], 255);
  }
  assert.ok(data.some((v,i) => i%4 === 1 && v < 110));
  assert.ok(data.some((v,i) => i%4 === 1 && v > 146));
  const enhancedUV = uv.array.slice();
  for (const i of [1,2,0]) {
    assert.ok(presets.set(presets.names[i]));
    assert.deepEqual(uv.array, enhancedUV);
  }
  assert.deepEqual(position.array, original[1]);
  assert.deepEqual(skinWeight.array, original[2]);
}
console.log('Hair detail, motion and presets passed');
