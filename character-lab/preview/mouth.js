import * as THREE from './vendor/three.module.js';

const clamp = THREE.MathUtils.clamp;
export const jawPivot = new THREE.Vector3(0, .430, .075);
export const jawAngle = .18;

export function jawOffset(horizontal, height, depth) {
  const vertical = height - jawPivot.y;
  const forward = depth - jawPivot.z;
  return [0, vertical * (Math.cos(jawAngle) - 1) - forward * Math.sin(jawAngle),
    vertical * Math.sin(jawAngle) + forward * (Math.cos(jawAngle) - 1)];
}

export function lipWeights(geometry) {
  const positions = geometry.attributes.position;
  const nodes = [], lookup = new Map(), vertices = new Map();
  for (let index = 0; index < positions.count; index++) {
    const horizontal = positions.getX(index), height = positions.getY(index), depth = positions.getZ(index);
    if (Math.abs(horizontal) > .04 || height < .374 || height > .412 || depth < .125) continue;
    const key = [horizontal, height, depth].map(value => value.toFixed(6)).join(',');
    if (!lookup.has(key)) {
      lookup.set(key, nodes.length);
      nodes.push({ height, depth, neighbors: new Set() });
    }
    vertices.set(index, lookup.get(key));
  }
  const indices = geometry.index;
  for (let index = 0; index < (indices?.count ?? positions.count); index += 3) {
    const triangle = [0, 1, 2].map(offset => vertices.get(indices ? indices.getX(index + offset) : index + offset));
    for (const first of triangle) for (const second of triangle) {
      if (first !== undefined && second !== undefined && first !== second) nodes[first].neighbors.add(second);
    }
  }
  function distances(lower) {
    const result = new Array(nodes.length).fill(Infinity), queue = [];
    nodes.forEach((node, index) => {
      if (node.depth > .156 && (lower ? node.height < .389 : node.height > .395)) {
        result[index] = 0; queue.push(index);
      }
    });
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      for (const neighbor of nodes[current].neighbors) {
        if (result[neighbor] === Infinity) { result[neighbor] = result[current] + 1; queue.push(neighbor); }
      }
    }
    return result;
  }
  const upper = distances(false), lower = distances(true);
  const weights = new Map();
  for (const [vertex, node] of vertices) {
    if (Number.isFinite(upper[node]) && Number.isFinite(lower[node])) {
      weights.set(vertex, clamp(.5 + (upper[node] - lower[node]) / 4, 0, 1));
    }
  }
  return weights;
}

export function shadeMouthInterior(object) {
  const geometry = object.geometry;
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3).fill(1);
  const candidates = [];
  const indices = geometry.index;
  for (let index = 0; index < (indices?.count ?? positions.count); index += 3) {
    const triangle = [0, 1, 2].map(offset => indices ? indices.getX(index + offset) : index + offset);
    if (triangle.some(vertex => Math.abs(positions.getX(vertex)) < .04
      && positions.getY(vertex) > .37 && positions.getY(vertex) < .42 && positions.getZ(vertex) > .12)) candidates.push(...triangle);
  }
  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', positions); surface.setIndex(candidates);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(surface, material);
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, 0, -1);
  const retained = [];
  for (let index = 0; index < (indices?.count ?? positions.count); index += 3) {
    const triangle = [0, 1, 2].map(offset => indices ? indices.getX(index + offset) : index + offset);
    const center = new THREE.Vector3();
    for (const vertex of triangle) center.add(new THREE.Vector3().fromBufferAttribute(positions, vertex));
    center.multiplyScalar(1 / 3);
    let hidden = false;
    if (Math.abs(center.x) < .029 && center.y > .377 && center.y < .407 && center.z > .125 && center.z < .157) {
      ray.ray.origin.set(center.x, center.y, .25);
      const hit = ray.intersectObject(mesh, false)[0];
      hidden = hit && hit.point.z > center.z + .00025;
    }
    if (!hidden) retained.push(...triangle);
  }
  geometry.setIndex(retained);
  for (let index = 0; index < positions.count; index++) {
    const horizontal = positions.getX(index), height = positions.getY(index), depth = positions.getZ(index);
    if (Math.abs(horizontal) > .032 || height < .375 || height > .41 || depth < .13 || depth > .157) continue;
    ray.ray.origin.set(horizontal, height, .25);
    const hit = ray.intersectObject(mesh, false)[0];
    const inside = hit ? clamp((hit.point.z - depth - .0005) / .002, 0, 1) : 0;
    for (const [axis, tint] of [.16, .035, .045].entries()) colors[index * 3 + axis] = 1 - inside * (1 - tint);
  }
  surface.dispose(); material.dispose();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (object.material) {
    const tintMaterial = material => { const copy = material.clone(); copy.vertexColors = true; return copy; };
    object.material = Array.isArray(object.material) ? object.material.map(tintMaterial) : tintMaterial(object.material);
  }
}

