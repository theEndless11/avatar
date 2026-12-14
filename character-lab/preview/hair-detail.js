import { MathUtils } from './vendor/three.module.js';

const enhanced = new WeakSet();

// HoneyPonytail has a private grayscale 1024-wide map. Pack the slope and
// wider locks into the spare channels so all three signals mip together.
function packStrands(map) {
  const { data, width, height } = map.image;
  const wrap = width - 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const sample = x => data[4 * (row + (x & wrap))];
    let sum = 0;
    for (let x = -6; x <= 6; x++) sum += sample(x);
    for (let x = 0; x < width; x++) {
      const i = 4 * (row + x);
      data[i + 1] = 128 + Math.round(.49 * (sample(x + 1) - sample(x - 1)));
      data[i + 2] = Math.round(sum / 13);
      sum += sample(x + 7) - sample(x - 6);
    }
  }
  map.needsUpdate = true;
}

// Break up repeated streaks without moving any vertices or changing the V
// coordinates used by the preset and motion code to identify strand rows.
function varyLocks({ attributes: { uv }, userData: { tailCurves } }) {
  tailCurves?.forEach(({ first, stride, steps, loose }, index) => {
    if (!index) return;
    const offset = (index * .618034) % 1;
    for (let j = 0; j <= steps; j++) {
      const row = first + j * stride;
      const drift = .003 * Math.sin(index * 7 + 8 * j / steps);
      for (let k = 0; k < stride; k++) {
        const u = loose ? .004 * k / (stride - 1) : uv.getX(row + k);
        uv.setX(row + k, u + offset + drift);
      }
    }
  });
  uv.needsUpdate = true;
}

const sweptColor = `
  vec3 fiber = texture2D(map, vMapUv).rgb;
  float lockTone = fiber.b - .79;
  float strandTone = fiber.r - fiber.b;
  float hairLight = clamp(1.9 * lockTone + 1.25 * strandTone, -.55, .38);
  diffuseColor.rgb *= (.81 + hairLight) * (1.0 + vec3(.09, .015, -.08) * hairLight);
`;

// The short hair and original female cards have painted, differently
// oriented UV islands. Use local contrast in the atlas to follow their flow.
const cardColor = `
  #include <map_fragment>
  vec3 hairMean = texture2D(map, vMapUv, 2.0).rgb;
  vec3 hairDelta = (sampledDiffuseColor.rgb - hairMean) / (.04 + hairMean);
  float hairLight = clamp(dot(hairDelta, vec3(.25, .55, .20)), -.45, .45);
  diffuseColor.rgb *= 1.0 + .42 * hairLight;
`;

// Reconstruct the across-strand direction from the animated surface. The
// epsilon keeps collapsed UVs on the thin hairline ribbons well defined.
const sweptNormal = `
  #include <normal_fragment_maps>
  vec3 acrossHair = dFdy(vViewPosition) * dFdx(vMapUv.y)
                  - dFdx(vViewPosition) * dFdy(vMapUv.y);
  acrossHair *= inversesqrt(max(dot(acrossHair, acrossHair), 1e-20));
  normal = normalize(normal + acrossHair * (.68 * (fiber.g - 128.0 / 255.0)));
`;

function enhanceMesh(mesh) {
  const material = mesh?.material;
  if (!mesh?.isMesh || !material?.isMeshStandardMaterial || !material.map ||
      !mesh.geometry.attributes.uv || enhanced.has(material)) return;

  const swept = mesh.name === 'HoneyPonytail' && material.map.isDataTexture &&
    material.map.image.width === 1024 && material.map.image.data instanceof Uint8Array;
  if (swept) {
    packStrands(material.map);
    varyLocks(mesh.geometry);
  }
  material.roughness = MathUtils.clamp(material.roughness, .46, swept ? .50 : .56);
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    if (!shader.fragmentShader) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', swept ? sweptColor : cardColor)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - .31 * hairLight, .36, .71);
      `);
    if (swept) shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', sweptNormal);
  };
  material.customProgramCacheKey = () => key + (swept ? '-swept-detail' : '-card-detail');
  material.needsUpdate = true;
  enhanced.add(material);
}

export function enhanceHair(model) {
  enhanceMesh(model.getObjectByName('HoneyPonytail') ?? model.getObjectByName('Female_Hair'));
  enhanceMesh(model.getObjectByName('Hair_short01'));
}
