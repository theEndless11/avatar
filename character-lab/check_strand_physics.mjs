import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from './preview/vendor/three.module.js';
import { styleHair } from './preview/hair.js';
import { createHairPresets } from './preview/hair-presets.js';
import { createPonytailMotion } from './preview/ponytail-motion.js';
import { createStrandPhysics } from './preview/strand-physics.js';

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
const model = fixture('female-lab');
styleHair(model, true);
const motion = createPonytailMotion(model);
const presets = createHairPresets(model);
const hair = model.getObjectByName('HoneyPonytail');
const {geometry} = hair;
const {tailCurves, tailStart, tailFrame, headIndex} = geometry.userData;
const head = hair.skeleton.bones[headIndex];
const {position, strandOffset} = geometry.attributes;
const inverse = new T.Matrix4().fromArray(tailFrame).invert();
const linear = new T.Matrix3().setFromMatrix4(inverse);
const offset = i => new V().fromBufferAttribute(strandOffset, i).applyMatrix3(linear);
const still = () => assert.ok(strandOffset.array.every(x => x === 0));
const shader = {uniforms: {}, vertexShader: '#include <begin_vertex>'};
hair.material.onBeforeCompile(shader);
assert.match(shader.vertexShader, /transformed \+= strandOffset/);
assert.equal(tailCurves.length, 37);

function inspect() {
  assert.ok(strandOffset.array.subarray(0, tailStart * 3).every(x => x === 0));
  const tips = new Set();
  for (const {first, stride, steps} of tailCurves) {
    assert.equal(offset(first).length(), 0);
    let previous, moved;
    for (let row = 0; ; row = Math.min(steps, row + 4)) {
      const base = first + row * stride;
      const d = offset(base);
      assert.ok(d.length() < 80);
      const p = new V();
      for (let i = 0; i < stride - 1; i++) p.add(new V().fromBufferAttribute(position, base+i));
      p.divideScalar(stride-1).applyMatrix4(inverse);
      assert.deepEqual(offset(base+stride-1), d);
      const q = p.clone().add(d);
      if (previous) assert.ok(Math.abs(p.distanceTo(previous) - q.distanceTo(moved)) < .0001);
      previous = p;
      moved = q;
      if (row === steps) {
        assert.ok(d.length() > .01);
        tips.add(d.toArray().map(x => x.toFixed(3)).join(','));
        break;
      }
    }
  }
  assert.equal(tips.size, tailCurves.length);
}

const dt = 1/60;
for (const name of [presets.names[0], presets.names[2]]) {
  presets.set(name);
  still();
  const rest = position.array.slice();
  motion.update(dt);
  head.rotateY(.23);
  motion.update(dt);
  inspect();
  const tip = tailStart + 64*41;
  const before = offset(tip);
  motion.update(dt);
  assert.ok(offset(tip).distanceTo(before) > .01);
  for (let i = 0; i < 240; i++) motion.update(dt);
  still();
  const start = performance.now();
  for (let i = 0; i < 180; i++) {
    head.rotateX(.04 * Math.cos(i/5));
    motion.update(dt);
  }
  console.log(name, ((performance.now()-start)/180).toFixed(3), 'ms/update');
  inspect();
  assert.deepEqual(position.array, rest);
  motion.update(.5);
  still();
  motion.update(dt);
  model.position.x += .01;
  motion.update(dt);
  inspect();
  presets.set('Coiled bun');
  still();
  head.rotateY(-.23);
  motion.update(dt);
  still();
}
presets.set('Original ponytail');
motion.update(dt);
head.rotateY(.1);
motion.update(dt);
inspect();
motion.reset();
still();

// A single segment tangent to the scalp proxy. Inward motion should be
// blocked, while the same input reversed should swing the tip freely.
function probe(speed, fps) {
  const g = new T.BufferGeometry();
  g.userData = {tailStart: 0, tailFrame: new T.Matrix4().toArray(),
    tailCurves: [{first: 0, stride: 2, steps: 4, loose: false}]};
  const positions = [];
  for (let i = 0; i <= 4; i++) {
    const y = 80 - 10*i;
    positions.push(104,y,103,104,y,103);
  }
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  const physics = createStrandPhysics(g);
  for (let i = 0; i < fps/5; i++) physics.update(1/fps, new V(), new V(speed,0,0));
  return g.attributes.strandOffset.getX(8);
}
assert.equal(probe(100, 60), 0);
const swing = probe(-100, 60);
assert.ok(swing > 1 && swing <= 40*.055);
for (const fps of [30, 120]) assert.ok(Math.abs(swing - probe(-100, fps)) < 1e-5);
