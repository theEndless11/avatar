import * as THREE from './vendor/three.module.js';
import { resolveJoint } from './joint-profile.js';

const sections = [
  [[0,1615,136],[29,1617,124],[53,1604,111],[65,1583,89],[67,1544,64],[63,1565,42],[59,1542,17],[40,1511,8],[0,1500,-7]],
  [[0,1624,143],[32,1626,135],[58,1613,120],[72,1590,99],[75,1555,72],[76,1573,42],[70,1548,9],[50,1516,-6],[0,1502,-22]],
  [[0,1659,115],[32,1656,110],[57,1642,102],[75,1613,86],[81,1580,64],[82,1578,34],[73,1552,-1],[51,1524,-22],[0,1510,-34]],
  [[0,1678,54],[33,1673,54],[59,1657,52],[77,1630,48],[84,1599,37],[81,1582,13],[69,1559,-19],[49,1539,-36],[0,1526,-48]],
  [[0,1669,-6],[30,1664,-5],[54,1652,-4],[69,1632,-5],[74,1608,-10],[69,1589,-24],[58,1574,-39],[35,1560,-51],[0,1550,-56]],
  [[0,1627,-46],[21,1621,-46],[38,1609,-43],[49,1590,-41],[53,1570,-39],[48,1552,-44],[37,1536,-47],[19,1520,-50],[0,1516,-51]],
  [[0,1554,-64],[7,1553,-64],[13,1549,-64],[17,1543,-64],[18,1536,-64],[17,1529,-64],[13,1523,-64],[7,1519,-64],[0,1518,-64]]
];

