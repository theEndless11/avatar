import { CatmullRomCurve3, Matrix4, Vector3 } from './vendor/three.module.js';

const names = ['Original ponytail', 'Coiled bun', 'Short ponytail'];
const V = Vector3;

// sweptHair emits the tie, then a 40-sided core followed by strand tubes.
// Each strand ends at its own row of the same 64-step path.
function tailLayout(geometry) {
  const start = geometry.userData.tailStart;
  const { position, uv } = geometry.attributes;
  const frame = new Matrix4().fromArray(geometry.userData.tailFrame);
  const inverse = frame.clone().invert();
  const local = i => new V().fromBufferAttribute(position, i).applyMatrix4(inverse);
  const rows = [];
  for (let first = start; first < position.count;) {
    let last = first;
    while (last + 1 < position.count && uv.getY(last + 1) === uv.getY(first)) last++;
    rows.push([first, last]);
    first = last + 1;
  }
  // Opposite samples cancel the core radius. Its quarter turn supplies
  // the second axis, preserving the original twist and strand offsets.
  const frames = [];
  for (let j = 0; j <= 64; j++) {
    const [first] = rows[j];
    const center = local(first).lerp(local(first + 20), .5);
    const x = j === 64 ? frames[j-1].x : local(first).sub(center).normalize();
    const y = j === 64 ? frames[j-1].y : local(first + 10).sub(center).normalize();
    frames.push({ center, x, y });
  }
  return { frame, local, rows, frames };
}

function restyle(geometry, bun) {
  const { frame, local, rows, frames } = tailLayout(geometry);
  const { position, skinWeight, normal } = geometry.attributes;
  // Millimetres relative to the fitted root. Tuck the coil tip into the
  // centre, or sweep the free end behind the shoulder.
  const path = new CatmullRomCurve3((bun ? [
    [0,0,0], [0,0,-26], [19,6,-44], [27,32,-48], [10,54,-46],
    [-18,51,-43], [-29,27,-43], [-14,9,-49], [4,19,-59], [0,33,-45]
  ] : [
    [0,0,0], [0,-2,-25], [7,-19,-48], [21,-56,-60],
    [33,-103,-58], [35,-146,-48], [27,-184,-53], [13,-210,-68]
  ]).map(p => new V(...p)));
  let across = new V(1,0,0);
  const target = frames.map((_, j) => {
    const tangent = path.getTangentAt(j / 64);
    across = across.clone().addScaledVector(tangent, -across.dot(tangent)).normalize();
    return { center: path.getPointAt(j / 64), x: across, y: new V().crossVectors(tangent, across) };
  });

  let j = 0;
  for (const [first, last] of rows) {
    const source = frames[j], dest = target[j];
    const width = bun ? .85 : 1;
    for (let i = first; i <= last; i++) {
      if (j === 0) continue;
      const offset = local(i).sub(source.center);
      const p = dest.center.clone()
        .addScaledVector(dest.x, width * offset.dot(source.x))
        .addScaledVector(dest.y, width * offset.dot(source.y))
        .applyMatrix4(frame);
      position.setXYZ(i, p.x, p.y, p.z);
      // Keep the coil rigid to the skull and soften chest influence on the short tail.
      const chest = bun ? 0 : .35 * skinWeight.getY(i);
      skinWeight.setXY(i, 1 - chest, chest);
    }
    j = geometry.attributes.uv.getY(first) === 1 ? 0 : j + 1;
  }
  geometry.computeVertexNormals();
  for (const [first, last] of rows) {
    const n = new V().fromBufferAttribute(normal, first)
      .add(new V().fromBufferAttribute(normal, last)).normalize();
    normal.setXYZ(first, n.x, n.y, n.z);
    normal.setXYZ(last, n.x, n.y, n.z);
  }
}

export function createHairPresets(model) {
  const mesh = model.getObjectByName('HoneyPonytail');
  const geometry = mesh?.geometry;
  const start = geometry?.userData.tailStart;
  if (!Number.isInteger(start) || !geometry.userData.tailFrame) return { names: [], set: () => false };

  // Keep the same GPU buffers and motion shader. Save only mutable tail data.
  const { position, normal, skinWeight } = geometry.attributes;
  const attributes = [position, normal, skinWeight];
  const snapshot = () => attributes.map(a => a.array.slice(start * a.itemSize));
  function restore(data) {
    attributes.forEach((a, i) => a.array.set(data[i], start * a.itemSize));
  }
  const original = snapshot();
  const cache = new Map([[names[0], original]]);
  let current = names[0];
  function set(name) {
    if (!names.includes(name)) return false;
    if (name === current) return true;
    if (!cache.has(name)) {
      restore(original);
      const scalpNormals = normal.array.slice(0, start * 3);
      restyle(geometry, name === names[1]);
      normal.array.set(scalpNormals);
      cache.set(name, snapshot());
    } else {
      restore(cache.get(name));
    }
    for (const a of attributes) a.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.boundingBox = mesh.boundingSphere = null;
    geometry.userData.rigidTail = name === names[1];
    geometry.dispatchEvent({type: 'tailrestchange'});
    current = name;
    return true;
  }
  return { names: [...names], set };
}
