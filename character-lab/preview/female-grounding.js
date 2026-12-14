import * as THREE from './vendor/three.module.js';

export function createFemaleGrounding(model, carrier, { floor = -.006, margin = .002 } = {}) {
  if (model.parent !== carrier || carrier.position.lengthSq() > 0 || carrier.quaternion.angleTo(new THREE.Quaternion()) > 1e-8 || carrier.scale.distanceTo(new THREE.Vector3(1, 1, 1)) > 1e-8) {
    throw new Error('Grounding requires an identity carrier directly above the model');
  }
  if (!Number.isFinite(floor) || !Number.isFinite(margin) || margin < 0) throw new Error('Invalid floor settings');
  const samples = [];
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const indices = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    if (!indices || !weights) return;
    const footBones = new Set(mesh.skeleton.bones.flatMap((bone, index) => /^(foot|toe)/i.test(bone.name) ? [index] : []));
    const vertices = [];
    for (let vertex = 0; vertex < indices.count; vertex++) {
      let influence = 0;
      for (let component = 0; component < 4; component++) {
        if (footBones.has(indices.getComponent(vertex, component))) influence += weights.getComponent(vertex, component);
      }
      if (influence >= .5) vertices.push(vertex);
    }
    if (vertices.length) samples.push({ mesh, vertices });
  });
  if (!samples.length) throw new Error('No foot-weighted vertices for grounding');
  const point = new THREE.Vector3();
  function updateMatrices() {
    carrier.updateWorldMatrix(true, false);
    carrier.updateMatrixWorld(true);
  }
  let lift = 0;
  let state = { lift: 0, minimumHeight: null, clearance: null, sampledVertices: samples.reduce((count, sample) => count + sample.vertices.length, 0) };
  function reset() {
    lift = 0;
    carrier.position.y = 0;
    updateMatrices();
    state = { lift: 0, minimumHeight: null, clearance: null, sampledVertices: state.sampledVertices };
  }
  function update(delta) {
    if (!Number.isFinite(delta) || delta < 0) throw new Error('Invalid grounding delta');
    carrier.position.y = 0;
    updateMatrices();
    for (const skeleton of new Set(samples.map(sample => sample.mesh.skeleton))) skeleton.update();
    let minimum = Infinity;
    for (const { mesh, vertices } of samples) for (const vertex of vertices) {
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.y)) throw new Error('Non-finite foot geometry');
      minimum = Math.min(minimum, point.y);
    }
    const required = Math.max(0, floor + margin - minimum);
    lift = Math.max(required, lift * Math.exp(-delta / .12));
    carrier.position.y = lift;
    updateMatrices();
    state = { lift, minimumHeight: minimum + lift, clearance: minimum + lift - floor, sampledVertices: state.sampledVertices };
    return state;
  }
  return { update, reset, get state() { return { ...state }; } };
}