export function createDentition(parent) {
  const upper = new THREE.Group(), lower = new THREE.Group();
  upper.name = 'Teeth_Upper'; lower.name = 'Teeth_Lower';
  lower.position.copy(jawPivot);
  const enamel = new THREE.MeshStandardMaterial({ color: '#d5cbb5', roughness: .32 });
  function crown(width, height, depth) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -height / 2);
    shape.lineTo(width / 2, -height / 2);
    shape.lineTo(width / 2, height / 2);
    shape.lineTo(-width / 2, height / 2);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, bevelEnabled: true, bevelThickness: .0006, bevelSize: .0006, bevelSegments: 3, curveSegments: 4 });
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  }
  for (const [group, isLower] of [[upper, false], [lower, true]]) {
    for (let index = 0; index < 10; index++) {
      const horizontal = (index - 4.5) * .0041;
      const depth = .148 - .013 * (Math.abs(horizontal) / .020) ** 2;
      const tooth = new THREE.Mesh(crown(.0030, isLower ? .0042 : .0058, .003), enamel);
      tooth.name = `${group.name}_${index + 1}`;
      tooth.position.set(horizontal, isLower ? .3885 : .392, depth);
      tooth.rotation.y = horizontal * 25;
      if (isLower) tooth.position.sub(jawPivot);
      group.add(tooth);
    }
  }
  const cavity = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: '#170b0d', roughness: 1, side: THREE.BackSide }));
  cavity.name = 'Mouth_Cavity'; cavity.position.set(0, .386, .129); cavity.scale.set(.027, .025, .015);
  const lowerTissue = new THREE.Group(); lowerTissue.name = 'Mouth_LowerTissue'; lowerTissue.position.copy(jawPivot);
  const gumMaterial = new THREE.MeshStandardMaterial({ color: '#743b3f', roughness: .85 });
  function gumLine(isLower) {
    const points = [];
    for (let index = 0; index <= 16; index++) {
      const horizontal = (index / 16 - .5) * .041;
      points.push(new THREE.Vector3(horizontal, isLower ? .3855 : .3965, .145 - .013 * (Math.abs(horizontal) / .020) ** 2));
    }
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, .0018, 8, false), gumMaterial);
    mesh.name = isLower ? 'Gums_Lower' : 'Gums_Upper';
    if (isLower) mesh.position.copy(jawPivot).negate();
    return mesh;
  }
  const upperGums = gumLine(false), lowerGums = gumLine(true);
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: '#86454b', roughness: .8 }));
  tongue.name = 'Tongue'; tongue.position.set(0, .384, .130).sub(jawPivot); tongue.scale.set(.014, .0035, .015);
  lowerTissue.add(lowerGums, tongue);
  parent.add(upper, lower, cavity, upperGums, lowerTissue);
  return {
    upper, lower, cavity, upperGums, lowerTissue, tongue,
    update(amount) {
      const angle = jawAngle * clamp(amount, 0, 1);
      lower.rotation.x = angle; lowerTissue.rotation.x = angle;
    },
  };
}