function strandTexture() {
  const width = 1024, height = 128;
  const pixels = new Uint8Array(width * height * 4);
  let seed = 417;
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296 - .5);
  const strands = Float32Array.from({ length: width }, () => 136 * noise());
  const bundles = Float32Array.from({ length: width / 4 }, () => 56 * noise());
  for (let y = 0; y < height; y++) {
    const t = y / height;
    for (let x = 0; x < width; x++) {
      const a = 2 * Math.PI * x / width;
      const u = x + width + 3 * Math.sin(7 * a + 9 * t) + 1.2 * Math.sin(21 * a - 12 * t);
      const k = Math.floor(u), f = u - k;
      const strand = strands[k % width] * (1 - f) + strands[(k + 1) % width] * f;
      const value = Math.min(255, 204 + strand + bundles[(k >> 2) % bundles.length] + 8 * noise());
      const offset = 4 * (y * width + x);
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height);
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function sweptHair(fitted) {
  const positions = [], colors = [], indices = [], uv = [], seams = [];
  const V = THREE.Vector3;
  const { sin, cos, PI } = Math;
  const tau = 2 * PI;
  const smooth = THREE.MathUtils.smoothstep;
  const root = new THREE.Color(0x52382b);
  const low = new THREE.Color(0x61402f);
  const gold = new THREE.Color(0xc89264);
  const light = new THREE.Color(0xffe4ac);
  const shade = new THREE.Color();
  const radial = new V();
  let seed = 705;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;

  function surface(width, steps, repeats, sample, closed = true) {
    const stride = width + 1;
    for (let j = 0; j <= steps; j++) {
      const base = positions.length / 3;
      if (closed) seams.push(base, base + width);
      for (let i = 0; i <= width; i++) {
        const t = j / steps;
        const p = sample(closed && i === width ? 0 : i / width, t);
        positions.push(p.x * .001, p.y * .001, p.z * .001);
        colors.push(shade.r, shade.g, shade.b);
        uv.push(repeats * i / width, t);
        if (j === steps || i === width) continue;
        const x = base + i;
        indices.push(x, x + 1, x + stride, x + 1, x + stride + 1, x + stride);
      }
    }
  }

  const curve = points => new THREE.CatmullRomCurve3(points.map(p => new V(...p)), false, 'catmullrom', .42);
  const rows = sections.map(curve);
  const centre = new V(0, 1576, 47);
  function scalpPath(u) {
    const part = u + .104;
    const edge = 1.1 * sin(41*u) + .52 * sin(105*u) + .3 * sin(263*u);
    return new THREE.CatmullRomCurve3(rows.map((row, k) => {
      const sweep = [0,.037,.133,.105,.045,.012,0][k];
      const v = u + sweep * Math.tanh(part * 10) * Math.exp(-5*u*u) * (part < 0 ? .58 : 1);
      const p = row.getPoint(Math.min(1, Math.abs(v)));
      p.x *= Math.sign(v);
      const n = p.clone().sub(centre).normalize();
      const lift = [0,1.3,2.6,1.4,0,0,0][k] * Math.exp(-10*(u-.05)**2);
      p.addScaledVector(n, lift - (k < 4 ? 1.8 * Math.exp(-Math.pow(part*67,2)) : 0));
      if (k < 2) p.y += edge * (1 - .58*k) + 3 * Math.exp(-20*u*u);
      if (k === 2 || k === 3) p.y -= 4 * Math.exp(-16*u*u);
      return p;
    }), false, 'catmullrom', .42);
  }

  const paths = Array.from({length: 512}, (_,i) => scalpPath(i/256-1));
  function scalp(path, u, t, height, glint) {
    const p = path.getPoint(t);
    const a = PI*u;
    const phase = 39*a + 1.5*sin(8*a+3*t) + .68*sin(17*a);
    const ridge = .5 + .5*cos(phase);
    const part = Math.abs(u+.104);
    const depth = smooth(t, .026, .29 + .042*sin(13*a) + .022*cos(31*a))
      * (.37 + .63*smooth(part, .003, .07) + .63*(1-smooth(part,.003,.07))*smooth(t,.37,.64));
    shade.copy(low).lerp(gold, .46 + .29*ridge + .14*sin(11*a) + .1*cos(23*a))
      .lerp(light, glint).lerp(root, 1-depth*(1-.46*smooth(t,.66,1)));
    if (part < .005 && t < .43) shade.lerp(new THREE.Color(0xae8162), .72*(1-part/.005));
    return p.addScaledVector(radial.subVectors(p,centre).normalize(), height + .64*ridge*sin(PI*t));
  }
  surface(192, 28, 1, (f,t) => scalp(paths[Math.round(f*512)], 2*f-1, t, 0, 0));

  for (let i=0; i<54; i++) {
    const u = (random()-.5)*1.38;
    const loose = i%6 === 0;
    const width = .00034 + random()*.00072;
    const pair = [scalpPath(u-width), scalpPath(u+width)];
    const lift = loose ? 1+random()*3 : .24+random()*.52;
    const end = .29+random()*.56;
    const glint = random()*.32;
    const fringe = random()*5;
    surface(1, 16, 0, (side,t) => {
      const p = scalp(pair[side], u, t*end, lift*sin(PI*t), glint);
      p.y -= fringe*(1-t)**12;
      return p;
    }, false);
  }

  const tail = curve([[0,1536,-56],[0,1534,-79],[18,1490,-90],[56,1454,-69],
    [79,1429,-28],[85,1423,26],[91,1394,81],[93,1353,119],
    [76,1308,146],[81,1251,185],[94,1203,194],[83,1151,177],[63,1100,168]]);
  surface(48, 18, .12, (around, progress) => {
    const angle = tau * around;
    const radius = 19.5 + 1.1 * sin(progress * tau * 2);
    shade.setHex(0x11151f);
    return new V(radius * cos(angle), 1536 + radius * sin(angle), -60 - 15 * progress);
  });
  const frames = [];
  let axis = new V(1,0,0);
  for (let j=0; j<=128; j++) {
    const t = j/128, tangent = tail.getTangent(t);
    axis = axis.clone().addScaledVector(tangent,-axis.dot(tangent)).normalize();
    const center = tail.getPoint(t);
    if (fitted) center.x -= 22 * smooth(t,.32,.69);
    frames.push([center,axis,new V().crossVectors(tangent,axis)]);
  }
  const tailStart = positions.length / 3;
  const tailCurves = [{first: tailStart, stride: 41, steps: 64, loose: false}];
  surface(40,64,.32,(around,progress) => {
    const [center,across,forward] = frames[Math.round(progress*128)];
    const angle = tau * around;
    const radius = (13 + 10*smooth(progress,.15,.44)) * (1-smooth(progress,.74,.99));
    shade.copy(low).lerp(root,.32+.13*sin(17*angle+progress*3));
    return center.clone().addScaledVector(across,radius*cos(angle)).addScaledVector(forward,radius*sin(angle));
  });
  for (let i=0; i<36; i++) {
    const loose = i>=20;
    const angle = i*2.39996;
    const radius = loose ? 1.1+random()*.28 : Math.sqrt(i/20);
    const size = loose ? .24+random()*.5 : 8+random()*4;
    const phase = random()*tau;
    const tone = loose ? .55+random()*.45 : .16+random()*.65;
    const steps = Math.round(64*(.91+random()*.09));
    const end = steps/64;
    const width = loose ? 3 : 9;
    tailCurves.push({first: positions.length / 3, stride: width + 1, steps, loose});
    surface(width,steps, loose ? 0 : .14, (f,progress) => {
      const t = progress*end;
      const [center,x,y] = frames[Math.round(t*128)];
      const spread = smooth(t,.06,.27);
      const taper = 1-smooth(t,end-.25,end);
      const wave = angle + 1.15*t + .18*sin(13*t+phase);
      const r = radius*(10+spread*(12+3*sin(17*t+phase)))*(1-.72*smooth(t,.75,1));
      const a = tau*f + wave;
      const ridge = cos(5*tau*f+sin(17*t+phase));
      const w = size*(.48+.52*spread)*taper*(1+.056*ridge);
      const dx = r*cos(wave) + spread*4*sin(18*t+phase) + w*cos(a);
      const dy = r*sin(wave) + spread*3*cos(18*t+phase) + w*.78*sin(a);
      shade.copy(low).lerp(gold,tone+.12*ridge).lerp(light,.32*smooth(t,.5,.96))
        .lerp(root,.56*(1-spread)+.21*(1-Math.cos(a-wave)));
      return center.clone().addScaledVector(x,dx).addScaledVector(y,dy);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.userData.tailStart = tailStart;
  geometry.userData.tailCurves = tailCurves;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  const normal = new THREE.Vector3();
  for (let i = 0; i < seams.length; i += 2) {
    const left = seams[i], right = seams[i + 1];
    normal.fromBufferAttribute(normals, left).add(radial.fromBufferAttribute(normals, right)).normalize();
    normals.setXYZ(left, normal.x, normal.y, normal.z);
    normals.setXYZ(right, normal.x, normal.y, normal.z);
  }
  return geometry;
}

// The guides above are authored in millimetres. Measure the target in the
// skeleton's Y-up bind space, independent of the viewer transform or pose.
function restBounds(mesh) {
  const position = mesh?.geometry?.attributes.position;
  if (!position?.count) return null;
  const box = new THREE.Box3(), p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    if (mesh.bindMatrix) p.applyMatrix4(mesh.bindMatrix);
    box.expandByPoint(p);
  }
  const size = box.getSize(p);
  return Number.isFinite(size.length()) && Math.min(size.x, size.y, size.z) > 0 ? box : null;
}

export function measureHairBinding(model) {
  const original = model.getObjectByName('Female_Hair');
  const skeleton = original?.skeleton;
  const scalp = restBounds(original);
  if (!skeleton || !scalp || !original.bindMatrix.determinant()) return null;
  const joint = name => skeleton.bones.findIndex(b => b.name === name);
  const headIndex = skeleton.bones.indexOf(resolveJoint(model,'head')||skeleton.bones[joint('head')]);
  if (headIndex < 0) return null;
  const chestRole=resolveJoint(model,'chest');
  const chestIndex = chestRole && skeleton.bones.includes(chestRole) ? skeleton.bones.indexOf(chestRole)
    : ['spine01', 'upperChest', 'chest', 'spine02'].map(joint).find(i => i >= 0) ?? headIndex;
  function landmark(index) {
    const inverse = skeleton.boneInverses[index];
    return inverse?.determinant() ? new THREE.Vector3().setFromMatrixPosition(inverse.clone().invert()) : null;
  }
  const head = landmark(headIndex), chest = landmark(chestIndex);
  const size = scalp.getSize(new THREE.Vector3());
  const brows = restBounds(model.getObjectByName('Female_Brows'));
  // Estimate the brow plane from the cap when eyebrow geometry is absent.
  const height = scalp.max.y - brows?.max.y;
  const depth = brows?.max.z - scalp.min.z;
  const useBrows = height > .2*size.y && height < size.y && depth > .4*size.z && depth < 1.2*size.z;
  const anchor = useBrows ? brows.getCenter(new THREE.Vector3()) : scalp.getCenter(new THREE.Vector3());
  if (!useBrows && head && head.x > scalp.min.x && head.x < scalp.max.x) anchor.x = head.x;
  anchor.y = useBrows ? brows.max.y : scalp.max.y - .534*size.y;
  anchor.z = useBrows ? brows.max.z : scalp.min.z + .951*size.z;
  const scale = new THREE.Vector3(size.x / .17819392, (scalp.max.y-anchor.y) / .11007965,
    (anchor.z-scalp.min.z) / .19666073);
  const toBind = new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z)
    .setPosition(anchor.clone().sub(new THREE.Vector3(0,1.57563937,.14620422).multiply(scale)));
  const toLocal = original.bindMatrix.clone().invert();
  const span = head && chest ? head.y - chest.y : 0;
  const measured = span > .5*size.y && span < 3*size.y;
  const nape = measured ? head.y - .072*span : anchor.y - .06563937*scale.y;
  const shoulder = measured ? head.y - .451*span : nape - .101*scale.y;
  return { headIndex, chestIndex, head, chest, nape, shoulder, scale, toBind, toLocal,
    scalpSource: useBrows ? 'cap+brows' : 'cap', supportSource: measured ? 'rig' : 'cap' };
}

export function styleHair(model, fitted = false) {
  if (model.getObjectByName('HoneyPonytail')) return;
  const binding = measureHairBinding(model);
  if (!binding) return;
  const {headIndex, chestIndex, nape, shoulder, toBind, toLocal} = binding;
  const original = model.getObjectByName('Female_Hair');
  const brows = model.getObjectByName('Female_Brows');
  const skeleton = original.skeleton;
  const geometry = sweptHair(fitted).applyMatrix4(toBind);
  const positions = geometry.attributes.position;
  const start = geometry.userData.tailStart;
  const joints = new Uint16Array(positions.count * 4);
  const weights = new Float32Array(positions.count * 4);
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const support = vertex >= start && chestIndex !== headIndex
      ? THREE.MathUtils.smoothstep(nape - positions.getY(vertex), 0, nape - shoulder) : 0;
    joints[4 * vertex] = headIndex;
    joints[4 * vertex + 1] = chestIndex;
    weights[4 * vertex] = 1 - support;
    weights[4 * vertex + 1] = support;
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights,4));
  geometry.applyMatrix4(toLocal);
  // Presets and strand constraints share millimetres relative to the tie.
  const tailFrame = toLocal.clone().multiply(toBind).multiply(new THREE.Matrix4()
    .makeScale(.001,.001,.001).setPosition(0,1.536,-.056));
  geometry.userData.tailFrame = tailFrame.toArray();
  geometry.userData.headIndex = headIndex;
  const strands = strandTexture();
  const hair = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, map: strands,
    roughness: .57, side: THREE.DoubleSide
  }));
  hair.name = 'HoneyPonytail';
  hair.castShadow = hair.receiveShadow = true;
  model.updateWorldMatrix(true, true);
  hair.bindMode = original.bindMode;
  hair.bind(skeleton, original.bindMatrix);
  hair.position.copy(original.position);
  hair.quaternion.copy(original.quaternion);
  hair.scale.copy(original.scale);
  original.parent.add(hair);
  original.visible = false;

  if (brows?.material?.emissive) {
    if (!fitted) {
      const shift = new THREE.Vector3(0,0,.0018);
      if (brows.bindMatrix) shift.applyMatrix3(new THREE.Matrix3().setFromMatrix4(brows.bindMatrix).invert());
      brows.geometry = brows.geometry.clone().translate(shift.x, shift.y, shift.z);
    }
    brows.material = brows.material.clone();
    brows.material.alphaTest = .035;
    brows.material.transparent = true;
    brows.material.depthWrite = false;
    brows.material.color.setHex(0x80634b);
    brows.material.emissive.setHex(0x35291f);
  }
}
