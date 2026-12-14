import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { createFaceRig, faceControls, facePoses } from './preview/face-rig.js';

for (const file of ['aster-human.glb', 'aster-android.glb']) {
  const bytes = fs.readFileSync(new URL(`./output/${file}`, import.meta.url));
  const jsonLength = bytes.readUInt32LE(12);
  const data = JSON.parse(bytes.subarray(20, 20 + jsonLength));
  const binaryStart = 28 + jsonLength;
  function attribute(accessorIndex) {
    const accessor = data.accessors[accessorIndex];
    const view = data.bufferViews[accessor.bufferView];
    const components = accessor.type === 'VEC3' ? 3 : 1;
    const readers = { 5126: ['readFloatLE', 4], 5123: ['readUInt16LE', 2], 5125: ['readUInt32LE', 4] };
    const [reader, size] = readers[accessor.componentType];
    const values = new Array(accessor.count * components).fill(0);
    for (let index = 0; view && index < accessor.count; index++) {
      const offset = binaryStart + (view.byteOffset || 0) + (accessor.byteOffset || 0) + index * (view.byteStride || size * components);
      for (let component = 0; component < components; component++) values[index * components + component] = bytes[reader](offset + size * component);
    }
    if (accessor.sparse) {
      const sparse = accessor.sparse;
      const indexView = data.bufferViews[sparse.indices.bufferView];
      const valueView = data.bufferViews[sparse.values.bufferView];
      const sparseReaders = { 5121: ['readUInt8', 1], 5123: ['readUInt16LE', 2], 5125: ['readUInt32LE', 4] };
      const [indexReader, indexSize] = sparseReaders[sparse.indices.componentType];
      for (let index = 0; index < sparse.count; index++) {
        const vertex = bytes[indexReader](binaryStart + (indexView.byteOffset || 0) + (sparse.indices.byteOffset || 0) + index * indexSize);
        const offset = binaryStart + (valueView.byteOffset || 0) + (sparse.values.byteOffset || 0) + index * components * size;
        for (let component = 0; component < components; component++) values[vertex * components + component] = bytes[reader](offset + component * size);
      }
    }
    return components === 3 ? new THREE.Float32BufferAttribute(values, 3) : values;
  }
  const model = new THREE.Group();
  for (const mesh of data.meshes.filter(mesh => /Aster_Bust|Eyebrows/.test(mesh.name))) {
    for (const primitive of mesh.primitives) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', attribute(primitive.attributes.POSITION));
      geometry.setAttribute('normal', attribute(primitive.attributes.NORMAL));
      if (primitive.indices !== undefined) geometry.setIndex(attribute(primitive.indices));
      geometry.morphTargetsRelative = true;
      for (const [index, target] of (primitive.targets ?? []).entries()) {
        geometry.morphAttributes.position ??= [];
        const morph = attribute(target.POSITION); morph.name = mesh.extras.targetNames[index];
        geometry.morphAttributes.position.push(morph);
      }
      const object = new THREE.Mesh(geometry); object.name = mesh.name; model.add(object);
    }
  }
  const originals = model.children.map(object => object.geometry.attributes.position.array.slice());
  const rig = createFaceRig(model);
  assert.equal(rig.targets.length, originals.length);
  for (const [index, object] of rig.targets.entries()) {
    assert.deepEqual(object.geometry.attributes.position.array, originals[index]);
    for (const name of Object.keys(faceControls)) {
      assert.ok(Number.isInteger(object.morphTargetDictionary[name]));
    }
    for (const morph of object.geometry.morphAttributes.position) assert.ok(morph.array.every(Number.isFinite));
    for (const morph of object.geometry.morphAttributes.normal) assert.ok(morph.array.every(Number.isFinite));
    const colors = object.geometry.attributes.color;
    if (colors) {
      for (let vertex = 0; vertex < colors.count; vertex++) {
        const position = object.geometry.attributes.position;
        if (Math.abs(position.getX(vertex)) > .032 || position.getY(vertex) > .41 || position.getY(vertex) < .375) {
          assert.equal(colors.getX(vertex), 1);
          assert.equal(colors.getY(vertex), 1);
          assert.equal(colors.getZ(vertex), 1);
        }
      }
    }
    if (object.name === 'Aster_Bust') assert.ok(Number.isInteger(object.morphTargetDictionary.Blink));
  }
  for (const pose of Object.values(facePoses)) { rig.set(pose); rig.update(); }
  assert.equal(rig.dentition.upper.children.length, 10);
  assert.equal(rig.dentition.lower.children.length, 10);
  assert.equal(rig.dentition.cavity.material.side, THREE.BackSide);
  rig.set({ jawOpen: 1 }); rig.update();
  assert.ok(rig.dentition.lower.rotation.x > 0);
  assert.equal(rig.dentition.lower.rotation.x, rig.dentition.lowerTissue.rotation.x);
  assert.equal(rig.dentition.tongue.parent, rig.dentition.lowerTissue);
  assert.equal(rig.dentition.upper.rotation.x, 0);
  rig.set({ jawOpen: 1, mouthClose: 1 }); rig.update();
  for (const target of rig.targets) assert.equal(target.morphTargetInfluences[target.morphTargetDictionary.jawOpen], 0);
  assert.equal(rig.dentition.lower.rotation.x, 0);
  rig.set({ jawOpen: NaN, smile: 4 });
  assert.equal(rig.weights.jawOpen, 0); assert.equal(rig.weights.smile, 1);
  rig.set({}); rig.update();
  assert.ok(Object.values(rig.weights).every(value => value === 0));
  console.log(`${file}: finite morphs, preserved base/Blink, closure priority and reset passed`);
}
