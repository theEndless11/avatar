import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from './preview/vendor/three.module.js';
import { enhanceSkin } from './preview/skin-detail.js';
import { createBodyOutfit } from './preview/body-outfit.js';
import { createSkinLighting } from './preview/skin-lighting.js';
import { createFacialProfile } from './preview/facial-profile.js';
import { styleFace } from './preview/portrait-face.js';
import { shapePortrait } from './preview/home-portrait.js';
import { facialFixture } from './tools/facial-fixture.mjs';

function add(model, name, geometry = new T.BoxGeometry()) {
  const mesh = new T.SkinnedMesh(geometry, new T.MeshStandardMaterial({ name }));
  model.add(mesh);
  return mesh;
}

function shaderFor(material) {
  const shader = { ...T.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  return shader;
}

function checkSurface(material) {
  const shader = shaderFor(material);
  assert.match(shader.vertexShader, /skinRestMM = position/);
  assert.equal(shader.fragmentShader.split('float skinRoughDelta;').length, 2);
  assert.match(shader.fragmentShader, /roughnessFactor \+ skinRoughDelta/);
  assert.match(shader.fragmentShader, /skinSpot\(posMM/);
  return shader;
}

test('male contour and brows preserve the combined rig and live creases', () => {
  const model = facialFixture('combined-lab');
  const profile = createFacialProfile(model);
  const { mesh } = profile.records[0];
  mesh.material = new T.MeshStandardMaterial({ name: 'Skin' });
  profile.bindSkin();
  const brows = add(model, 'eyebrows');
  const eyes = add(model, 'Eyes');
  const original = eyes.material.onBeforeCompile;
  const positions = mesh.geometry.attributes.position.array.slice();
  enhanceSkin(model);
  const version = mesh.material.version;
  enhanceSkin(model);
  assert.equal(mesh.material.version, version);
  const shader = checkSurface(mesh.material);
  assert.ok(shader.uniforms.faceDrive);
  assert.ok(Math.abs(shader.uniforms.skinOriginMM.value.y - 1573) < 1);
  assert.match(shader.fragmentShader, /float beard/);
  assert.match(shaderFor(brows.material).fragmentShader, /diffuseColor.a \+=/);
  assert.equal(eyes.material.onBeforeCompile, original);
  assert.deepEqual(mesh.geometry.attributes.position.array, positions);
});

test('eye reflections install once and preserve the eye material hook',async()=>{
  const {enhanceEyes}=await import('./preview/skin-detail.js');
  const model=new T.Group(),eyes=add(model,'Eyes');
  eyes.material.onBeforeCompile=s=>{s.uniforms.existing={value:1};};
  enhanceEyes(model);
  const hook=eyes.material.onBeforeCompile;
  enhanceEyes(model);
  assert.equal(eyes.material.onBeforeCompile,hook);
  const shader={uniforms:{},fragmentShader:'#include <emissivemap_fragment>'};
  hook(shader);
  assert.equal(shader.uniforms.existing.value,1);
  assert.match(shader.fragmentShader,/keyGlint/);
});

test('body detail survives outfit toggles and leaves garment materials alone', () => {
  const model = new T.Group();
  const body = add(model, 'CombinedBodySkin');
  for (const piece of ['TrainingTop', 'TrainingShorts']) {
    add(model, piece + '_Fabric');
    add(model, piece + '_CoveredBody');
  }
  const outfit = createBodyOutfit(model);
  const shaderHook = outfit.garments[0].material.onBeforeCompile;
  enhanceSkin(model);
  const shader = checkSurface(body.material);
  assert.doesNotMatch(shader.fragmentShader, /float beard/);
  assert.match(shader.fragmentShader, /float freckles[\s\S]*mwJacket\(mp/);
  outfit.setVisible(true);
  assert.equal(shader.uniforms.mwBottom.value, 1);
  outfit.setVisible(false);
  assert.equal(shader.uniforms.mwBottom.value, 0);
  for (const material of outfit.covered) checkSurface(material);
  assert.equal(outfit.garments[0].material.onBeforeCompile, shaderHook);
});

test('female portrait retains lighting, makeup and wardrobe discovery keys', () => {
  const model = new T.Group();
  const skin = add(model, 'Female skin');
  const suit = add(model, 'Opaque diagnostic suit surface');
  for (const side of ['L', 'R']) {
    const eye = new T.BoxGeometry(.03051, .03, .024);
    eye.translate(side === 'L' ? .03 : -.03, 1.559, .12);
    add(model, 'Eye texture', eye).name = 'Female_Eye_' + side;
  }
  const lighting = createSkinLighting(model);
  styleFace(model);
  shapePortrait(model, true);
  const suitHook = suit.material.onBeforeCompile;
  enhanceSkin(model);
  const shader = checkSurface(skin.material);
  lighting.setStrength(.4);
  assert.equal(shader.uniforms.skinDiffuseStrength.value, .4);
  assert.match(shader.fragmentShader, /portraitFreckles/);
  assert.match(shader.fragmentShader, /float sun/);
  assert.doesNotMatch(shader.fragmentShader, /float beard/);
  assert.match(skin.material.customProgramCacheKey(), /-navy$/);
  assert.match(suit.material.customProgramCacheKey(), /-navy-suit$/);
  assert.equal(suit.material.onBeforeCompile, suitHook);
});
