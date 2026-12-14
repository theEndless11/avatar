const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function deformTemplate(input, field) {
  const header = new DataView(input);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 ||
      input.byteLength !== header.getUint32(8, true)) throw new Error('Invalid GLB');
  const size = header.getUint32(12, true);
  const document = JSON.parse(decoder.decode(new Uint8Array(input, 20, size)));
  const payload = input.slice(28 + size);
  const surface = document.meshes.find(mesh => mesh.name === 'Female_Surface');
  if (!surface || document.skins[0].joints.length !== 163 || document.extras?.portraitFit) {
    throw new Error('Use an original Aster template');
  }
  const report = { changedVertices: 0, maxDisplacementMm: 0 };
  function attribute(index) {
    const accessor = document.accessors[index];
    const view = document.bufferViews[accessor.bufferView];
    if (accessor.componentType !== 5126 || accessor.type !== 'VEC3' || accessor.sparse ||
        (view.byteStride ?? 12) !== 12) throw new Error('Unexpected template layout');
    return new Float32Array(payload, (accessor.byteOffset || 0) + (view.byteOffset || 0), 3 * accessor.count);
  }
  for (const mesh of document.meshes) {
    if (!['Female_Surface', 'Female_Brows', 'Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue'].includes(mesh.name)) continue;
    for (const primitive of mesh.primitives) {
      const accessor = document.accessors[primitive.attributes.POSITION];
      const positions = attribute(primitive.attributes.POSITION);
      const normals = attribute(primitive.attributes.NORMAL);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let index = 0; index < positions.length; index += 3) {
        const lateral = positions[index] * 1000;
        const height = positions[index + 1] * 1000;
        const depth = positions[index + 2] * 1000;
        if (height > 1420 && height < 1640 && Math.abs(lateral) < 95 && depth > 0) {
          const delta = field(lateral, height, depth, mesh.name);
          const length = Math.hypot(...delta);
          if (!Number.isFinite(length) || length > 12) throw new Error('Fit exceeds deformation bounds');
          if (length > .0001) {
            report.changedVertices++;
            report.maxDisplacementMm = Math.max(report.maxDisplacementMm, length);
            positions[index] += delta[0] / 1000;
            positions[index + 1] += delta[1] / 1000;
            if (mesh.name === 'Female_Brows') {
              positions[index + 2] += .0018;
              report.maxDisplacementMm = Math.max(report.maxDisplacementMm, Math.hypot(length, 1.8));
            }
            const derivative = (horizontal, vertical, forward) => {
              const next = field(lateral + horizontal, height + vertical, depth + forward, mesh.name);
              return [(next[0] - delta[0]) * 10, (next[1] - delta[1]) * 10];
            };
            const [xx, yx] = derivative(.1, 0, 0);
            const [xy, yy] = derivative(0, .1, 0);
            const [xz, yz] = derivative(0, 0, .1);
            const determinant = (1 + xx) * (1 + yy) - xy * yx;
            if (determinant < .15) throw new Error('Fit would fold the surface');
            const normalX = ((1 + yy) * normals[index] - yx * normals[index + 1]) / determinant;
            const normalY = ((1 + xx) * normals[index + 1] - xy * normals[index]) / determinant;
            const normalZ = normals[index + 2] - xz * normalX - yz * normalY;
            const magnitude = Math.hypot(normalX, normalY, normalZ) || 1;
            normals.set([normalX / magnitude, normalY / magnitude, normalZ / magnitude], index);
          }
        }
        for (let axis = 0; axis < 3; axis++) {
          min[axis] = Math.min(min[axis], positions[index + axis]);
          max[axis] = Math.max(max[axis], positions[index + axis]);
        }
      }
      accessor.min = min;
      accessor.max = max;
    }
  }
  document.extras = { ...document.extras, portraitFit: 1 };
  const json = encoder.encode(JSON.stringify(document));
  const padded = Math.ceil(json.length / 4) * 4;
  const buffer = new ArrayBuffer(28 + padded + payload.byteLength);
  const bytes = new Uint8Array(buffer);
  bytes.set(new Uint8Array(input, 0, 20));
  bytes.fill(32, 20, 20 + padded);
  bytes.set(json, 20);
  bytes.set(new Uint8Array(input, 20 + size, 8), 20 + padded);
  bytes.set(new Uint8Array(payload), 28 + padded);
  const output = new DataView(buffer);
  output.setUint32(8, buffer.byteLength, true);
  output.setUint32(12, padded, true);
  return { buffer, report };
}
