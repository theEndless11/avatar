import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createArticulationRig } from './preview/articulation-rig.js';

function fixture(deferSkinUpdate) {
  const model = new THREE.Group();
  const jaw = new THREE.Bone();
  jaw.name = 'Jaw';
  model.add(jaw);
  const skeleton = new THREE.Skeleton([jaw]);
  const names = ['LipSeal_0', 'LipSeal_1', 'LipSeal_2', 'LipSealSmile_0', 'LipSealSmile_1', 'LipSealSmile_2', 'LipPucker', 'LipPucker_1', 'LipPucker_2', 'LipStretch', 'UpperLipRaise', 'LowerLipDepress', 'Smile', 'TongueTipLift', 'TongueRetract'];
  const meshes = Array.from({ length: 8 }, () => {
    const mesh = new THREE.SkinnedMesh();
    mesh.skeleton = skeleton;
    mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]));
    mesh.morphTargetInfluences = names.map(() => 0);
    model.add(mesh);
    return mesh;
  });
  let updates = 0;
  let matrixUpdates = 0;
  const update = skeleton.update.bind(skeleton);
  skeleton.update = () => { updates++; update(); };
  const updateMatrixWorld = model.updateMatrixWorld.bind(model);
  model.updateMatrixWorld = force => { matrixUpdates++; updateMatrixWorld(force); };
  const rig = createArticulationRig(model, { deferSkinUpdate });
  model.traverse = () => { throw new Error('Runtime must not rediscover the rig.'); };
  return { model, jaw, skeleton, meshes, rig, counts: () => ({ updates, matrixUpdates }) };
}

const immediate = fixture(false);
const deferred = fixture(true);
for (let frame = 0; frame < 120; frame++) {
  const pose = { jaw: (frame % 20) / 20, seal: frame % 2, smile: .3, pucker: .4, tongueLift: .2 };
  immediate.model.position.y = deferred.model.position.y = frame / 120;
  immediate.rig.set(pose);
  deferred.rig.set(pose);
  assert.deepEqual(deferred.jaw.quaternion.toArray(), immediate.jaw.quaternion.toArray());
  assert.deepEqual(deferred.meshes.map(mesh => mesh.morphTargetInfluences), immediate.meshes.map(mesh => mesh.morphTargetInfluences));
  assert.deepEqual(deferred.counts(), { updates: frame, matrixUpdates: frame });
  deferred.model.updateMatrixWorld(true);
  deferred.skeleton.update();
  assert.deepEqual(deferred.skeleton.boneMatrices, immediate.skeleton.boneMatrices);
}
assert.deepEqual(immediate.counts(), { updates: 120, matrixUpdates: 120 });
assert.deepEqual(deferred.counts(), immediate.counts());
console.log('Articulation runtime: cached unique skeletons, deferred updates, and 120-frame pose equivalence pass.');
