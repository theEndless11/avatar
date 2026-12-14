import * as THREE from './vendor/three.module.js';
import { createSupportDrift } from './support-drift.js';

export function createFemaleSupport(model, carrier) {
  if (model.parent !== carrier) throw new Error('Support correction requires the model carrier');
  carrier.updateWorldMatrix(true, false);
  carrier.updateMatrixWorld(true);
  const feet = ['L', 'R'].map(side => {
    const bone = model.getObjectByName(`foot.${side}`) || model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`foot.${side}`));
    if (!bone?.isBone) throw new Error(`Missing foot.${side}`);
    return { bone, restHeight: bone.getWorldPosition(new THREE.Vector3()).y - carrier.position.y };
  });
  const controller = createSupportDrift();
  const point = new THREE.Vector3();
  function sample() {
    carrier.updateWorldMatrix(true, false);
    carrier.updateMatrixWorld(true);
    return feet.map(({ bone, restHeight }) => {
      bone.getWorldPosition(point);
      return { x: point.x - carrier.position.x, z: point.z - carrier.position.z, height: point.y - carrier.position.y - restHeight };
    });
  }
  function apply() {
    carrier.position.x = controller.state.x;
    carrier.position.z = controller.state.z;
    carrier.updateWorldMatrix(true, false);
    carrier.updateMatrixWorld(true);
  }
  function reset(options) { controller.reset(options); apply(); }
  function update(delta) {
    const state = controller.update(delta, sample());
    apply();
    return state;
  }
  return { sample, update, reset, get state() { return controller.state; } };
}
