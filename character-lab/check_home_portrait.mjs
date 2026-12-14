import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { facialFixture } from './tools/facial-fixture.mjs';
import { shapePortrait } from './preview/home-portrait.js';
import { styleFace } from './preview/portrait-face.js';
import { createSkinLighting } from './preview/skin-lighting.js';

for (const identity of ['female-lab', 'identity-variant']) {
  const bytes = readFileSync(new URL('./output/' + identity + '/female-lab.glb', import.meta.url));
  const length = bytes.readUInt32LE(12);
  const document = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  const model = new THREE.Group();
  for (const mesh of document.meshes) {
    if (!['Female_Surface', 'Female_Eye_L', 'Female_Eye_R', 'Female_UpperTeeth', 'Female_LowerTeeth'].includes(mesh.name)) continue;
    for (const primitive of mesh.primitives) {
      const accessor = document.accessors[primitive.attributes.POSITION];
      const view = document.bufferViews[accessor.bufferView];
      assert.equal(view.byteStride ?? 12, 12);
      const start = 28 + length + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const points = new Float32Array(bytes.buffer, bytes.byteOffset + start, accessor.count * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geometry.computeBoundingBox();
      const material = new THREE.MeshStandardMaterial();
      material.name = document.materials[primitive.material].name;
      const object = new THREE.Mesh(geometry, material);
      object.name = mesh.name;
      model.add(object);
    }
  }
  const untouched = model.clone();
  for (const mesh of untouched.children) {
    mesh.geometry = mesh.geometry.clone();
    mesh.material = mesh.material.clone();
  }
  const skin = model.children.find(mesh => mesh.material.name === 'Female skin');
  const positions = skin.geometry.attributes.position;
  const original = positions.clone();
  const scale = skin.geometry.boundingBox.max.y / 1.67;
  createSkinLighting(model);
  styleFace(model);
  shapePortrait(model);
  const once = positions.clone();
  shapePortrait(model);
  assert.deepEqual(positions.array, once.array);
  assert.deepEqual(skin.material.color.toArray(), [.88, .88, .88]);
  let changed = 0, jaw = 0, cheek = 0;
  for (let index = 0; index < original.count; index++) {
    const point = new THREE.Vector3().fromBufferAttribute(original, index);
    const shift = point.distanceTo(new THREE.Vector3().fromBufferAttribute(positions, index));
    assert.ok(shift < .008);
    if (shift === 0) continue;
    changed++;
    const width = Math.abs(point.x);
    if (width > .032 && point.y / scale < 1.495) jaw = Math.max(jaw, width - Math.abs(positions.getX(index)));
    if (width > .032 && point.y / scale > 1.5) cheek = Math.max(cheek, positions.getZ(index) - point.z);
    assert.ok(point.y / scale > 1.432 && point.y / scale < 1.55);
    assert.ok(Math.abs(point.x) / scale > .023 || point.y / scale > 1.514);
  }
  assert.ok(jaw > .002 && jaw < .0031,'lower jaw tapers into the chin');
  assert.ok(cheek > .0025 && cheek < .0035);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  skin.material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.portraitUnit.value > .0009 && shader.uniforms.portraitUnit.value < .0011);
  assert.ok(Math.abs(shader.uniforms.portraitOffset.value) < 3);
  for (const feature of ['skinDiffuseStrength', 'portraitFreckles', 'neckline', 'lowerLip']) {
    assert.ok(shader.fragmentShader.includes(feature));
  }

  const body = untouched.children.find(mesh => mesh.material.name === 'Female skin');
  const fixture = facialFixture(identity).getObjectByName('Female_Surface');
  body.geometry = fixture.geometry;
  body.updateMorphTargets();
  const targets = body.geometry.morphAttributes.position;
  const before = targets.map(a => a.clone());
  const fitted = untouched.clone();
  const fittedBody = fitted.children.find(mesh => mesh.material.name === 'Female skin');
  fittedBody.material = body.material.clone();
  shapePortrait(fitted, true);
  assert.deepEqual(fittedBody.geometry.attributes.position.array, original.array);
  assert.deepEqual(fittedBody.material.color.toArray(), [1, 1, 1]);
  targets.forEach((a, i) => assert.deepEqual(a.array, before[i].array));

  // Repeat with another rig size and rest origin. Keep eye meshes rigid.
  const offset = new THREE.Vector3(.13, -.19, .08), factor = 1.25;
  for (const mesh of untouched.children) {
    mesh.geometry.attributes.position.applyMatrix4(new THREE.Matrix4()
      .makeScale(factor, factor, factor).setPosition(offset));
  }
  for (const a of targets) a.applyMatrix4(new THREE.Matrix4().makeScale(factor, factor, factor));
  const eyes = untouched.children.filter(mesh => mesh.name.startsWith('Female_Eye_'));
  const eyePositions = eyes.map(mesh => mesh.geometry.attributes.position.clone());
  styleFace(untouched);
  shapePortrait(untouched);
  eyes.forEach((mesh, i) => assert.deepEqual(mesh.geometry.attributes.position.array, eyePositions[i].array));
  const next = body.geometry.attributes.position;
  const lids = ['BlinkL', 'BlinkR'].map(name => body.morphTargetDictionary[name]);
  const peaks = [0, 0];
  for (let i = 0; i < next.count; i++) {
    const expected = new THREE.Vector3().fromBufferAttribute(positions, i);
    const actual = new THREE.Vector3().fromBufferAttribute(next, i).sub(offset).divideScalar(factor);
    for (const [side, k] of lids.entries()) {
      const blink = new THREE.Vector3().fromBufferAttribute(before[k], i);
      if (!blink.lengthSq()) continue;
      peaks[side] = Math.max(peaks[side], blink.length() * .06);
      expected.addScaledVector(blink, .06);
      const closed = new THREE.Vector3().fromBufferAttribute(original, i).add(blink);
      const remaining = new THREE.Vector3().fromBufferAttribute(targets[k], i).divideScalar(factor);
      assert.ok(actual.clone().add(remaining).distanceTo(closed) < 5e-7, 'full blink');
    }
    assert.ok(actual.distanceTo(expected) < 5e-7, 'automatic rest fit');
  }
  assert.ok(peaks.every(peak => peak > .0005 && peak < .0007));
  for (const [i, a] of targets.entries()) {
    if (lids.includes(i)) continue;
    before[i].applyMatrix4(new THREE.Matrix4().makeScale(factor, factor, factor));
    assert.deepEqual(a.array, before[i].array);
  }
  console.log(identity, { changed, jaw, cheek, peaks });
}
