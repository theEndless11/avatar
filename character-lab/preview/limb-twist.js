import * as THREE from './vendor/three.module.js';

export function distributeLimbTwist(first, second, restRotation, firstShare = .5) {
  if (!first || !second || second.parent !== first || !restRotation ||
      !Number.isFinite(firstShare) || firstShare < 0 || firstShare > 1) {
    throw new Error('Twist distribution requires a direct bone pair and a share in [0, 1]');
  }
  if (Math.hypot(second.position.x, second.position.z) > 1e-5) {
    throw new Error('Split bone must lie on its parent local Y axis');
  }
  if (![...first.quaternion.toArray(), ...second.quaternion.toArray(), ...restRotation.toArray()].every(Number.isFinite)) {
    throw new Error('Non-finite limb rotation');
  }
  first.updateWorldMatrix(true, true);
  const distalWorld = second.getWorldQuaternion(new THREE.Quaternion()).normalize();
  const delta = restRotation.clone().invert().multiply(first.quaternion).normalize();
  const twist = new THREE.Quaternion(0, delta.y, 0, delta.w);
  if (twist.lengthSq() < 1e-12) return 0;
  twist.normalize();
  if (twist.w < 0) twist.set(-twist.x, -twist.y, -twist.z, -twist.w);
  const swing = delta.clone().multiply(twist.clone().invert());
  const retained = new THREE.Quaternion().slerp(twist, firstShare);
  first.quaternion.copy(restRotation).multiply(swing).multiply(retained).normalize();
  first.updateWorldMatrix(true, false);
  const parentWorld = first.getWorldQuaternion(new THREE.Quaternion()).normalize();
  second.quaternion.copy(parentWorld.invert().multiply(distalWorld)).normalize();
  second.updateWorldMatrix(false, true);
  return twist.angleTo(new THREE.Quaternion()) * (1 - firstShare);
}
