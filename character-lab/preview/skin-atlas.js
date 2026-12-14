function rasterize(glb, buffer, start, primitive, atlas, mask, paint) {
  function read(index, Type, size) {
    const accessor = glb.accessors[index];
    const view = glb.bufferViews[accessor.bufferView];
    const offset = start + (view.byteOffset || 0) + (accessor.byteOffset || 0);
    const stride = (view.byteStride || size * Type.BYTES_PER_ELEMENT) / Type.BYTES_PER_ELEMENT;
    const values = new Type(buffer, offset, (accessor.count - 1) * stride + size);
    if (stride === size) return values;
    const packed = new Type(accessor.count * size);
    for (let i = 0; i < accessor.count; i++) {
      packed.set(values.subarray(i * stride, i * stride + size), i * size);
    }
    return packed;
  }

  const { width, height, data } = atlas;
  const positions = read(primitive.attributes.POSITION, Float32Array, 3);
  const uv = read(primitive.attributes.TEXCOORD_0, Float32Array, 2);
  const types = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array };
  const indices = primitive.indices == null ? null :
    read(primitive.indices, types[glb.accessors[primitive.indices].componentType], 1);
  const count = indices?.length ?? positions.length / 3;
  let changed = 0;
  for (let i = 0; i < count; i += 3) {
    const a = indices ? indices[i] : i;
    const b = indices ? indices[i + 1] : i + 1;
    const c = indices ? indices[i + 2] : i + 2;
    const u = uv[2 * a] * width - .5, v = uv[2 * a + 1] * height - .5;
    const ub = uv[2 * b] * width - .5, vb = uv[2 * b + 1] * height - .5;
    const uc = uv[2 * c] * width - .5, vc = uv[2 * c + 1] * height - .5;
    const du = ub - u, dv = vb - v, eu = uc - u, ev = vc - v;
    const det = du * ev - dv * eu;
    if (Math.abs(det) < 1e-10) continue;
    const left = Math.max(0, Math.ceil(Math.min(u, ub, uc)));
    const right = Math.min(width - 1, Math.floor(Math.max(u, ub, uc)));
    const top = Math.max(0, Math.ceil(Math.min(v, vb, vc)));
    const bottom = Math.min(height - 1, Math.floor(Math.max(v, vb, vc)));
    const A = 3 * a, B = 3 * b, C = 3 * c;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const p = row * width + col;
        if (mask[p]) continue;
        const wb = ((col - u) * ev - (row - v) * eu) / det;
        const wc = ((row - v) * du - (col - u) * dv) / det;
        const wa = 1 - wb - wc;
        if (wa < -1e-8 || wb < -1e-8 || wc < -1e-8) continue;
        mask[p] = 1;
        const y = wa * positions[A + 1] + wb * positions[B + 1] + wc * positions[C + 1];
        if (y <= 1.43) continue;
        const z = wa * positions[A + 2] + wb * positions[B + 2] + wc * positions[C + 2];
        if (z <= .045) continue;
        const x = wa * positions[A] + wb * positions[B] + wc * positions[C];
        if (Math.abs(x) >= .095) continue;
        const k = p * 4;
        const rgb = paint(x, y, z, data[k], data[k + 1], data[k + 2]);
        if (rgb == null) continue;
        data[k] = rgb[0];
        data[k + 1] = rgb[1];
        data[k + 2] = rgb[2];
        mask[p] = 2;
        changed++;
      }
    }
  }
  return changed;
}

function padEdges({ width, height, data }, mask) {
  const queue = [];
  function expand(p) {
    const x = p % width, y = Math.floor(p / width);
    for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
      for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
        const q = row * width + col;
        if (mask[q]) continue;
        mask[q] = 3;
        data.copyWithin(q * 4, p * 4, p * 4 + 3);
        queue.push(q);
      }
    }
  }
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] === 2) expand(p);
  }
  let cursor = 0;
  for (let layer = 1; layer < 4; layer++) {
    const end = queue.length;
    while (cursor < end) expand(queue[cursor++]);
  }
}

function replaceImage(glb, buffer, start, view, png) {
  const align = n => Math.ceil(n / 4) * 4;
  const offset = view.byteOffset || 0;
  const tail = offset + align(view.byteLength);
  const delta = align(png.length) - align(view.byteLength);
  for (const other of glb.bufferViews) {
    if (other.buffer === view.buffer && other.byteOffset >= tail) other.byteOffset += delta;
  }
  view.byteLength = png.length;
  const length = glb.buffers[0].byteLength;
  glb.buffers[0].byteLength = Math.max(tail, length) + delta;
  const json = new TextEncoder().encode(JSON.stringify(glb));
  const size = align(json.length);
  const bin = 28 + size;
  const result = new ArrayBuffer(bin + align(glb.buffers[0].byteLength));
  const bytes = new Uint8Array(result);
  const header = new DataView(result);
  bytes.set(new Uint8Array(buffer, 0, 20));
  header.setUint32(8, result.byteLength, true);
  header.setUint32(12, size, true);
  bytes.set(json, 20);
  bytes.fill(32, 20 + json.length, 20 + size);
  header.setUint32(bin - 8, result.byteLength - bin, true);
  header.setUint32(bin - 4, 0x004e4942, true);
  bytes.set(new Uint8Array(buffer, start, offset), bin);
  bytes.set(png, bin + offset);
  if (tail < length) bytes.set(new Uint8Array(buffer, start + tail, length - tail), bin + tail + delta);
  return result;
}

export async function bakeSkin(buffer, paint) {
  const size = new DataView(buffer).getUint32(12, true);
  const glb = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, size)));
  const start = 28 + size;
  const material = glb.materials.findIndex(m => m.name === 'Female skin');
  const primitives = glb.meshes.flatMap(mesh => mesh.primitives).filter(p => p.material === material);
  const texture = glb.materials[material]?.pbrMetallicRoughness?.baseColorTexture;
  const image = texture && glb.images[glb.textures[texture.index].source];
  const view = image && glb.bufferViews[image.bufferView];
  if (!primitives.length || !view || view.buffer !== 0) throw new Error('Missing embedded Female skin atlas');

  const source = new Uint8Array(buffer, start + (view.byteOffset || 0), view.byteLength);
  const bitmap = await createImageBitmap(new Blob([source], { type: image.mimeType }));
  const canvas = document.createElement('canvas');
  const width = canvas.width = bitmap.width;
  const height = canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const atlas = ctx.getImageData(0, 0, width, height);
  const mask = new Uint8Array(width * height);
  let changed = 0;
  for (const primitive of primitives) {
    changed += rasterize(glb, buffer, start, primitive, atlas, mask, paint);
  }
  if (!changed && image.mimeType === 'image/png') return buffer.slice(0);
  const brows = glb.materials.find(material => material.name === 'Female_Brows');
  if (brows) {
    brows.alphaMode = 'MASK';
    brows.alphaCutoff = .5;
    brows.pbrMetallicRoughness.baseColorFactor = [1, 1, 1, 0];
  }
  padEdges(atlas, mask);
  ctx.putImageData(atlas, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode skin atlas');
  image.mimeType = 'image/png';
  return replaceImage(glb, buffer, start, view, new Uint8Array(await blob.arrayBuffer()));
}
