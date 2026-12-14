import * as THREE from './vendor/three.module.js';

function jacketMaterial(neck, cuff) {
  const material = new THREE.MeshStandardMaterial({
    name: 'Graphite flight jacket', roughness: .58, metalness: .18
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.jacketFit = { value: new THREE.Vector2(neck, cuff) };
    shader.vertexShader = 'varying vec3 garment;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ngarment = position * 1000.0;'
    );
    shader.fragmentShader = `
      varying vec3 garment;
      uniform vec2 jacketFit;
      float piping(float d, float width) {
        float aa = max(fwidth(d) * .55, .15);
        return 1.0 - smoothstep(width-aa, width+aa, abs(d));
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      float gx = abs(garment.x);
      float gy = garment.y - jacketFit.x;
      float cuff = jacketFit.y - gx + garment.y;
      float front = step(32.0, garment.z);
      float yoke = gy + 145.0 - min(gx * .44, 76.0);
      float panel = gx - 76.0 - abs(gy + 350.0) * .15;
      float hem = gy + 482.0 - min(gx * .13, 19.0);
      float zip = garment.x - 14.0 * smoothstep(-190.0, -85.0, gy);
      vec3 cloth = mix(vec3(.034,.046,.060), vec3(.074,.093,.112), step(0.0,yoke));
      cloth *= 1.0 - .43 * step(0.0,panel) * step(gy,-92.0);
      cloth *= 1.0 - .5 * piping(panel,2.0) * step(gy,-100.0);
      cloth = mix(cloth, vec3(.014,.021,.031), max(piping(hem,13.0),piping(cuff,36.0)));
      cloth = mix(cloth, vec3(.009,.014,.021), front * piping(zip,6.0));
      cloth += vec3(.105,.14,.16) * front * piping(zip,1.25);
      float ice = piping(yoke,1.7) * step(21.0,gx) * step(gx,194.0);
      ice = max(ice, piping(cuff-26.0,3.0));
      ice = max(ice, front * piping(zip-4.0,1.15) * step(-103.0,gy));
      ice = max(ice, front * piping(garment.x-63.0,13.0) * piping(gy+144.0,2.8));
      float jacket = smoothstep(-13.0,-11.0,hem);
      diffuseColor.rgb = mix(vec3(.018,.025,.036), cloth, jacket);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.18,.78,.81), ice * jacket);
    `).replace('#include <emissivemap_fragment>', `
      totalEmissiveRadiance += vec3(.045,.21,.23) * ice * jacket;
    `);
  };
  return material;
}

function extendSleeves(skin, jacket, neck, cuff) {
  const geometry = skin.geometry;
  const { position } = geometry.attributes;
  const bare = [], dressed = [];
  const center = new THREE.Vector3(), point = new THREE.Vector3();
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    center.set(0, 0, 0);
    for (let j = 0; j < 3; j++) center.add(point.fromBufferAttribute(position, indices[i+j]));
    center.multiplyScalar(1000 / 3);
    const x = Math.abs(center.x), y = center.y;
    const covered = y < neck - (x < 60 ? 32 : 0) && (y > neck - 120 || (x > 200 && y > 950 && x-y < cuff));
    (covered ? dressed : bare).push(indices[i], indices[i+1], indices[i+2]);
  }
  geometry.setIndex(bare.concat(dressed));
  geometry.clearGroups();
  geometry.addGroup(0, bare.length, 0);
  geometry.addGroup(bare.length, dressed.length, 1);
  skin.material = [skin.material, jacket];
}

function addCollar(suit, spine, neck, height) {
  const positions = [], joints = [], weights = [], colors = [], indices = [];
  const graphite = new THREE.Color(0x364350), lining = new THREE.Color(0x111920);
  const trim = new THREE.Color(0x80eff0);
  const rings = [
    [-84, 79, 65, 11, .08, graphite],
    [-30, 79, 73, 13, .25, graphite],
    [10, 64, 64, 21, .65, graphite],
    [11, 64, 64, 21, .66, trim],
    [14, 64, 64, 22, .69, trim],
    [15, 64, 64, 22, .70, graphite],
    [20, 64, 64, 23, .74, graphite],
    [21, 59, 59, 23, .74, lining],
    [-30, 65, 62, 13, .25, lining]
  ];
  const steps = 48;
  rings.forEach(([h, rx, rz, z, blend, color], row) => {
    for (let i = 0; i < steps; i++) {
      const angle = i * 2 * Math.PI / steps, front = Math.cos(angle);
      const dip = 26 * Math.pow(Math.max(front, 0), 8);
      positions.push(rx * Math.sin(angle) / 1000, (height+h-dip)/1000, (z+rz*front)/1000);
      joints.push(spine, neck, 0, 0);
      weights.push(1-blend, blend, 0, 0);
      colors.push(color.r, color.g, color.b);
      if (row) {
        const a = row * steps + i, b = row * steps + (i+1) % steps;
        indices.push(a-steps, b-steps, a, a, b-steps, b);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const collar = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .44, metalness: .24, side: THREE.DoubleSide
  }));
  collar.name = 'Graphite stand collar';
  collar.bind(suit.skeleton, suit.bindMatrix);
  collar.castShadow = collar.receiveShadow = true;
  suit.add(collar);
}

export function styleWardrobe(model) {
  let suit, skin;
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    if (mesh.material.name === 'Opaque diagnostic suit surface') suit = mesh;
    if (mesh.material.name === 'Female skin') skin = mesh;
  });
  if (!suit || !skin) return;
  const { bones, boneInverses } = suit.skeleton;
  const joint = name => bones.findIndex(bone => bone.name === name);
  const spine = joint('spine01'), neck = joint('neck01'), wrist = joint('wristL');
  const hand = wrist < 0 ? joint('wrist.L') : wrist;
  if (Math.min(spine, neck, hand) < 0) return;
  const pivot = i => new THREE.Vector3().setFromMatrixPosition(boneInverses[i].clone().invert())
    .applyMatrix4(suit.bindMatrix.clone().invert()).multiplyScalar(1000);
  const height = pivot(neck).y;
  const { x, y } = pivot(hand);
  const cuff = Math.abs(x) - y - 8;
  suit.material = jacketMaterial(height, cuff);
  extendSleeves(skin, suit.material, height, cuff);
  addCollar(suit, spine, neck, height);
}
