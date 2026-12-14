import { ShaderChunk } from './vendor/three.module.js';

export function createSkinLighting(model, strength = .55) {
  if (!Number.isFinite(strength) || strength < 0 || strength > 1) throw new Error('Skin diffuse strength must be within [0,1]');
  const uniform = { value: 0 };
  const materials = new Set();
  const marker = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
  const source = ShaderChunk.lights_physical_pars_fragment;
  if (source.split(marker).length !== 2) throw new Error('Unsupported physical lighting shader');
  const patched = source.replace(marker, `
    float skinFacing = dot( geometryNormal, directLight.direction );
    float skinWrapped = saturate( ( skinFacing + 0.45 ) / 1.45 );
    float skinDiffuse = mix( dotNL, skinWrapped, skinDiffuseStrength );
    reflectedLight.directDiffuse += skinDiffuse * directLight.color * BRDF_Lambert( material.diffuseColor );`);
  model.traverse(object => {
    if (!object.isMesh) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material.name === 'Female skin') materials.add(material);
    }
  });
  if (!materials.size) throw new Error('Canonical skin material not found');
  for (const material of materials) {
    material.onBeforeCompile = shader => {
      const include = '#include <lights_physical_pars_fragment>';
      if (!shader.fragmentShader.includes(include)) throw new Error('Skin material lacks physical lighting');
      shader.uniforms.skinDiffuseStrength = uniform;
      shader.fragmentShader = 'uniform float skinDiffuseStrength;\n' + shader.fragmentShader.replace(include, patched);
    };
    material.customProgramCacheKey = () => 'character-skin-diffuse-v1';
    material.needsUpdate = true;
  }
  function setStrength(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Skin diffuse strength must be within [0,1]');
    uniform.value = value;
  }
  setStrength(strength);
  return { setStrength, get strength() { return uniform.value; }, materials: materials.size };
}
