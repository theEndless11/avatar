import { Box3, Vector3 } from './vendor/three.module.js';
import { portraitFrame } from './portrait-shape.js';

const installed = new WeakSet();
const bodyNames = new Set(['CombinedBodySkin', 'TrainingTop_CoveredBody', 'TrainingShorts_CoveredBody']);
const varying = 'varying vec3 skinRestMM;\n';

// Smooth value noise in three dimensions avoids UV seams and stretched side views.
const helpers = `
  vec4 skinHash(vec4 n) {
    n = fract(n * .1031);
    n *= n + 33.33;
    return fract(n * (n + n));
  }
  float skinNoise(vec3 p) {
    vec3 t = fract(p);
    t = t*t*(3.0-2.0*t);
    vec4 cells = dot(floor(p), vec3(1.,57.,113.)) + vec4(0.,1.,57.,58.);
    vec4 plane = mix(skinHash(cells), skinHash(cells+113.), t.z);
    vec2 row = mix(plane.xy, plane.zw, t.y);
    return mix(row.x, row.y, t.x) - .5;
  }
  float skinSpot(vec3 p, float pixel) {
    vec3 seed = fract(floor(p) * vec3(.1031,.1030,.0973));
    seed += dot(seed, seed.yzx+33.33);
    vec3 r = fract((seed.xxy+seed.yzz)*seed.zyx);
    float radius = .055 + .075*r.z;
    float d = length(fract(p) - (.19 + .62*r));
    float blur = .035 + min(.12, .45*pixel);
    return (1.-smoothstep(radius-blur,radius+blur,d)) * (.45+.55*r.x)
      * (1.-smoothstep(.10,.38,pixel));
  }
`;

const surface = `
  float skinRoughDelta;
  {
    vec3 posMM = skinRestMM;
    float pixelMM = length(fwidth(posMM));
    float flush = skinNoise(posMM / 19.);
    float grain = skinNoise(posMM / 2.6) * (1.-smoothstep(1.,4.,pixelMM));
    float freckles = skinSpot(posMM / 10., pixelMM / 10.);
    diffuseColor.rgb *= 1. + vec3(.045,.108,.125)*flush + .064*grain;
    skinRoughDelta = .082*grain - .063*flush;
`;

const face = `
    vec3 localMM = (posMM - skinOriginMM) / skinScale;
    if (localMM.z > 86. && abs(localMM.x) < 90. && abs(localMM.y) < 150.) {
    float xMM = abs(localMM.x), yMM = localMM.y;
    float frontMask = smoothstep(86.,128.,localMM.z);
    float cheek = skinBell(vec2(xMM-39., yMM-30.-.24*(xMM-39.)),vec2(20.,13.));
    float nose = skinBell(vec2(xMM,yMM-34.),vec2(14.,21.));
    float forehead = skinBell(vec2(xMM,yMM-90.),vec2(34.,20.));
    float sun = frontMask * (cheek + .65*nose);
    freckles += 1.3*sun*skinSpot(posMM / 5.2 + 7.,pixelMM / 5.2);
    diffuseColor.rgb *= 1. + vec3(.025,-.031,-.036)*sun;
    skinRoughDelta += frontMask * (.018*cheek - .061*nose - .034*forehead);
`;

// Model the planes of the face with soft tonal changes. Keep lip contacts,
// eyelids and the authored expression targets untouched.
const grooming = `
    float hollow = skinBell(vec2(xMM-46.,yMM-9.-.45*(xMM-46.)),vec2(16.,14.));
    float socket = skinBell(vec2(xMM-31.,yMM-67.),vec2(22.,6.));
    float chin = skinBell(vec2(xMM,yMM+32.),vec2(22.,10.));
    float jaw = smoothstep(-51.,-32.,yMM) * (1.-smoothstep(-18.,8.,yMM-.46*xMM));
    float lipGuard = smoothstep(1.,1.45,length(vec2(xMM/25.,(yMM+2.)/13.)));
    float beard = frontMask * lipGuard * jaw * (1.-smoothstep(50.,68.,xMM));
    diffuseColor.rgb *= 1. + frontMask * (.046*cheek + .035*chin - .085*hollow - .095*socket);
    float stubble = skinNoise(posMM*1.45)*(1.-smoothstep(.35,1.5,pixelMM));
    diffuseColor.rgb *= 1. - vec3(.185,.154,.123)*beard*(1.+.8*grain+stubble);
    skinRoughDelta += .035*beard;
`;

