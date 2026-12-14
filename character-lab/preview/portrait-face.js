import { portraitFrame } from './portrait-shape.js';

const varying = 'varying vec3 portraitPosition;\n';
const helpers = `
  float portraitFalloff(vec2 d) {
    return exp(-dot(d, d));
  }

  float portraitFreckles(vec2 p) {
    vec3 seed = fract(floor(p).xyx * vec3(.1031, .1030, .0973));
    seed += dot(seed, seed.yzx + 33.33);
    vec3 randoms = fract((seed.xxy + seed.yzz) * seed.zyx);
    vec2 delta = fract(p) - (.22 + .56 * randoms.xy);
    float radius = .055 + .095 * randoms.z;
    float blur = .05 + min(.15, .45 * length(fwidth(p)));
    float spot = 1.0 - smoothstep(radius - blur, radius + blur, length(delta));
    return spot * smoothstep(.42, .92, randoms.z) * (1.0 - smoothstep(.18, .62, length(fwidth(p))));
  }
`;

const makeup = `
  vec3 p = portraitPosition;
  float x = abs(p.x);
  float y = p.y;
  float front = smoothstep(92.0, 121.0, p.z);
  float cheek = portraitFalloff(vec2((x - 37.0) / 19.0, (y - 30.0 - .28 * (x - 37.0)) / 12.0));
  float bridge = portraitFalloff(vec2(x / 31.0, (y - 36.0) / 8.5));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, .69, .75), front * (.76 * cheek + .26 * bridge));
  vec2 skin = p.xy + vec2(.22, -.12) * p.z;
  float spots = portraitFreckles(skin / 4.3) + .58 * portraitFreckles(skin / 2.7 + 7.1);
  diffuseColor.rgb *= 1.0 - vec3(.22, .39, .45) * spots * front * (.76 * cheek + .62 * bridge);

  float u = min(x, 42.9) - 31.3;
  float upper = 62.65 - .024 * u * u - .14 * max(u - 7.0, 0.0) * max(u - 7.0, 0.0);
  float lower = 52.95 + .019 * u * u + .38 * max(u - 8.0, 0.0);
  float wing = max(0.0, x - 42.9);
  float lid = y - upper - .47 * wing;
  float socket = smoothstep(14.7, 22.0, x) * (1.0 - smoothstep(42.0, 50.0, x)) * front;
  float smoke = exp(-.047 * lid * lid) * socket;
  float liner = (1.0 - smoothstep(.28, 1.95, abs(lid - .42) + .15 * wing)) * socket;
  float lash = exp(-.54 * (y - lower) * (y - lower)) * socket * (1.0 - smoothstep(42.0, 44.5, x));
  diffuseColor.rgb *= 1.0 - vec3(.76, .84, .79) * smoke;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .006, .009), max(.99 * liner, .68 * lash));
  float temple = length(vec2((p.x + 54.5) * 1.45, y - 84.0));
  float beacon = (1.0 - smoothstep(.4, 1.1, abs(temple - 4.1))) * smoothstep(90.0,104.0,p.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.065,.43,1.0), beacon);

  y += portraitOffset;
  float bow = (x - 5.6) / 3.7;
  float topLip = 5.0 + 1.65 * exp(-bow * bow) - .0205 * x * x;
  float bottomLip = -11.55 + .011 * x * x;
  float edge = min(topLip - y, y - bottomLip);
  float lips = smoothstep(-1.45, 1.35, edge) * (1.0 - smoothstep(20.2, 23.6, x));
  lips *= smoothstep(138.0, 144.0, p.z + .022 * x * x);
  float lowerLip = portraitFalloff(vec2(x / 15.0, (y + 8.1) / 3.4));
  vec3 rose = mix(vec3(.34, .018, .045), vec3(.55, .056, .093), lowerLip);
  rose *= .72 + .65 * diffuseColor.r;
  diffuseColor.rgb = mix(diffuseColor.rgb, rose, .61 * lips);
`;

const styled = new WeakSet();

export function styleFace(model) {
  const frame = portraitFrame(model);
  if (!frame) return;
  const { origin, unit } = frame;
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material.name !== 'Female skin' || styled.has(material)) continue;
      const previous = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = function (shader, renderer) {
        previous.call(this, shader, renderer);
        shader.uniforms.portraitOrigin = { value: origin };
        shader.uniforms.portraitUnit = { value: unit };
        shader.vertexShader = 'uniform vec3 portraitOrigin; uniform float portraitUnit;\n' +
          varying + shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\nportraitPosition = (position - portraitOrigin) / portraitUnit;`
          );
        shader.uniforms.portraitOffset = { value: frame.lipOffset };
        shader.fragmentShader = 'uniform float portraitOffset;\n' + varying + helpers + shader.fragmentShader
          .replace('#include <color_fragment>', '$&\n' + makeup)
          .replace('#include <roughnessmap_fragment>', '$&\nroughnessFactor = mix(roughnessFactor, .38 - .055 * lowerLip, lips);');
      };
      material.customProgramCacheKey = () => key + ':portrait-face-v2';
      material.needsUpdate = true;
      styled.add(material);
    }
  });
}
