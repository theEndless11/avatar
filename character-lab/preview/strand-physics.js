import {BufferAttribute, DynamicDrawUsage, Matrix3, Matrix4, Vector3} from './vendor/three.module.js';

const V = Vector3;
// Conservative scalp, neck and chest proxies in millimetres from the tie.
// Clip motion against the near tangent plane, allowing authored overlaps.
const bodies = [
  [new V(0, 40, 103), 88],
  [new V(0, -64, 80), 58],
  [new V(0, -236, 66), 122],
  [new V(0, -370, 60), 125]
];

function particle(rest, parent, radius) {
  const segment = parent ? rest.clone().sub(parent.rest) : new V();
  const length = segment.length();
  const contacts = [];
  for (const [center, size] of bodies) {
    const normal = rest.clone().sub(center);
    const gap = Math.max(0, normal.length() - size - radius);
    if (gap < 50) contacts.push({normal: normal.normalize(), gap});
  }
  return {rest, length, direction: segment.normalize(), contacts,
    offset: new V(), velocity: new V()};
}

function makeChain({first, stride, steps, loose}, index, position, inverse) {
  const nodes = [], rows = [];
  const sample = new V();
  // Sample every fourth ring, including the actual tip of shorter tubes.
  for (let j = 0; ; j = Math.min(j + 4, steps)) {
    const base = first + j * stride;
    const center = new V();
    for (let i = 0; i < stride - 1; i++) center.add(sample.fromBufferAttribute(position, base + i));
    center.divideScalar(stride - 1).applyMatrix4(inverse);
    nodes.push(particle(center, nodes.at(-1), loose ? 1 : index ? 8 : 16));
    if (j === steps) break;
  }
  for (let j = 0; j <= steps; j++) {
    const k = Math.min(Math.floor(j / 4), nodes.length - 2);
    rows.push({first: first + j * stride, a: nodes[k].offset, b: nodes[k+1].offset,
      t: (j - 4*k) / Math.min(4, steps - 4*k)});
  }
  const variation = Math.sin(index * 2.4);
  return {nodes, rows, stride, stiffness: (loose ? 105 : 155) + 18*variation,
    damping: loose ? 13 : 17, slope: loose ? .087 : .055};
}

export function createStrandPhysics(geometry) {
  const {tailCurves, tailFrame, tailStart} = geometry.userData;
  if (!tailCurves?.length || !tailFrame) return null;
  const frame = new Matrix4().fromArray(tailFrame);
  const inverse = frame.clone().invert();
  const linear = new Matrix3().setFromMatrix4(frame);
  const {position} = geometry.attributes;
  const output = new BufferAttribute(new Float32Array(position.count * 3), 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('strandOffset', output);
  let chains, active = false;

  function upload() {
    output.clearUpdateRanges();
    output.addUpdateRange(tailStart * 3, output.array.length - tailStart * 3);
    output.needsUpdate = true;
  }
  function reset() {
    if (!active) return;
    for (const chain of chains) for (const node of chain.nodes) {
      node.offset.setScalar(0);
      node.velocity.setScalar(0);
    }
    output.array.fill(0, tailStart * 3);
    upload();
    active = false;
  }
  function rebuild() {
    reset();
    chains = geometry.userData.rigidTail ? [] :
      tailCurves.map((curve, i) => makeChain(curve, i, position, inverse));
  }
  rebuild();
  geometry.addEventListener('tailrestchange', rebuild);

  const next = new V(), drive = new V(), delta = new V();
  function step(chain, h, angular, translation) {
    const {nodes, stiffness, damping, slope} = chain;
    let energy = 0;
    // Root offset stays zero. Work outwards so every parent is already fixed.
    for (let i = 1; i < nodes.length; i++) {
      const {rest, direction, length, offset, velocity, contacts} = nodes[i];
      const parent = nodes[i-1].offset;
      drive.crossVectors(angular, rest).add(translation).clampLength(0, 1100);
      velocity.addScaledVector(offset, -stiffness*h)
        .addScaledVector(drive, -h * (1 + 3*i/nodes.length))
        .multiplyScalar(1 - damping*h).clampLength(0, 560);
      next.copy(offset).addScaledVector(velocity, h);
      for (const {normal, gap} of contacts) {
        const penetration = -next.dot(normal) - gap;
        if (penetration > 0) next.addScaledVector(normal, penetration);
      }
      // Limit transverse deflection, then solve the axial component exactly.
      // Bounding each segment also bounds total travel by the chain arc length.
      delta.subVectors(next, parent);
      delta.addScaledVector(direction, -delta.dot(direction)).clampLength(0, length*slope);
      const axial = Math.sqrt(Math.max(0, length*length - delta.lengthSq())) - length;
      next.copy(parent).add(delta).addScaledVector(direction, axial);
      velocity.subVectors(next, offset).multiplyScalar(1/h).clampLength(0, 560);
      offset.copy(next);
      energy = Math.max(energy, offset.lengthSq(), velocity.lengthSq()*.01);
    }
    return energy;
  }
  function update(dt, angular, translation) {
    if (!chains.length || !(dt > 0)) return;
    if (dt > .25 || !Number.isFinite(angular.lengthSq() + translation.lengthSq())) return reset();
    if (!active && angular.lengthSq() < 1e-10 && translation.lengthSq() < 1e-6) return;
    active = true;
    const count = Math.ceil(dt*120);
    let energy = 0;
    for (let i = 0; i < count; i++) {
      energy = 0;
      for (const chain of chains) energy = Math.max(energy, step(chain, dt/count, angular, translation));
    }
    if (energy < 1e-8) return reset();
    for (const {rows, stride} of chains) {
      for (const {first, a, b, t} of rows) {
        delta.lerpVectors(a, b, t).applyMatrix3(linear);
        for (let j = first; j < first + stride; j++) output.setXYZ(j, delta.x, delta.y, delta.z);
      }
    }
    upload();
  }
  return {update, reset};
}
