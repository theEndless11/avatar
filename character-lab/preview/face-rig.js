import * as THREE from './vendor/three.module.js';
import { createDentition, jawOffset, lipWeights, shadeMouthInterior } from './mouth.js';

export const faceControls = {
  jawOpen: 'Jaw opening', mouthClose: 'Lip closure', mouthRound: 'Lip rounding',
  mouthWide: 'Lip widening', smile: 'Smile', frown: 'Frown',
  browRaise: 'Raise brows', browConcern: 'Concerned brows',
};
export const facePoses = {
  Neutral: {}, 'Open / AA': { jawOpen: .65 },
  'Round / OO': { jawOpen: .25, mouthRound: .8 },
  'Wide / EE': { jawOpen: .15, mouthWide: .7 },
  'Closed / M': { mouthClose: .8 },
  Happy: { smile: .65, browRaise: .2 },
  Concerned: { frown: .4, browConcern: .65 },
};
const smooth = (low, high, value) => {
  const amount = THREE.MathUtils.clamp((value - low) / (high - low), 0, 1);
  return amount * amount * (3 - 2 * amount);
};
export function displacement(name, horizontal, height, depth) {
  const front = smooth(.105, .145, depth);
  const mouth = Math.exp(-((horizontal / .032) ** 4) - (((height - .3915) / .012) ** 4)) * front;
  const jaw = smooth(.335, .370, height) * (1 - smooth(.391, .392, height))
    * (1 - smooth(.045, .080, Math.abs(horizontal))) * smooth(.035, .12, depth);
  const corner = Math.exp(-(((Math.abs(horizontal) - .023) / .014) ** 2)
    - (((height - .3915) / .018) ** 2)) * front;
  const brow = Math.exp(-(((Math.abs(horizontal) - .029) / .023) ** 4)
    - (((height - .485) / .016) ** 4)) * smooth(.085, .13, depth);
  switch (name) {
    case 'jawOpen': return [0, -.018 * jaw, -.006 * jaw];
    case 'mouthClose': return [0, (.3915 - height) * .65 * mouth, .001 * mouth];
    case 'mouthRound': return [-horizontal * .28 * mouth, (height - .3915) * .18 * mouth, .007 * mouth];
    case 'mouthWide': return [horizontal * .23 * mouth, 0, -.002 * mouth];
    case 'smile': return [Math.sign(horizontal) * .003 * corner, .006 * corner, 0];
    case 'frown': return [0, -.004 * corner, 0];
    case 'browRaise': return [0, .007 * brow, 0];
    case 'browConcern': return [0, .006 * brow * (1 - smooth(.015, .043, Math.abs(horizontal))), 0];
    default: return [0, 0, 0];
  }
}
export function createFaceRig(model) {
  const targets = [];
  model.traverse(object => {
    if (!object.isMesh || !/Aster_Bust|Eyebrows/.test(object.name)) return;
    const geometry = object.geometry.clone();
    object.geometry = geometry;
    const positions = geometry.attributes.position;
    const originalNormals = geometry.attributes.normal;
    const lowerLip = lipWeights(geometry);
    if (/Aster_Bust/.test(object.name)) shadeMouthInterior(object);
    const relative = geometry.morphTargetsRelative;
    const existingCount = geometry.morphAttributes.position?.length ?? 0;
    geometry.morphAttributes.position ??= [];
    geometry.morphAttributes.normal ??= [];
    while (geometry.morphAttributes.normal.length < existingCount) {
      geometry.morphAttributes.normal.push(relative
        ? new THREE.Float32BufferAttribute(new Float32Array(positions.count * 3), 3)
        : originalNormals.clone());
    }
    for (const name of Object.keys(faceControls)) {
      const posed = positions.clone();
      const delta = new Float32Array(positions.count * 3);
      for (let index = 0; index < positions.count; index++) {
        const horizontal = positions.getX(index), height = positions.getY(index), depth = positions.getZ(index);
        let offset = displacement(name, horizontal, height, depth);
        if (name === 'jawOpen') {
          const lower = lowerLip.get(index) ?? (1 - smooth(.390, .400, height));
          const weight = lower * smooth(.335, .370, height)
            * (1 - smooth(.035, .075, Math.abs(horizontal))) * smooth(.035, .12, depth);
          offset = jawOffset(horizontal, height, depth).map(value => value * weight);
          const interior = (1 - smooth(.152, .157, depth)) * smooth(.125, .140, depth)
            * (1 - smooth(-.3, 0, originalNormals.getZ(index)))
            * (1 - smooth(.025, .038, Math.abs(horizontal)))
            * smooth(.375, .385, height) * (1 - smooth(.400, .410, height));
          offset[2] -= .010 * interior * lower;
        }
        for (let axis = 0; axis < 3; axis++) {
          delta[index * 3 + axis] = offset[axis];
          posed.array[index * 3 + axis] += offset[axis];
        }
      }
      const surface = new THREE.BufferGeometry();
      surface.setAttribute('position', posed);
      if (geometry.index) surface.setIndex(geometry.index);
      surface.computeVertexNormals();
      const normal = surface.attributes.normal.clone();
      if (relative) {
        for (let index = 0; index < normal.array.length; index++) normal.array[index] -= originalNormals.array[index];
      }
      const morph = relative ? new THREE.Float32BufferAttribute(delta, 3) : posed;
      morph.name = name;
      geometry.morphAttributes.position.push(morph);
      geometry.morphAttributes.normal.push(normal);
      surface.dispose();
    }
    object.updateMorphTargets();
    targets.push(object);
  });
  if (!targets.length) throw new Error('Aster face meshes were not found');
  const dentition = createDentition(model.getObjectByName('Character') ?? model);
  const weights = Object.fromEntries(Object.keys(faceControls).map(name => [name, 0]));
  return {
    targets, weights, dentition,
    set(values) {
      for (const name of Object.keys(weights)) {
        const value = values[name] ?? 0;
        weights[name] = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
      }
    },
    update() {
      dentition.update(weights.jawOpen * (1 - weights.mouthClose));
      for (const object of targets) {
        for (const [name, value] of Object.entries(weights)) {
          const weight = name === 'jawOpen' ? value * (1 - weights.mouthClose) : value;
          object.morphTargetInfluences[object.morphTargetDictionary[name]] = weight;
        }
      }
    },
  };
}
