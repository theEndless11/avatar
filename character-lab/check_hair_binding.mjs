import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from './preview/vendor/three.module.js';
import { measureHairBinding, styleHair } from './preview/hair.js';
import { createHairPresets } from './preview/hair-presets.js';
import { createPonytailMotion } from './preview/ponytail-motion.js';

// Load real joint hierarchy, inverse binds and rest vertices without image decoding.
function fixture(id) {
  const bytes = readFileSync(new URL('./output/' + id + '/female-lab.glb', import.meta.url));
  const length = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  function floats(index, width) {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5126);
    assert.equal(v.byteStride ?? width*4, width*4);
    const offset = bytes.byteOffset + 28 + length + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Float32Array(bytes.buffer, offset, width*a.count);
  }
  const model = new T.Group();
  const skin = doc.skins[0];
  const nodes = doc.nodes.map(node => {
    const obj = node.mesh == null ? new T.Bone() : new T.Group();
    obj.name = node.name;
    if (node.translation) obj.position.fromArray(node.translation);
    if (node.rotation) obj.quaternion.fromArray(node.rotation);
    if (node.scale) obj.scale.fromArray(node.scale);
    if (node.matrix) obj.applyMatrix4(new T.Matrix4().fromArray(node.matrix));
    return obj;
  });
  const ibm = floats(skin.inverseBindMatrices,16);
  const skeleton = new T.Skeleton(skin.joints.map(i => nodes[i]),
    skin.joints.map((_,i) => new T.Matrix4().fromArray(ibm,16*i)));
  doc.nodes.forEach((node,i) => {
    if (!['Female_Hair','Female_Brows'].includes(node.name)) return;
    const primitive = doc.meshes[node.mesh].primitives[0];
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(floats(primitive.attributes.POSITION,3),3));
    const mesh = new T.SkinnedMesh(geometry,new T.MeshStandardMaterial());
    T.Object3D.prototype.copy.call(mesh,nodes[i],false);
    mesh.bind(skeleton,new T.Matrix4());
    nodes[i] = mesh;
  });
  doc.nodes.forEach((node,i) => node.children?.forEach(j => nodes[i].add(nodes[j])));
  doc.scenes[doc.scene].nodes.forEach(i => model.add(nodes[i]));
  model.updateMatrixWorld(true);
  return model;
}

const V = T.Vector3;
for (const id of ['female-lab','identity-variant']) {
  const model = fixture(id);
  const cap = model.getObjectByName('Female_Hair');
  const b = measureHairBinding(model);
  assert.equal(b.supportSource,'rig');
  assert.equal(b.scalpSource,'cap+brows');
  for (const name of ['head','spine01']) {
    const rest = model.getObjectByName(name).getWorldPosition(new V());
    assert.ok(rest.distanceTo(name === 'head' ? b.head : b.chest) < .0002);
  }
  styleHair(model,true);
  const hair = model.getObjectByName('HoneyPonytail');
  assert.equal(hair.skeleton,cap.skeleton);
  assert.equal(cap.visible,false);
  const {position,skinWeight,skinIndex} = hair.geometry.attributes;
  const start = hair.geometry.userData.tailStart;
  const root = new V().fromBufferAttribute(position,start).lerp(new V().fromBufferAttribute(position,start+20),.5);
  // Previous cap and brow fit, in metres.
  const expected = id === 'female-lab' ? new V(0,1.536,-.056) : new V(0,1.57410,-.05355);
  assert.ok(root.distanceTo(expected) < .0001, root.toArray().join(','));
  let mixed = 0;
  for (let i=0;i<position.count;i++) {
    assert.equal(skinIndex.getX(i),b.headIndex);
    assert.equal(skinIndex.getY(i),b.chestIndex);
    const w = skinWeight.getY(i);
    assert.ok(Math.abs(w+skinWeight.getX(i)-1)<1e-6);
    if (i<start || position.getY(i)>=b.nape) assert.equal(w,0);
    else if (position.getY(i)<=b.shoulder) assert.equal(w,1);
    else if (w>0 && w<1) mixed++;
  }
  assert.ok(mixed>100);

  // Moving only the chest must affect support, without dragging the cap.
  const longer = fixture(id);
  const inverse = longer.getObjectByName('Female_Hair').skeleton.boneInverses[b.chestIndex];
  inverse.multiply(new T.Matrix4().makeTranslation(0,.045,0));
  styleHair(longer,true);
  const changed = longer.getObjectByName('HoneyPonytail').geometry.attributes;
  assert.deepEqual(changed.position.array,position.array);
  let reduced = 0;
  for (let i=start;i<position.count;i++) {
    if (changed.skinWeight.getY(i) < skinWeight.getY(i)-.05) reduced++;
  }
  assert.ok(reduced>100);

  const posed = fixture(id);
  posed.position.set(3,-2,1);
  posed.rotation.z=.42;
  posed.getObjectByName('head').rotation.y+=.5;
  posed.updateMatrixWorld(true);
  for (const name of ['Female_Hair','Female_Brows']) {
    const mesh = posed.getObjectByName(name);
    const matrix = new T.Matrix4().makeRotationZ(name === 'Female_Hair' ? .34 : -.2).setPosition(.2,.3,-.1);
    mesh.geometry.applyMatrix4(matrix.clone().invert());
    mesh.bind(mesh.skeleton,matrix);
  }
  styleHair(posed,true);
  const other = posed.getObjectByName('HoneyPonytail');
  const presets = createHairPresets(model), transformed = createHairPresets(posed);
  const motion = createPonytailMotion(posed);
  const shader = {uniforms:{},vertexShader:'#include <begin_vertex>'};
  other.material.onBeforeCompile(shader);
  for (const name of presets.names) {
    assert.ok(presets.set(name) && transformed.set(name));
    motion.update(1/60);
    assert.equal(shader.uniforms.tailAxis.value.length()===0,name==='Coiled bun');
    const p = other.geometry.attributes.position;
    for (let i=0;i<p.count;i++) {
      const actual = new V().fromBufferAttribute(p,i).applyMatrix4(other.bindMatrix);
      assert.ok(actual.distanceTo(new V().fromBufferAttribute(position,i)) < .0001,name+' '+i);
    }
  }
  const fallback = fixture(id);
  fallback.getObjectByName('Female_Brows').removeFromParent();
  const source = fallback.getObjectByName('Female_Hair');
  source.skeleton.boneInverses[b.chestIndex].identity();
  const estimate = measureHairBinding(fallback);
  assert.equal(estimate.supportSource,'cap');
  assert.equal(estimate.scalpSource,'cap');
  styleHair(fallback);
  assert.ok(fallback.getObjectByName('HoneyPonytail').geometry.attributes.position.array.every(Number.isFinite));
  console.log(id, 'bind space, weights, presets and fallback passed', {mixed});
}
