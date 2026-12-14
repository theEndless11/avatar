import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import * as THREE from './preview/vendor/three.module.js';
import { shapePortrait } from './preview/home-portrait.js';
import { createSkinLighting } from './preview/skin-lighting.js';
import { styleFace } from './preview/portrait-face.js';
import { createOutfitPresets } from './preview/outfit-presets.js';
import { createLegwear } from './preview/legwear.js';

// Mirror the preview import map for the vendored loader.
const three = new URL('./preview/vendor/three.module.js', import.meta.url);
register('data:text/javascript,' + encodeURIComponent(`
  export function resolve(name, context, next) {
    return next(name === 'three' ? '${three}' : name, context);
  }
`));
const { GLTFLoader } = await import('./preview/vendor/GLTFLoader.js');

const bytes = readFileSync(new URL('./output/female-lab/female-lab.glb', import.meta.url));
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
styleFace(scene);
shapePortrait(scene);
const wardrobe = createOutfitPresets(scene);
assert.equal(wardrobe.names.length,3);
const foot = scene.getObjectByName('footL');
foot.name = 'missing';
assert.deepEqual(createLegwear(scene).names, []);
foot.name = 'footL';
const legs = createLegwear(scene);
assert.equal(createLegwear(scene),legs);
assert.equal(legs.names.length,3);
const boots = body.children.filter(m => m.isSkinnedMesh);
assert.equal(boots.length,2);

function shaderFor(mesh) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  assert.equal(shader.vertexShader.split('tailorPoint = tp;').length,2);
  assert.ok(shader.vertexShader.indexOf('tailorPoint = tp;') < shader.vertexShader.indexOf('#include <skinning_vertex>'));
  assert.match(shader.fragmentShader,/skinDiffuseStrength/);
  assert.match(shader.fragmentShader,/portraitFreckles/);
  assert.match(shader.fragmentShader,/if \(ty < .072\) discard/);
  assert.ok(shader.fragmentShader.indexOf('outgoingLight = mix(shoeColor') >
    shader.fragmentShader.lastIndexOf('outgoingLight = mix(outgoingLight'));
  return shader.uniforms;
}
const live = shaderFor(body);
const initial = live.trouserColor.value.getHex();
const colors = new Set(), widths = new Set(), shoes = new Set();
for (const name of legs.names) {
  legs.set(name);
  legs.set('unknown');
  colors.add(live.trouserColor.value.getHex());
  widths.add(live.hemWidth.value);
  shoes.add(boots[0].material[2].color.getHex());
  for (const top of wardrobe.names) {
    wardrobe.set(top);
    for (const mesh of [body,suit]) {
      const uniforms = shaderFor(mesh);
      assert.equal(uniforms.trouserColor,live.trouserColor);
      assert.equal(uniforms.shoeColor.value,boots[1].material[2].color);
    }
  }
}
for (const set of [colors,widths,shoes]) assert.equal(set.size,legs.names.length);
legs.set(legs.names[0]);
assert.equal(live.trouserColor.value.getHex(),initial);

const rig = body.skeleton;
// Check the bind-space cut against the actual asset. Only hands/arms
// should be outside the cloth mask at waist height.
for (const mesh of [body,suit]) {
  const p = mesh.geometry.attributes.position;
  for (let i=0;i<p.count;i++) {
    if (p.getY(i)>=1.016) continue;
    const x = Math.abs(p.getX(i));
    assert.ok(x<.26 || (mesh===body && x>.39 && p.getY(i)>.56));
  }
}
for (const boot of boots) {
  assert.equal(boot.skeleton,rig);
  const g = boot.geometry;
  assert.ok(g.attributes.position.array.every(Number.isFinite));
  assert.equal(g.groups.reduce((n,group) => n+group.count,0),g.index.count);
  g.computeBoundingBox();
  assert.equal(g.boundingBox.min.y,0);
  assert.ok(g.boundingBox.max.y > .12);
  assert.ok(g.boundingBox.max.z > .21);
  const side = Math.sign(g.boundingBox.min.x);
  const skin = body.geometry.attributes.position;
  for (let i=0;i<skin.count;i++) {
    if (skin.getY(i)>=.072 || side*skin.getX(i)<=0) continue;
    assert.ok(g.boundingBox.containsPoint(new THREE.Vector3().fromBufferAttribute(skin,i)));
  }
  for (const group of g.groups.slice(-2)) {
    const [a,b,c] = [0,1,2].map(i => new THREE.Vector3().fromBufferAttribute(
      g.attributes.position,g.index.getX(group.start+i)));
    const normal = THREE.Triangle.getNormal(a,b,c,new THREE.Vector3());
    assert.ok(group.materialIndex === 0 ? normal.y < -.99 : normal.y > .99);
  }
}

// Rotate about the world lateral axis, independent of the rig's bone roll.
const rest = rig.bones.map(b => b.quaternion.clone());
const lateral = new THREE.Vector3(1,0,0);
function bend(name,degrees) {
  const bone = scene.getObjectByName(name);
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const axis = lateral.clone().applyQuaternion(parent.invert());
  bone.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis,degrees*Math.PI/180));
}
for (const [hip,knee,ankle] of [[0,0,0],[-90,90,0],[-32,16,14],[24,46,-22]]) {
  rig.bones.forEach((bone,i) => bone.quaternion.copy(rest[i]));
  for (const side of ['L','R']) {
    bend('upperleg01'+side,hip);
    bend('lowerleg01'+side,knee);
    bend('foot'+side,ankle);
  }
  scene.updateMatrixWorld(true);
  rig.update();
  for (const boot of boots) {
    const p = boot.geometry.attributes.position;
    const footName = boot.name.endsWith('L') ? 'footL' : 'footR';
    const joint = rig.bones.findIndex(b => b.name === footName);
    const expected = rig.bones[joint].matrixWorld.clone().multiply(rig.boneInverses[joint]).multiply(body.bindMatrix);
    const ankleWorld = new THREE.Vector3().setFromMatrixPosition(rig.bones[joint].matrixWorld);
    const ankleLocal = ankleWorld.applyMatrix4(expected.clone().invert());
    assert.ok(ankleLocal.y > .06 && ankleLocal.y < .08);
    assert.ok(boot.geometry.boundingBox.max.y - ankleLocal.y > .05);
    for (let i=0;i<p.count;i++) {
      const actual = boot.getVertexPosition(i,new THREE.Vector3()).applyMatrix4(boot.matrixWorld);
      const target = new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(expected);
      assert.ok(actual.distanceTo(target)<1e-6,footName+' drift');
    }
  }
}
console.log('Main avatar legwear passed: all outfit combinations, default, sole winding and foot tracking in four poses.');
