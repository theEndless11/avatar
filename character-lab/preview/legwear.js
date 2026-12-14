import * as THREE from './vendor/three.module.js';
import { legwearSurfaces } from './outfit-presets.js';

const styles = [
  { name: 'Midnight taper', cloth: 0x20283c, leather: 0x211f27, welt: 0x655043, width: .048 },
  { name: 'Graphite pinstripe', cloth: 0x303039, leather: 0x421f27, welt: 0x885844, width: .054 },
  { name: 'Espresso straight', cloth: 0x382d2c, leather: 0x291c19, welt: 0x926242, width: .061 }
];
const installed = new WeakMap();

// The suit ends mid-thigh. Shape the calf before skinning and shade both
// surfaces in the same metre-scale bind coordinates, including the join.
function tailor(material, uniforms) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-tailored';
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    // Presets delegate to the original skin hook with their own receiver.
    if (this !== material) return;
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      varying vec3 tailorPoint;
      uniform float hemWidth;
    ` + shader.vertexShader.replace('#include <morphtarget_vertex>', `
      vec3 tp = position;
      if (tp.y < .46 && tp.y > .075) {
        float cx = sign(tp.x) * (.185 - .084 * tp.y);
        vec2 axis = vec2(cx, .027 - .012 * smoothstep(.14,.32,tp.y));
        vec2 radial = tp.xz - axis;
        float radius = mix(hemWidth, .062, smoothstep(.11,.32,tp.y));
        vec2 cut = axis + radial * vec2(radius, radius + .006) / max(length(radial), .001);
        float blend = smoothstep(.075,.105,tp.y) * (1. - smoothstep(.32,.46,tp.y));
        tp.xz = mix(tp.xz, cut, blend);
        transformed.xz = tp.xz;
      }
      tailorPoint = tp;
      #include <morphtarget_vertex>
    `);
    shader.fragmentShader = `
      varying vec3 tailorPoint;
      uniform vec3 trouserColor, shoeColor;
      uniform float pinstripe;
      float tailorLine(float d, float width) {
        float aa = max(.0003, fwidth(d) * .6);
        return 1. - smoothstep(width-aa, width+aa, abs(d));
      }
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      float ty = tailorPoint.y, tx = abs(tailorPoint.x), tz = tailorPoint.z;
      if (ty < .072) discard;
      if (ty < 1.016 && tx < .26) {
        float centerX = mix(.185 - .084*ty, .174 - .087*ty, smoothstep(.36,.6,ty));
        float centerZ = mix(.02, .055, smoothstep(.35,.52,ty));
        float leg = 1. - smoothstep(.74,.84,ty);
        float front = smoothstep(.06,.09,tz);
        float crease = tx-centerX;
        float lightness = 1. + .23*tailorLine(crease-.002,.0025)*leg
                             - .19*tailorLine(crease+.002,.002)*leg;
        float seam = tailorLine(tz-centerZ,.0016) * smoothstep(.015,.04,crease);
        lightness -= .34*seam;
        lightness += .15*tailorLine(tz-centerZ-.004,.0008)*smoothstep(.015,.04,crease);
        float stripe = cos(395.*crease);
        lightness += pinstripe*.23*smoothstep(.84,1.,stripe)
          * (1.-smoothstep(.003,.009,fwidth(crease))) * leg;
        float pocket = tailorLine(tx-.103-(.966-ty)*.52,.002)
          * smoothstep(.845,.86,ty) * front;
        float waistband = step(.974,ty);
        lightness *= 1. - .42*pocket - .22*waistband;
        lightness += .22*(tailorLine(ty-.977,.001)+tailorLine(ty-1.012,.001));
        lightness -= .34*front*tailorLine(tx-.008,.0015)*smoothstep(.83,.86,ty);
        lightness *= .8 + .2*smoothstep(.12,.122,ty);
        lightness += .27*tailorLine(ty-.121,.0012);
        vec3 wool = trouserColor * lightness;
        float button = tailorLine(length(vec2(tx,ty-.994)),.006)*front;
        wool = mix(wool,vec3(.36,.24,.12),button);
        float lit = .55 + .85*max(0.,dot(normal,normalize(vec3(-.5,.65,.55))));
        outgoingLight = mix(shoeColor,wool,smoothstep(.10,.103,ty))*lit;
      }
      #include <opaque_fragment>
    `);
  };
  material.needsUpdate = true;
}

// Horizontal lasts in millimetres relative to the ankle, with a bevelled
// outsole, narrow welt, rounded vamp and a closed shaft inside the cuff.
export function makeBoot(bone, ankle, body, materials, fit=[1,1,1]) {
  // height above floor, back, toe, half width, material for band below
  const rings = [
    [0,-46,188,49,0], [3,-49,191,52,0], [12,-49,191,52,0],
    [14,-49,191,52,1], [16,-46,188,49,1], [23,-46,188,49,2],
    [39,-45,184,48,2], [48,-44,170,46,2], [52,-44,152,45,2],
    [54,-44,151,45,1], [57,-44,142,44,2], [70,-43,91,41,2],
    [88,-42,61,38,2], [105,-39,48,36,2], [132,-38,43,35,2]
  ];
  const positions = [], indices = [], joints = [], weights = [];
  const geometry = new THREE.BufferGeometry(), count = 48;
  const side = Math.sign(ankle.x);
  const curve = v => Math.sign(v)*Math.pow(Math.abs(v),.78);
  for (const [row,[height,back,toe,width,band]] of rings.entries()) {
    const start = indices.length;
    for (let j=0; j<count; j++) {
      const angle = j*2*Math.PI/count;
      const z = THREE.MathUtils.lerp(back,toe,.5+.5*curve(Math.cos(angle)));
      const x = 3 + .055*z + width*curve(Math.sin(angle))*(.82+.18*THREE.MathUtils.smoothstep(z,10,106));
      positions.push(ankle.x+side*x*.001*fit[0], height*.001*fit[1], ankle.z+z*.001*(z<0?fit[2]:fit[0]));
      joints.push(bone,0,0,0);
      weights.push(1,0,0,0);
      const a = row*count+j, b = row*count+(j+1)%count;
      if (row) indices.push(a-count,b-count,a,a,b-count,b);
    }
    if (row) {
      const last = geometry.groups.at(-1);
      if (last?.materialIndex === band) last.count += indices.length-start;
      else geometry.addGroup(start,indices.length-start,band);
    }
  }
  // Split the cap normals from the walls to keep the sole edge crisp.
  for (const top of [false,true]) {
    const start = indices.length, base = positions.length/3;
    const first = top ? (rings.length-1)*count : 0;
    for (let i=first;i<first+count;i++) {
      positions.push(positions[3*i],positions[3*i+1],positions[3*i+2]);
      joints.push(bone,0,0,0);
      weights.push(1,0,0,0);
    }
    for (let j=1;j<count-1;j++) {
      if (top) indices.push(base,base+j,base+j+1);
      else indices.push(base,base+j+1,base+j);
    }
    geometry.addGroup(start,indices.length-start,top ? 2 : 0);
  }
  // Reverse each triangle without changing the material ranges.
  if (side<0) {
    for (let i=0;i<indices.length;i+=3) [indices[i],indices[i+1]] = [indices[i+1],indices[i]];
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  geometry.computeVertexNormals();
  const boot = new THREE.SkinnedMesh(geometry,materials);
  boot.name = 'Tailored boot ' + body.skeleton.bones[bone].name;
  boot.bind(body.skeleton,body.bindMatrix);
  boot.frustumCulled = false;
  boot.castShadow = boot.receiveShadow = true;
  return boot;
}

export function createLegwear(model) {
  if (installed.has(model)) return installed.get(model);
  const surfaces = legwearSurfaces(model);
  const unavailable = { names: [], set() {} };
  if (!surfaces) return unavailable;
  const { body, materials } = surfaces;
  const { bones, boneInverses } = body.skeleton;
  const inverse = body.bindMatrix.clone().invert();
  const feet = ['L','R'].map(side => {
    const bone = bones.findIndex(b => b.name.replace('.', '') === 'foot'+side);
    if (bone < 0) return;
    const ankle = new THREE.Vector3().setFromMatrixPosition(boneInverses[bone].clone().invert())
      .applyMatrix4(inverse);
    if (Math.abs(ankle.x-(side==='L' ? .173 : -.173)) < .015 &&
        Math.abs(ankle.y-.072)<.01 && Math.abs(ankle.z-.031)<.015) return { bone, ankle };
  });
  if (feet.some(f => !f)) return unavailable;
  const sole = new THREE.MeshStandardMaterial({ color: 0x161416, roughness: .79 });
  const welt = new THREE.MeshStandardMaterial({ roughness: .43 });
  const leather = new THREE.MeshStandardMaterial({ roughness: .34 });
  const uniforms = {
    trouserColor: { value: new THREE.Color() }, shoeColor: { value: leather.color },
    hemWidth: { value: 0 }, pinstripe: { value: 0 }
  };
  for (const material of materials) tailor(material,uniforms);
  for (const { bone, ankle } of feet) body.add(makeBoot(bone,ankle,body,[sole,welt,leather]));
  const api = { names: styles.map(s => s.name), set(name) {
    const style = styles.find(s => s.name === name);
    if (!style) return;
    uniforms.trouserColor.value.setHex(style.cloth);
    uniforms.hemWidth.value = style.width;
    uniforms.pinstripe.value = style === styles[1] ? 1 : 0;
    leather.color.setHex(style.leather);
    welt.color.setHex(style.welt);
  } };
  api.set(api.names[0]);
  installed.set(model,api);
  return api;
}