function patch(material, kind, frame) {
  if (installed.has(material)) return;
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  // Wardrobe discovery relies on the original -navy and -navy-suit suffixes.
  material.customProgramCacheKey = () => 'skin-detail-v1-' + kind + ':' + key;
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    if (kind === 'brows') {
      shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', `$&
        diffuseColor.rgb *= vec3(.83,.79,.77);
        diffuseColor.a += .36 * diffuseColor.a * (1. - diffuseColor.a);`);
      return;
    }
    shader.vertexShader = varying + shader.vertexShader.replace(
      '#include <begin_vertex>', '$&\nskinRestMM = position * 1000.;');
    let declarations = varying + helpers;
    let color = surface;
    if (frame) {
      shader.uniforms.skinOriginMM = { value: frame.origin.clone().multiplyScalar(1000) };
      shader.uniforms.skinScale = { value: frame.unit * 1000 };
      declarations += `
        uniform vec3 skinOriginMM;
        uniform float skinScale;
        float skinBell(vec2 d, vec2 width) {
          vec2 q = d / width;
          return exp(-dot(q,q));
        }
      `;
      color += face;
      if (kind === 'male') color += grooming;
      color += '\n    }\n';
    }
    // Apply pigment before the portrait makeup and shorts color overrides.
    shader.fragmentShader = declarations + shader.fragmentShader
      .replace('#include <color_fragment>', color + `
        diffuseColor.rgb *= 1. - vec3(.21,.32,.38)*freckles;
      }
      #include <color_fragment>`)
      .replace('#include <roughnessmap_fragment>', `$&
        roughnessFactor = clamp(roughnessFactor + skinRoughDelta, .04, 1.);`);
  };
  installed.add(material);
  material.needsUpdate = true;
}

// Install after skin lighting, before switching wardrobe presets.
export function enhanceSkin(model) {
  const portrait = portraitFrame(model);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat()) {
      if (!material?.isMeshStandardMaterial || installed.has(material)) continue;
      if (material.name === 'Skin') {
        // The bust and combined export share the same crown-to-mouth distance.
        const g = mesh.geometry;
        const bounds = new Box3().setFromBufferAttribute(g.attributes.position);
        patch(material, 'male', { origin: new Vector3(0, bounds.max.y - .174, 0), unit: .001 });
      } else if (material.name === 'Female skin') {
        if (!material.customProgramCacheKey().includes('-navy-suit'))
          patch(material, portrait ? 'female' : 'body', portrait);
      } else if (bodyNames.has(material.name)) {
        patch(material, 'body');
      } else if (material.name === 'eyebrows') {
        patch(material, 'brows');
      }
    }
  });
}

export function enhanceEyes(model){
  model.traverse(mesh=>{
    for(const material of [mesh.material].flat()){
      if(!material?.isMeshStandardMaterial||installed.has(material))continue;
      if (material.name === 'Eyes') {
        material.roughness=.19;
        material.metalness=0;
        const previous=material.onBeforeCompile;
        material.onBeforeCompile=function(shader,renderer){
          previous.call(this,shader,renderer);
          shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`$&
            float keyGlint=length((normal.xy-vec2(-.15,.115))*vec2(.78,1.15));
            float rimGlint=length(normal.xy-vec2(.22,.05));
            totalEmissiveRadiance+=vec3(.96,1.,1.07)*(1.65*(1.-smoothstep(.02,.088,keyGlint))+.52*(1.-smoothstep(.01,.048,rimGlint)));
          `);
        };
        installed.add(material);
        material.needsUpdate=true;
      }
    }
  });
}
