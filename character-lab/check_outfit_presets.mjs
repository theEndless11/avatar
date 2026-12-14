import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import * as THREE from './preview/vendor/three.module.js';
import { shapePortrait } from './preview/home-portrait.js';
import { createSkinLighting } from './preview/skin-lighting.js';
import { styleFace } from './preview/portrait-face.js';
import { createOutfitPresets } from './preview/outfit-presets.js';

// Mirror the preview import map for the vendored loader.
const three = new URL('./preview/vendor/three.module.js', import.meta.url);
register('data:text/javascript,' + encodeURIComponent(`
  export function resolve(name, context, next) {
    return next(name === 'three' ? '${three}' : name, context);
  }
`));
const { GLTFLoader } = await import('./preview/vendor/GLTFLoader.js');

for (const identity of ['female-lab','identity-variant']) {
  const bytes = readFileSync(new URL('./output/' + identity + '/female-lab.glb', import.meta.url));
  const size = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString('utf8',20,20+size));
  // Keep the real rig and mesh data, omit browser-only textures.
  gltf.materials = gltf.materials.map(({name}) => ({name}));
  gltf.buffers[0].uri = 'data:application/octet-stream;base64,' + bytes.subarray(28+size).toString('base64');
  globalThis.ProgressEvent ??= class {};
  const { scene } = await new GLTFLoader().parseAsync(JSON.stringify(gltf), '');
  const meshes = scene.getObjectsByProperty('isSkinnedMesh',true);
  const body = meshes.find(m => m.material.name === 'Female skin');
  const suit = meshes.find(m => m.material.name === 'Opaque diagnostic suit surface');
  createSkinLighting(scene);
  if (identity === 'female-lab') styleFace(scene);
  shapePortrait(scene, identity === 'identity-variant');
  const skin = body.material, original = suit.material, geometry = body.geometry;
  const children = [...suit.children];
  const wrist = body.skeleton.bones.find(b => b.name === 'wristL');
  wrist.name = 'missing';
  const unsupported = createOutfitPresets(scene);
  assert.deepEqual(unsupported.names, ['Original']);
  unsupported.set('Alpine zip');
  assert.equal(body.material, skin);
  assert.equal(body.visible, true);
  wrist.name = 'wristL';
  const { names, set } = createOutfitPresets(scene);
  assert.equal(names[0], 'Original');
  assert.ok(names.length >= 3);
  const keys = new Set(), cuffs = new Set(), collars = new Set();
  for (let pass = 0; pass < 3; pass++) {
    for (const name of names.slice(1)) {
      set(name);
      set(name);
      set('unknown');
      assert.equal(body.material.name, name);
      assert.equal(suit.children.length, children.length+1);
      const collar = suit.children.at(-1);
      collars.add(collar);
      assert.equal(collar.skeleton, body.skeleton);
      assert.ok(collar.geometry.attributes.position.array.every(Number.isFinite));
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
      body.material.onBeforeCompile(shader);
      assert.match(shader.fragmentShader, /skinDiffuseStrength/);
      if (identity === 'female-lab') assert.match(shader.fragmentShader, /portraitFreckles/);
      assert.match(shader.fragmentShader, /float sleeve/);
      assert.match(shader.vertexShader, /outfitPoint =/);
      assert.ok(shader.uniforms.rightCuff.value.x < 0);
      const fit = shader.uniforms.outfitFit.value;
      const joint = bone => new THREE.Vector3().setFromMatrixPosition(
        body.skeleton.boneInverses[body.skeleton.bones.indexOf(bone)].clone().invert()
      ).applyMatrix4(body.bindMatrix.clone().invert());
      assert.equal(fit.y, joint(body.skeleton.bones.find(b => b.name === 'neck01')).y);
      const cuff = shader.uniforms.leftCuff.value;
      const along = bone => joint(bone).sub(fit).divideScalar(fit.w).dot(cuff);
      assert.ok(along(wrist) > cuff.w);
      assert.ok(along(body.skeleton.bones.find(b => b.name === 'lowerarm01L')) < cuff.w);
      cuffs.add(shader.uniforms.leftCuff.value.w);
      keys.add(body.material.customProgramCacheKey());
      const cloth = { ...THREE.ShaderLib.standard, uniforms: {} };
      suit.material.onBeforeCompile(cloth);
      assert.match(cloth.fragmentShader, /vec3 textile/);
      assert.equal(body.geometry, geometry);
    }
    set(names[0]);
    assert.equal(body.material, skin);
    assert.equal(suit.material, original);
    assert.deepEqual(suit.children, children);
  }
  for (const values of [keys,cuffs,collars]) assert.equal(values.size, names.length-1);
  console.log(identity, names.join(', '), 'passed');
}
