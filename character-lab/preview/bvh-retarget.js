import * as THREE from './vendor/three.module.js';

export function parseBVH(text) {
  if (typeof text !== 'string' || text.length > 20 * 1024 * 1024) throw new Error('BVH exceeds 20 MiB');
  const tokens = text.match(/[^\s{}]+|[{}]/g) ?? [];
  let cursor = 0;
  let channelCount = 0;
  const joints = [];
  const names = new Set();
  function expect(value) {
    if (tokens[cursor++] !== value) throw new Error(`Expected BVH token: ${value}`);
  }
  function number() {
    const token = tokens[cursor++];
    const value = Number(token);
    if (!token || !Number.isFinite(value)) throw new Error('Invalid BVH number');
    return value;
  }
  function joint(parent, depth = 0) {
    if (depth > 128 || joints.length >= 512) throw new Error('BVH hierarchy is too large');
    const name = tokens[cursor++];
    if (!name || names.has(name)) throw new Error('BVH joint names must be unique');
    names.add(name);
    expect('{'); expect('OFFSET');
    const offset = [number(), number(), number()];
    expect('CHANNELS');
    const count = number();
    if (![3, 6].includes(count)) throw new Error('Expected 3 or 6 BVH channels');
    const channels = tokens.slice(cursor, cursor + count);
    cursor += count;
    if (new Set(channels).size !== count || channels.some(channel => !/^[XYZ](position|rotation)$/.test(channel)) ||
        ['Xrotation', 'Yrotation', 'Zrotation'].some(channel => !channels.includes(channel))) throw new Error('Invalid BVH channels');
    const index = joints.length;
    joints.push({ name, parent, offset, channels, channelOffset: channelCount });
    channelCount += count;
    while (tokens[cursor] !== '}') {
      if (tokens[cursor] === 'JOINT') { cursor++; joint(index, depth + 1); }
      else if (tokens[cursor] === 'End') {
        expect('End'); expect('Site'); expect('{'); expect('OFFSET');
        number(); number(); number(); expect('}');
      } else throw new Error('Invalid BVH hierarchy');
    }
    expect('}');
  }
  expect('HIERARCHY'); expect('ROOT'); joint(null);
  expect('MOTION'); expect('Frames:');
  const frameCount = number();
  expect('Frame'); expect('Time:');
  const frameTime = number();
  if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > 30000 || frameTime <= 0 ||
      (frameCount - 1) * frameTime > 120 || tokens.length - cursor !== frameCount * channelCount) {
    throw new Error('Invalid BVH frame count, timing or channel data');
  }
  const values = new Float64Array(frameCount * channelCount);
  for (let index = 0; index < values.length; index++) values[index] = number();
  return { joints, values, frameCount, frameTime, channelCount };
}

export function sampleBVHRotations(source, frame) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= source.frameCount) throw new Error('Invalid BVH frame');
  const axes = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
  const world = [];
  for (const joint of source.joints) {
    const local = new THREE.Quaternion();
    joint.channels.forEach((channel, index) => {
      if (channel.endsWith('rotation')) local.multiply(new THREE.Quaternion().setFromAxisAngle(
        axes[channel[0]], source.values[frame * source.channelCount + joint.channelOffset + index] * Math.PI / 180));
    });
    world.push(joint.parent === null ? local : world[joint.parent].clone().multiply(local));
  }
  return world;
}

export function createMotionSkeleton(gltf) {
  const joints = new Set(gltf.skins?.[0]?.joints);
  if (!joints.size) throw new Error('Target GLB needs a skeleton');
  const nodes = gltf.nodes.map((node, index) => {
    const object = new THREE.Object3D();
    object.name = node.name ?? '';
    object.isBone = joints.has(index);
    if (node.matrix) new THREE.Matrix4().fromArray(node.matrix).decompose(object.position, object.quaternion, object.scale);
    else {
      object.position.fromArray(node.translation ?? [0, 0, 0]);
      object.quaternion.fromArray(node.rotation ?? [0, 0, 0, 1]);
      object.scale.fromArray(node.scale ?? [1, 1, 1]);
    }
    return object;
  });
  gltf.nodes.forEach((node, index) => {
    for (const child of node.children ?? []) nodes[index].add(nodes[child]);
  });
  const root = new THREE.Group();
  for (const node of nodes) if (!node.parent) root.add(node);
  root.updateMatrixWorld(true);
  return { root, nodes };
}

