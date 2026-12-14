import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { styleHair } from './preview/hair.js';
import { shapePortrait } from './preview/home-portrait.js';
import { createPonytailMotion } from './preview/ponytail-motion.js';
import { createHairPresets } from './preview/hair-presets.js';

// Read the lab's actual position buffers and joint ordering without browser textures.
function fixture(identity) {
  const bytes = readFileSync(new URL(`./output/${identity}/female-lab.glb`, import.meta.url));
  const length = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  const model = new THREE.Group();
  const bones = doc.skins[0].joints.map(i => {
    const bone = new THREE.Bone();
    bone.name = doc.nodes[i].name;
    model.add(bone);
    return bone;
  });
  const skeleton = new THREE.Skeleton(bones);
  for (const mesh of doc.meshes) {
    if (!['Female_Hair', 'Female_Brows', 'Female_Surface'].includes(mesh.name)) continue;
    for (const primitive of mesh.primitives) {
      const a = doc.accessors[primitive.attributes.POSITION];
      const view = doc.bufferViews[a.bufferView];
      assert.equal(view.byteStride ?? 12, 12);
      const offset = bytes.byteOffset + 28 + length + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(
        new Float32Array(bytes.buffer, offset, a.count * 3), 3));
      const object = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
      object.material.name = doc.materials[primitive.material].name;
      object.name = mesh.name;
      object.bind(skeleton);
      model.add(object);
    }
  }
  return model;
}

assert.deepEqual(createHairPresets(new THREE.Group()).names, []);
for (const identity of ['female-lab', 'identity-variant']) {
  for (const fitted of [false, true]) {
    const model = fixture(identity);
    styleHair(model, fitted);
    const motion = createPonytailMotion(model);
    shapePortrait(model, fitted);
    const hair = model.getObjectByName('HoneyPonytail');
    const { geometry, material } = hair;
    const { position, normal, skinWeight } = geometry.attributes;
    const start = geometry.userData.tailStart;
    const snapshot = () => [position, normal, skinWeight].map(a => a.array.slice());
    const original = snapshot();
    const { names, set } = createHairPresets(model);
    assert.equal(new Set(names).size, 3);
    assert.equal(set('unknown'), false);
    assert.deepEqual(snapshot(), original);
    const tieY = position.getY(start - 49);
    const scale = (position.getY(start - 37) - position.getY(start - 13)) / 39;
    const drop = () => {
      let low = Infinity;
      for (let i = start; i < position.count; i++) low = Math.min(low, position.getY(i));
      return Math.round((tieY - low) / scale);
    };
    const drops = [drop()];
    const shader = { vertexShader: '#include <begin_vertex>', uniforms: {} };
    material.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('gl_VertexID >= ' + start));
    let bun;
    for (const name of names.slice(1)) {
      assert.ok(set(name));
      drops.push(drop());
      const version = position.version;
      set(name);
      assert.equal(position.version, version);
      assert.equal(hair.geometry, geometry);
      assert.equal(hair.material, material);
      [position, normal, skinWeight].forEach((a, i) => {
        const end = start * a.itemSize;
        assert.deepEqual(a.array.subarray(0, end), original[i].subarray(0, end));
        assert.ok(a.array.every(Number.isFinite));
      });
      for (let i = start; i < position.count; i++) {
        assert.ok(Math.abs(skinWeight.getX(i) + skinWeight.getY(i) - 1) < 1e-6);
        if (name === names[1]) assert.equal(skinWeight.getX(i), 1);
      }
      if (name === names[1]) bun = snapshot();
      motion.update(1/60);
      model.getObjectByName('head').rotation.y += .1;
      motion.update(1/60);
      assert.ok(Math.abs(shader.uniforms.tailBend.value) > 0);
    }
    assert.ok(drops[0] > 400 && drops[1] < 50 && drops[2] > 180 && drops[2] < 250);
    set(names[1]);
    assert.deepEqual(snapshot(), bun);
    set(names[0]);
    assert.deepEqual(snapshot(), original);
    console.log(identity, { fitted, drops });
  }
}
