import * as THREE from './vendor/three.module.js';

const styles = [
  { name: 'Alpine zip', base: 0x145059, trim: 0x9ee4ce, height: .15, length: .94 },
  { name: 'Berry stripe', base: 0x882542, trim: 0xffcc93, height: .045, length: .48 }
];

function portraitFit(model) {
  const skin = [], suit = [];
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh || mesh.material?.name !== 'Female skin') return;
    const key = mesh.material.customProgramCacheKey();
    if (key.endsWith('-navy-suit')) suit.push(mesh);
    else if (key.endsWith('-navy')) skin.push(mesh);
  });
  if (skin.length !== 1 || suit.length !== 1) return;
  const body = skin[0], garment = suit[0];
  const rig = body.skeleton;
  if (!rig || rig !== garment.skeleton || !body.bindMatrix.equals(garment.bindMatrix)) return;
  const inverse = body.bindMatrix.clone().invert();
  const index = name => rig.bones.findIndex(b => b.name.replace('.', '') === name);
  const point = i => {
    const matrix = rig.boneInverses[i];
    if (matrix?.determinant()) return new THREE.Vector3()
      .setFromMatrixPosition(matrix.clone().invert()).applyMatrix4(inverse);
  };
  const spine = index('spine01'), neck = index('neck01');
  const origin = point(neck), chest = point(spine);
  if (!origin || !chest || !(origin.y > chest.y)) return;
  const arms = ['L','R'].map(side =>
    ['upperarm01','lowerarm01','wrist'].map(name => point(index(name + side))));
  if (arms.flat().some(p => !p || !p.toArray().every(Number.isFinite))) return;
  const scale = (arms[0][0].x - arms[1][0].x) / 2;
  if (!(scale > 0 && origin.y - chest.y > .5 * scale && origin.y - chest.y < 1.5 * scale)) return;
  for (const [i, arm] of arms.entries()) {
    for (const p of arm) p.sub(origin).divideScalar(scale);
    const [shoulder, elbow, wrist] = arm, sign = i ? -1 : 1;
    if (!(Math.abs(shoulder.x * sign - 1) < .2 && Math.abs(shoulder.y) < 1 &&
          elbow.x * sign > 1.45 && wrist.x * sign > elbow.x * sign &&
          shoulder.y > elbow.y && elbow.y > wrist.y && wrist.y > -3.5)) return;
  }
  return { body, garment, origin, scale, spine, neck, arms };
}