export function retargetUpperBody(source, gltf, config) {
  const { root, nodes } = createMotionSkeleton(gltf);
  const sourceByName = new Map(source.joints.map((joint, index) => [joint.name, index]));
  const targetByName = new Map(nodes.map((node, index) => [node.name, index]));
  const reference = sourceByName.get(config.referenceJoint);
  const alignment = new THREE.Quaternion().fromArray(config.sourceToTarget ?? [0, 0, 0, 1]);
  if (reference === undefined || !alignment.toArray().every(Number.isFinite) || Math.abs(alignment.length() - 1) > 1e-6) {
    throw new Error('Invalid source reference joint or coordinate alignment');
  }
  const allowed = new Set(['Spine', 'Chest', 'Neck', 'Head', 'Clavicle_l', 'Clavicle_r', 'UpperArm_l', 'UpperArm_r', 'Forearm_l', 'Forearm_r', 'Hand_l', 'Hand_r']);
  if (config.fullBody) for (const name of ['Hips', 'Thigh_l', 'Thigh_r', 'Shin_l', 'Shin_r', 'Foot_l', 'Foot_r']) allowed.add(name);
  const mappings = Object.entries(config.bones ?? {}).map(([target, sourceName]) => {
    if (!allowed.has(target) || !targetByName.has(target) || !sourceByName.has(sourceName)) throw new Error(`Unsupported bone mapping: ${target} -> ${sourceName}`);
    const sourceIndex = sourceByName.get(sourceName);
    let ancestor = source.joints[sourceIndex].parent;
    while (ancestor !== null && ancestor !== reference) ancestor = source.joints[ancestor].parent;
    if (ancestor !== reference && !(config.fullBody && target === 'Hips' && sourceIndex === reference)) throw new Error('Mapped joints must descend from the reference joint');
    return { target, targetIndex: targetByName.get(target), sourceIndex };
  });
  if (!mappings.length || new Set(mappings.map(mapping => mapping.sourceIndex)).size !== mappings.length) throw new Error('Mapping must be nonempty and one-to-one');
  const firstMotionFrame = config.firstMotionFrame ?? 0;
  const lastMotionFrame = config.lastMotionFrame ?? source.frameCount - 1;
  const restFrame = config.sourceRestFrame ?? null;
  if (!Number.isInteger(firstMotionFrame) || !Number.isInteger(lastMotionFrame) || firstMotionFrame < 0 ||
      lastMotionFrame >= source.frameCount || firstMotionFrame >= lastMotionFrame ||
      (restFrame !== null && (!Number.isInteger(restFrame) || restFrame < 0 || restFrame >= source.frameCount))) {
    throw new Error('Invalid source calibration or playback frame range');
  }
  const sourceRest = restFrame === null ? source.joints.map(() => new THREE.Quaternion()) : sampleBVHRotations(source, restFrame);
  const inverseRestReference = config.fullBody ? new THREE.Quaternion() : sourceRest[reference].clone().invert();
  const sourceRelativeRest = sourceRest.map(rotation => inverseRestReference.clone().multiply(rotation));
  const targetRest = nodes.map(node => node.getWorldQuaternion(new THREE.Quaternion()));
  const directionCorrections = new Map();
  const mappingByName = new Map(mappings.map(mapping => [mapping.target, mapping]));
  for (const [parentName, childName] of Object.entries(config.directionPairs ?? {})) {
    const parent = mappingByName.get(parentName);
    const child = mappingByName.get(childName);
    if (!parent || !child || nodes[child.targetIndex].parent !== nodes[parent.targetIndex] ||
        source.joints[child.sourceIndex].parent !== parent.sourceIndex) throw new Error(`Direction alignment needs directly mapped parent/child bones: ${parentName}`);
    const targetDirection = nodes[child.targetIndex].getWorldPosition(new THREE.Vector3())
      .sub(nodes[parent.targetIndex].getWorldPosition(new THREE.Vector3()));
    const sourceDirection = new THREE.Vector3().fromArray(source.joints[child.sourceIndex].offset)
      .applyQuaternion(sourceRelativeRest[parent.sourceIndex]).applyQuaternion(alignment);
    if (targetDirection.length() < 1e-6 || sourceDirection.length() < 1e-6) throw new Error('Cannot align a zero-length bone');
    directionCorrections.set(parent.targetIndex, new THREE.Quaternion().setFromUnitVectors(targetDirection.normalize(), sourceDirection.normalize()));
  }
  for (const [childName, parentName] of Object.entries(config.inheritRestAlignment ?? {})) {
    const child = mappingByName.get(childName);
    const parent = mappingByName.get(parentName);
    if (!child || !parent || nodes[child.targetIndex].parent !== nodes[parent.targetIndex] ||
        source.joints[child.sourceIndex].parent !== parent.sourceIndex ||
        !directionCorrections.has(parent.targetIndex) || directionCorrections.has(child.targetIndex)) {
      throw new Error(`Inherited alignment needs an aligned direct parent and an unaligned child: ${childName}`);
    }
    directionCorrections.set(child.targetIndex, directionCorrections.get(parent.targetIndex).clone());
  }
  const localRest = nodes.map(node => node.quaternion.clone());
  const mapped = new Map(mappings.map(mapping => [nodes[mapping.targetIndex], mapping]));
  const fps = config.fps ?? 30;
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) throw new Error('Output FPS must be 1–120');
  const smoothingSeconds = config.smoothingSeconds ?? 0;
  const maximumSpeed = config.maximumAngularSpeedDegrees ?? 720;
  if (!Number.isFinite(smoothingSeconds) || smoothingSeconds < 0 || smoothingSeconds > 1 ||
      !Number.isFinite(maximumSpeed) || maximumSpeed <= 0 || maximumSpeed > 1440) throw new Error('Invalid motion filter settings');
  const stride = Math.max(1, Math.round(1 / (source.frameTime * fps)));
  const frames = [];
  for (let frame = firstMotionFrame; frame <= lastMotionFrame; frame += stride) frames.push(frame);
  if (frames.at(-1) !== lastMotionFrame) frames.push(lastMotionFrame);
  const tracks = mappings.map(mapping => ({ ...mapping, values: [], previous: null, maximumStepRadians: 0,
    previousRaw: null, maximumRawStepRadians: 0, maximumRawSpeedRadians: 0, maximumRawSpeedFrame: null,
    limitedFrames: 0, maximumCorrectionRadians: 0 }));
  let previousFrame = frames[0];
  for (const frame of frames) {
    const deltaTime = (frame - previousFrame) * source.frameTime;
    const sourceWorld = sampleBVHRotations(source, frame);
    const inverseReference = config.fullBody ? new THREE.Quaternion() : sourceWorld[reference].clone().invert();
    nodes.forEach((node, index) => node.quaternion.copy(localRest[index]));
    root.traverse(node => {
      const mapping = mapped.get(node);
      if (mapping) {
        const delta = alignment.clone().multiply(inverseReference).multiply(sourceWorld[mapping.sourceIndex])
          .multiply(sourceRelativeRest[mapping.sourceIndex].clone().invert()).multiply(alignment.clone().invert());
        const desired = delta.multiply(directionCorrections.get(mapping.targetIndex) ?? new THREE.Quaternion())
          .multiply(targetRest[mapping.targetIndex]);
        const parentWorld = node.parent.getWorldQuaternion(new THREE.Quaternion());
        node.quaternion.copy(parentWorld.invert().multiply(desired).normalize());
      }
      node.updateWorldMatrix(false, false);
    });
    for (const track of tracks) {
      const rotation = nodes[track.targetIndex].quaternion.clone();
      const raw = rotation.clone();
      if (track.previous) {
        const rawStep = track.previousRaw.angleTo(raw);
        track.maximumRawStepRadians = Math.max(track.maximumRawStepRadians, rawStep);
        if (rawStep / deltaTime > track.maximumRawSpeedRadians) {
          track.maximumRawSpeedRadians = rawStep / deltaTime;
          track.maximumRawSpeedFrame = frame;
        }
        const angle = track.previous.angleTo(raw);
        const smoothing = smoothingSeconds ? 1 - Math.exp(-deltaTime / smoothingSeconds) : 1;
        const speedBound = maximumSpeed * Math.PI / 180 * deltaTime / Math.max(angle, 1e-12);
        const amount = Math.min(smoothing, speedBound, 1);
        if (speedBound < smoothing) track.limitedFrames++;
        rotation.copy(track.previous).slerp(raw, amount).normalize();
        track.maximumCorrectionRadians = Math.max(track.maximumCorrectionRadians, rotation.angleTo(raw));
        track.maximumStepRadians = Math.max(track.maximumStepRadians, rotation.angleTo(track.previous));
        if (rotation.dot(track.previous) < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w);
      }
      track.values.push(...rotation);
      track.previous = rotation;
      track.previousRaw = raw;
    }
    previousFrame = frame;
  }
  return { times: frames.map(frame => (frame - firstMotionFrame) * source.frameTime), tracks, sourceFrames: source.frameCount,
    sourceRestFrame: restFrame, firstMotionFrame, lastMotionFrame,
    directionAlignment: [...directionCorrections].map(([index, correction]) => ({ target: nodes[index].name, correctionDegrees: correction.angleTo(new THREE.Quaternion()) * 180 / Math.PI })),
    translationPolicy: config.fullBody
      ? 'In-place whole-body rotations including pelvis and legs; root translation discarded. No foot-contact correction.'
      : 'Discarded; pelvis/legs stay at target rest. Upper-body rotations are relative to the source reference joint.' };
}

