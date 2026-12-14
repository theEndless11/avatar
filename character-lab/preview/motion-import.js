import * as THREE from './vendor/three.module.js';

export const motionImportLimit = 20 * 1024 * 1024;

export function captureMotionRig(model) {
  model.updateMatrixWorld(true);
  const rig = new Map();
  model.traverse(node => {
    if (!node.isBone) return;
    if (!node.name || rig.has(node.name) || THREE.PropertyBinding.sanitizeNodeName(node.name) !== node.name) {
      throw new Error('Motion import requires unique, binding-safe bone names');
    }
    rig.set(node.name, {
      name: node.name, local: node.matrix.clone(), world: node.matrixWorld.clone(),
      parent: node.parent?.isBone ? node.parent.name : null,
    });
  });
  return rig;
}

export function importMotionGLB(buffer, rig, prefix) {
  const reject = message => { throw new Error(message); };
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 20 || buffer.byteLength > motionImportLimit) {
    reject('Use a GLB file smaller than 20 MiB');
  }
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== buffer.byteLength) reject('Invalid GLB 2 header');
  let document, binary;
  for (let offset = 12; offset < buffer.byteLength;) {
    if (offset + 8 > buffer.byteLength) reject('Truncated GLB chunk');
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    offset += 8;
    if (length % 4 || offset + length > buffer.byteLength) reject('Invalid GLB chunk length');
    if (type === 0x4e4f534a && !document && offset === 20) {
      document = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, offset, length)));
    } else if (type === 0x004e4942 && document && !binary) {
      binary = new DataView(buffer, offset, length);
    } else reject('Unsupported GLB chunk');
    offset += length;
  }
  if (!document || !binary || document.asset?.version !== '2.0' || document.extensionsRequired?.length) {
    reject('An embedded, uncompressed GLB 2 motion file is required');
  }
  if (document.buffers?.length !== 1 || document.buffers[0].uri ||
      !Number.isInteger(document.buffers[0].byteLength) || document.buffers[0].byteLength > binary.byteLength) {
    reject('Only one embedded animation buffer is supported');
  }
  const nodes = document.nodes ?? [];
  if (nodes.length > 1024) reject('Too many skeleton nodes');
  const parents = new Map();
  nodes.forEach((node, index) => {
    for (const child of node.children ?? []) {
      if (!Number.isInteger(child) || !nodes[child] || parents.has(child)) reject('Invalid skeleton hierarchy');
      parents.set(child, index);
    }
  });
  const local = nodes.map(node => {
    const matrix = node.matrix ? new THREE.Matrix4().fromArray(node.matrix) : new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(node.translation ?? [0, 0, 0]),
      new THREE.Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
      new THREE.Vector3().fromArray(node.scale ?? [1, 1, 1]));
    if (matrix.elements.length !== 16 || !matrix.elements.every(Number.isFinite)) reject('Invalid rest transform');
    return matrix;
  });
  const world = new Map();
  function worldMatrix(index, visiting = new Set()) {
    if (visiting.has(index)) reject('Cyclic skeleton hierarchy');
    if (world.has(index)) return world.get(index);
    visiting.add(index);
    const matrix = parents.has(index)
      ? worldMatrix(parents.get(index), visiting).clone().multiply(local[index]) : local[index].clone();
    visiting.delete(index);
    world.set(index, matrix);
    return matrix;
  }
  const compatible = new Map();
  const close = (first, second) => first.elements.every((value, index) => Math.abs(value - second.elements[index]) < 1e-4);
  nodes.forEach((node, index) => {
    worldMatrix(index);
    const target = rig.get(node.name);
    if (!target) return;
    if (compatible.has(node.name)) reject('Duplicate source bone name');
    const parentName = nodes[parents.get(index)]?.name;
    if ((rig.has(parentName) ? parentName : null) !== target.parent ||
        !close(local[index], target.local) || !close(world.get(index), target.world)) {
      reject(`Rest pose or hierarchy mismatch: ${node.name}; retarget this motion first`);
    }
    compatible.set(node.name, target);
  });
  function readAccessor(index, type, width) {
    const accessor = document.accessors?.[index];
    const section = document.bufferViews?.[accessor?.bufferView];
    if (!accessor || !section || accessor.type !== type || accessor.componentType !== 5126 ||
        accessor.sparse || accessor.normalized || section.buffer !== 0 ||
        !Number.isInteger(accessor.count) || accessor.count < 1 || accessor.count > 100000) reject('Unsupported animation accessor');
    const stride = section.byteStride ?? width * 4;
    const start = section.byteOffset ?? 0;
    const relative = accessor.byteOffset ?? 0;
    if (![stride, start, relative, section.byteLength].every(value => Number.isInteger(value) && value >= 0) ||
        stride < width * 4 || stride % 4 || start % 4 || relative % 4 ||
        relative + (accessor.count - 1) * stride + width * 4 > section.byteLength ||
        start + section.byteLength > document.buffers[0].byteLength) reject('Animation data is out of bounds');
    const values = new Float32Array(accessor.count * width);
    for (let frame = 0; frame < accessor.count; frame++) {
      for (let component = 0; component < width; component++) {
        const value = binary.getFloat32(start + relative + frame * stride + component * 4, true);
        if (!Number.isFinite(value)) reject('Non-finite animation value');
        values[frame * width + component] = value;
      }
    }
    return values;
  }
  const animations = document.animations;
  if (!Array.isArray(animations) || !animations.length || animations.length > 16) reject('Import 1–16 clips at a time');
  return animations.map((animation, clipIndex) => {
    if (!animation.channels?.length || animation.channels.length > rig.size) reject('Invalid animation channels');
    const used = new Set();
    const tracks = animation.channels.map(channel => {
      const name = nodes[channel.target?.node]?.name;
      const target = compatible.get(name);
      const sampler = animation.samplers?.[channel.sampler];
      if (!target || ['Jaw', 'FaceAnchor'].includes(name) || used.has(name) || channel.target.path !== 'rotation' || !sampler ||
          (sampler.interpolation ?? 'LINEAR') !== 'LINEAR') {
        reject('Only unique, compatible bone rotations with LINEAR interpolation are supported');
      }
      used.add(name);
      const times = readAccessor(sampler.input, 'SCALAR', 1);
      const values = readAccessor(sampler.output, 'VEC4', 4);
      if (values.length !== times.length * 4 || times[0] !== 0 || times.at(-1) <= 0 || times.at(-1) > 120 ||
          times.some((time, index) => index > 0 && time <= times[index - 1])) reject('Clip times must increase from zero, up to 120 seconds');
      for (let index = 0; index < values.length; index += 4) {
        if (Math.abs(Math.hypot(...values.subarray(index, index + 4)) - 1) > 1e-3) reject('Non-unit rotation quaternion');
      }
      return new THREE.QuaternionKeyframeTrack(`${target.name}.quaternion`, times, values);
    });
    return new THREE.AnimationClip(`${prefix}: ${clipIndex + 1} ${String(animation.name ?? 'Motion').slice(0, 80)}`, -1, tracks);
  });
}