// Work in bind space so cuffs stay on the same skin as the elbows bend.
function dress(source, fit, style, suit) {
  const material = source.clone();
  material.name = style.name;
  const key = source.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-' + style.name;
  material.onBeforeCompile = function(shader, renderer) {
    source.onBeforeCompile.call(this, shader, renderer);
    const planes = fit.arms.map(([, elbow, wrist]) => {
      const axis = wrist.clone().sub(elbow).normalize();
      return new THREE.Vector4(...axis.toArray(), axis.dot(elbow.clone().lerp(wrist, style.length)));
    });
    Object.assign(shader.uniforms, {
      outfitFit: { value: new THREE.Vector4(...fit.origin.toArray(), fit.scale) },
      leftCuff: { value: planes[0] }, rightCuff: { value: planes[1] },
      weave: { value: new THREE.Color(style.base) }, edging: { value: new THREE.Color(style.trim) }
    });
    shader.vertexShader = 'varying vec3 outfitPoint;\nuniform vec4 outfitFit;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        outfitPoint = (position - outfitFit.xyz) / outfitFit.w;
      `);
    shader.fragmentShader = `
      varying vec3 outfitPoint;
      uniform vec4 leftCuff, rightCuff;
      uniform vec3 weave, edging;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 op = outfitPoint;
      float ox = abs(op.x);
      vec4 planeFit = op.x > 0.0 ? leftCuff : rightCuff;
      float sleeve = planeFit.w - dot(planeFit.xyz, op);
      float arm = smoothstep(1.18, 1.35, ox);
      float coverage = smoothstep(.025,.04,-op.y) * smoothstep(-3.6,-3.5,op.y)
        * mix(smoothstep(-1.18,-1.12,op.y), smoothstep(0.,.012,sleeve), arm);
      float band = arm * (1. - smoothstep(.012,.023,abs(sleeve-.10)));
      ${style === styles[0] ? `
        float zipLine = step(.24,op.z) * (1.-smoothstep(.009,.018,ox));
        band = max(band, max(zipLine, 1.-smoothstep(.012,.024,abs(op.y+.95-.24*ox))));
        vec3 textile = weave * mix(.65,1.25,step(-.95+.24*ox,op.y));
      ` : `
        float stripe = abs(op.y + 1.19);
        band = max(band, 1.-smoothstep(.07,.08,stripe));
        band = max(band, 1.-smoothstep(.012,.022,abs(stripe-.15)));
        vec3 textile = weave;
      `}
      textile = mix(textile, edging, band);
      textile = mix(vec3(.018,.022,.04), textile, smoothstep(-3.1,-3.05,op.y));
      outgoingLight = mix(outgoingLight, textile * (.45 + max(0.,dot(normal,normalize(vec3(-.6,.6,.5))))),
        ${suit ? '1.0' : 'coverage'});
      #include <opaque_fragment>
    `);
  };
  return material;
}

// As in wardrobe.js, blend the stand collar between spine and neck.
function makeCollar(fit, style) {
  const positions = [], colors = [], joints = [], weights = [], indices = [];
  const top = style.height, steps = 48;
  const rings = [
    [-.48,.53,.44,.1], [-.16,.47,.44,.32], [top-.055,.4,.39,.64],
    [top-.04,.4,.39,.66,true], [top,.4,.39,.7,true], [top,.36,.35,.7,true],
    [-.16,.39,.36,.32]
  ];
  rings.forEach(([y,rx,rz,blend,trim], row) => {
    const color = new THREE.Color(trim ? style.trim : style.base);
    for (let i = 0; i < steps; i++) {
      const angle = 2 * Math.PI * i / steps, front = Math.cos(angle);
      const p = new THREE.Vector3(rx*Math.sin(angle), y-.14*Math.max(front,0)**8,
        .12 + .09*y + rz*front).multiplyScalar(fit.scale).add(fit.origin);
      positions.push(...p.toArray());
      colors.push(...color.toArray());
      joints.push(fit.spine, fit.neck, 0, 0);
      weights.push(1-blend, blend, 0, 0);
      const a = row*steps+i, b = row*steps+(i+1)%steps;
      if (row) indices.push(a-steps,b-steps,a,a,b-steps,b);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights,4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const collar = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .72
  }));
  collar.name = style.name + ' collar';
  collar.bind(fit.garment.skeleton, fit.garment.bindMatrix);
  collar.castShadow = collar.receiveShadow = true;
  return collar;
}

// Include inactive materials so lower-body styling survives every top change.
const wardrobes = new WeakMap();
export function legwearSurfaces(model) {
  if (wardrobes.has(model)) return wardrobes.get(model);
  const fit = portraitFit(model);
  if (fit) return { body: fit.body, garment: fit.garment,
    materials: [fit.body.material, fit.garment.material] };
}

export function createOutfitPresets(model) {
  const fit = portraitFit(model);
  const names = ['Original'];
  if (!fit) return { names, set() {} };
  const { body, garment } = fit;
  const outfits = new Map([['Original', { skin: body.material, suit: garment.material }]]);
  for (const style of styles) {
    names.push(style.name);
    outfits.set(style.name, {
      skin: dress(body.material, fit, style, false),
      suit: dress(garment.material, fit, style, true),
      collar: makeCollar(fit, style)
    });
  }
  wardrobes.set(model, { body, garment,
    materials: [...outfits.values()].flatMap(({ skin, suit }) => [skin, suit]) });
  let current = outfits.get('Original');
  return { names, set(name) {
    const next = outfits.get(name);
    if (!next || current === next) return;
    current.collar?.removeFromParent();
    body.material = next.skin;
    garment.material = next.suit;
    if (next.collar) garment.add(next.collar);
    current = next;
  } };
}