export function encodeMotionGLB(gltf, motion, name) {
  const chunks = [];
  let length = 0;
  const output = {
    asset: { version: '2.0', generator: 'Aster experimental upper-body BVH retargeter' },
    scene: gltf.scene ?? 0, scenes: gltf.scenes.map(scene => ({ nodes: scene.nodes })),
    nodes: gltf.nodes.map(node => Object.fromEntries(Object.entries(node).filter(([key]) =>
      ['name', 'children', 'matrix', 'translation', 'rotation', 'scale'].includes(key)))),
    buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [],
    animations: [{ name, channels: [], samplers: [] }],
  };
  function accessor(values, width, type) {
    const bytes = new Uint8Array(new Float32Array(values).buffer);
    const index = output.accessors.length;
    output.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
    output.accessors.push({ bufferView: index, componentType: 5126, count: values.length / width, type,
      ...(type === 'SCALAR' ? { min: [values[0]], max: [values.at(-1)] } : {}) });
    chunks.push(bytes); length += bytes.length;
    return index;
  }
  const input = accessor(motion.times, 1, 'SCALAR');
  for (const track of motion.tracks) {
    const animation = output.animations[0];
    animation.channels.push({ sampler: animation.samplers.length, target: { node: track.targetIndex, path: 'rotation' } });
    animation.samplers.push({ input, output: accessor(track.values, 4, 'VEC4'), interpolation: 'LINEAR' });
  }
  output.buffers[0].byteLength = length;
  const json = new TextEncoder().encode(JSON.stringify(output));
  const padded = Math.ceil(json.length / 4) * 4;
  const buffer = new ArrayBuffer(28 + padded + length);
  const view = new DataView(buffer);
  [0x46546c67, 2, buffer.byteLength, padded, 0x4e4f534a].forEach((value, index) => view.setUint32(index * 4, value, true));
  new Uint8Array(buffer, 20, padded).fill(32);
  new Uint8Array(buffer, 20, json.length).set(json);
  view.setUint32(20 + padded, length, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  let offset = 28 + padded;
  for (const chunk of chunks) { new Uint8Array(buffer, offset, chunk.length).set(chunk); offset += chunk.length; }
  return buffer;
}
