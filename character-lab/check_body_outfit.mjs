import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createBodyOutfit } from './preview/body-outfit.js';

const model = new THREE.Group();
for (const name of ['TrainingTop', 'TrainingShorts']) {
  const material = new THREE.MeshStandardMaterial(); material.name = name + '_Fabric';
  model.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
  const covered = new THREE.MeshStandardMaterial(); covered.name = name + '_CoveredBody';
  model.add(new THREE.Mesh(new THREE.BufferGeometry(), covered));
}
const outfit = createBodyOutfit(model);
assert.ok(outfit.garments.every(garment => !garment.visible));
assert.ok(outfit.covered.every(material => material.visible));
outfit.setVisible(true);
assert.ok(outfit.garments.every(garment => garment.visible));
assert.ok(outfit.covered.every(material => !material.visible));
outfit.setVisible(false);
assert.ok(outfit.covered.every(material => material.visible));
assert.throws(() => createBodyOutfit(new THREE.Group()));
outfit.setPieceVisible('TrainingTop', true);
assert.ok(outfit.pieces.TrainingTop.garments.every(garment => garment.visible));
assert.ok(outfit.pieces.TrainingShorts.garments.every(garment => !garment.visible));
assert.ok(outfit.pieces.TrainingTop.covered.every(material => !material.visible));
assert.ok(outfit.pieces.TrainingShorts.covered.every(material => material.visible));
outfit.setPieceVisible('TrainingTop', false);
assert.ok(outfit.covered.every(material => material.visible));
assert.throws(() => outfit.setPieceVisible('missing', true));
console.log('Body outfit: independent toggle, covered-surface restoration and missing-asset handling pass.');

assert.deepEqual(outfit.styles, ['Training']);
assert.throws(() => outfit.setStyle('Mayfair navy'), /Unknown outfit/);

// Use the exported primitive/material assignments without loading textures or a renderer.
const bytes = readFileSync(new URL('./output/combined-lab/combined-lab.glb', import.meta.url));
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
const combined = new THREE.Group();
const materials = gltf.materials.map(({name}) => new THREE.MeshStandardMaterial({name}));
for (const mesh of gltf.meshes) {
  for (const {material} of mesh.primitives) {
    combined.add(new THREE.SkinnedMesh(new THREE.BufferGeometry(), materials[material]));
  }
}
const find = name => materials.find(m => m.name === name);
const skin = find('CombinedBodySkin'), face = find('Skin');
const top = find('TrainingTop_Fabric'), shorts = find('TrainingShorts_Fabric');
const faceHook = face.onBeforeCompile;
const renderer = {};
let calls = 0;
skin.customProgramCacheKey = () => 'skin-detail';
skin.onBeforeCompile = function(shader, r) {
  assert.equal(this, skin);
  assert.equal(r, renderer);
  calls++;
  shader.uniforms.skinDetail = {value: .7};
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '$&\n// skin hook');
};
combined.add(new THREE.Mesh(new THREE.BufferGeometry(), [skin, face]));
const topMesh=combined.children.find(m=>m.material===top);
const bones=gltf.skins[0].joints.map(i=>Object.assign(new THREE.Bone(),{name:gltf.nodes[i].name}));
topMesh.bind(new THREE.Skeleton(bones));
const male = createBodyOutfit(combined);
assert.equal(face.onBeforeCompile, faceHook);
assert.equal(male.style, 'Training');
assert.equal(male.styles.length, 7);
assert.ok(male.garments.every(m => !m.visible));
assert.match(skin.customProgramCacheKey(), /^skin-detail-male-wardrobe/);
const shaders = [skin,top,shorts].map(material => {
  const shader = {...THREE.ShaderLib.standard, uniforms: {}};
  material.onBeforeCompile(shader, renderer);
  assert.ok(shader.vertexShader.indexOf('mwPoint = position') < shader.vertexShader.indexOf('#include <skinning_vertex>'));
  assert.ok(shader.fragmentShader.includes('#include <lights_physical_fragment>'));
  assert.ok(shader.fragmentShader.includes('roughnessFactor = pants'));
  assert.ok(!shader.fragmentShader.includes('undefined'));
  return shader;
});
assert.equal(calls, 1);
assert.equal(shaders[0].uniforms.skinDetail.value, .7);
assert.ok(shaders[0].fragmentShader.includes('// skin hook'));
const u = shaders[0].uniforms;
const original = shorts.color.clone();
const keys = materials.map(m => m.customProgramCacheKey());
const palettes = new Set();
for (const [index,name] of male.styles.entries()) {
  male.setStyle(name);
  const attached=topMesh.children.filter(child=>child.name==='Folded collar');
  assert.equal(attached.length,index?1:0);
  if(index){
    const collar=attached[0];
    assert.equal(collar.skeleton,topMesh.skeleton);
    const {position,skinWeight,skinIndex}=collar.geometry.attributes;
    assert.ok(position.count>400);
    for(let i=0;i<position.count;i++){
      const w=new THREE.Vector4().fromBufferAttribute(skinWeight,i).toArray();
      assert.ok(w.every(v=>v>=0)&&Math.abs(w.reduce((a,b)=>a+b)-1)<1e-5);
      assert.ok(new THREE.Vector4().fromBufferAttribute(skinIndex,i).toArray().every(k=>k<bones.length));
      assert.ok(position.getY(i)>1.37&&position.getY(i)<1.52);
    }
  }
  assert.equal(male.style, name);
  assert.equal(u.mwStyle.value, index);
  assert.ok(shaders.every(s => s.uniforms.mwStyle === u.mwStyle));
  assert.ok(male.garments.every(m => m.visible));
  assert.ok(male.covered.every(m => !m.visible));
  palettes.add(u.mwCoat.value.getHex());
  male.setPieceVisible('TrainingTop', false);
  assert.equal(topMesh.visible,false);
  assert.deepEqual([u.mwTop.value,u.mwBottom.value], [0,1]);
  male.setPieceVisible('TrainingTop', true);
  male.setPieceVisible('TrainingShorts', false);
  assert.deepEqual([u.mwTop.value,u.mwBottom.value], [1,0]);
  male.setVisible(false);
  assert.deepEqual([u.mwTop.value,u.mwBottom.value], [0,0]);
  assert.ok(male.covered.every(m => m.visible));
}
assert.equal(palettes.size, male.styles.length);
assert.throws(() => male.setStyle('missing'), /Unknown outfit/);
assert.equal(male.style, male.styles.at(-1));
male.setStyle('Training');
assert.ok(shorts.color.equals(original) && u.mwPants.value.equals(original));
assert.deepEqual(materials.map(m => m.customProgramCacheKey()), keys);
console.log('Combined male wardrobe passed:', male.styles.join(', '));

