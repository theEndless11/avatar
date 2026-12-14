import * as THREE from './vendor/three.module.js';

export const articulationControls = {
  jaw: 'Jaw opening', seal: 'Lip seal', pucker: 'Lip pucker', stretch: 'Lip stretch',
  upper: 'Upper lip lift', lower: 'Lower lip drop', smile: 'Smile',
  tongueLift: 'Tongue tip lift', tongueRetract: 'Tongue retraction'
};
export const articulationPoses = {
  Neutral: {}, 'Jaw 25%': { jaw: .25 }, 'Jaw 50%': { jaw: .5 },
  'Jaw 100%': { jaw: 1 }, 'Seal + jaw 50%': { jaw: .5, seal: 1 },
  Rounded: { jaw: .25, pucker: .7 }, Wide: { jaw: .25, stretch: .7 },
  'Smile + jaw': { jaw: .5, smile: .6 }, 'Lip separation': { upper: .5, lower: .5 },
  'Closed smile': { jaw: .25, seal: 1, smile: .7 },
  'Tongue lift': { jaw: .6, tongueLift: 1 }, 'Tongue retract': { jaw: .6, tongueRetract: 1 },
  'Open vowel study': { jaw: .7, upper: .6, lower: .2 }
};

export function createArticulationRig(model, { deferSkinUpdate = false } = {}) {
  const jaw = model.getObjectByName('Jaw');
  if (!jaw?.isBone) throw new Error('The articulation asset is missing its jaw bone.');
  const rest = jaw.quaternion.clone();
  const meshes = [];
  const tongues = [];
  const skeletons = new Set();
  model.traverse(object => {
    if (object.morphTargetDictionary?.LipSeal_0 !== undefined) meshes.push(object);
    if (object.morphTargetDictionary?.TongueTipLift !== undefined) tongues.push(object);
    if (object.isSkinnedMesh) skeletons.add(object.skeleton);
  });
  if (!meshes.length) throw new Error('Lip corrective shapes are missing.');
  if (!tongues.length || tongues.some(mesh => mesh.morphTargetDictionary.TongueRetract === undefined)) throw new Error('Tongue corrective shapes are missing.');
  const weights = Object.fromEntries(Object.keys(articulationControls).map(name => [name, 0]));
  const rotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(1, 0, 0);
  function update() {
    jaw.quaternion.copy(rest).multiply(rotation.setFromAxisAngle(axis, weights.jaw * .18));
    const position = weights.jaw * 2;
    const shapes = {
      LipSeal_0: weights.seal * Math.max(0, 1 - position),
      LipSeal_1: weights.seal * (1 - Math.abs(position - 1)),
      LipSeal_2: weights.seal * Math.max(0, position - 1),
      LipSealSmile_0: weights.seal * weights.smile * Math.max(0, 1 - position),
      LipSealSmile_1: weights.seal * weights.smile * (1 - Math.abs(position - 1)),
      LipSealSmile_2: weights.seal * weights.smile * Math.max(0, position - 1),
      LipPucker: weights.pucker * (1 - weights.seal) * Math.max(0, 1 - position),
      LipPucker_1: weights.pucker * (1 - weights.seal) * (1 - Math.abs(position - 1)),
      LipPucker_2: weights.pucker * (1 - weights.seal) * Math.max(0, position - 1),
      LipStretch: weights.stretch * (1 - weights.seal),
      UpperLipRaise: weights.upper * (1 - weights.seal), LowerLipDepress: weights.lower * (1 - weights.seal), Smile: weights.smile * (1 - weights.seal)
    };
    for (const mesh of meshes) for (const [name, weight] of Object.entries(shapes)) {
      mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]] = weight;
    }
    for (const mesh of tongues) {
      mesh.morphTargetInfluences[mesh.morphTargetDictionary.TongueTipLift] = weights.tongueLift;
      mesh.morphTargetInfluences[mesh.morphTargetDictionary.TongueRetract] = weights.tongueRetract;
    }
    if (!deferSkinUpdate) {
      model.updateMatrixWorld(true);
      for (const skeleton of skeletons) skeleton.update();
    }
  }
  return {
    jaw, meshes, weights, update,
    set(values = {}) {
      for (const name of Object.keys(weights)) weights[name] = Number.isFinite(values[name]) ? THREE.MathUtils.clamp(values[name], 0, 1) : 0;
      update();
    }
  };
}
