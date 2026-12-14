import * as THREE from './vendor/three.module.js';

export function createArticulationGaze(model) {
  model.updateMatrixWorld(true);
  const eyes = [];
  model.traverse(object => {
    if (/^Eye_[LR]$/.test(object.name)) eyes.push({object, rest:object.quaternion.clone()});
  });
  if (eyes.length !== 2) throw new Error('Expected two separately pivoted eyes.');
  const forward = new THREE.Vector3(0, 0, 1);
  const direction = new THREE.Vector3();
  const center = new THREE.Vector3();
  const parentRotation = new THREE.Quaternion();
  const correction = new THREE.Quaternion();
  const target = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const maximumAngle = .12;
  function reset() {
    for (const eye of eyes) eye.object.quaternion.copy(eye.rest);
    model.updateMatrixWorld(true);
  }
  function update(point, delta, enabled = true) {
    if (!enabled) { reset(); return; }
    if (!point?.isVector3 || !point.toArray().every(Number.isFinite)) return;
    const amount = 1 - Math.exp(-12 * Math.max(0, Math.min(.05, Number.isFinite(delta) ? delta : 0)));
    model.updateMatrixWorld(true);
    for (const eye of eyes) {
      eye.object.getWorldPosition(center);
      direction.copy(point).sub(center);
      if (direction.lengthSq() < 1e-8) continue;
      direction.normalize();
      correction.setFromUnitVectors(forward, direction);
      const angle = correction.angleTo(identity);
      if (angle > maximumAngle) {
        target.copy(identity).slerp(correction, maximumAngle / angle);
        correction.copy(target);
      }
      eye.object.parent.getWorldQuaternion(parentRotation);
      target.copy(parentRotation).invert().multiply(correction).multiply(parentRotation).multiply(eye.rest);
      eye.object.quaternion.slerp(target, amount);
    }
    model.updateMatrixWorld(true);
  }
  return {eyes, update, reset, maximumAngle};
}
