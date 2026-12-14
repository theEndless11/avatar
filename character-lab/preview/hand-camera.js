import * as THREE from './vendor/three.module.js';

export function frameHand(model, side, camera) {
  if (!['l', 'r'].includes(side)) throw new Error('Unknown hand');
  model.updateMatrixWorld(true);
  const position = name => {
    const bone = model.getObjectByName(name);
    if (!bone?.isBone) throw new Error(`Missing hand landmark: ${name}`);
    return bone.getWorldPosition(new THREE.Vector3());
  };
  const wrist = position(`Hand_${side}`);
  const points = [wrist];
  for (let digit = 1; digit <= 5; digit++) for (let segment = 1; segment <= 3; segment++) {
    points.push(position(`Finger${digit}_${segment}_${side}`));
  }
  const center = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
  const radius = Math.max(...points.map(point => point.distanceTo(center))) + .035;
  const forward = position(`Finger3_1_${side}`).sub(wrist).normalize();
  const across = position(`Finger5_1_${side}`).sub(position(`Finger2_1_${side}`)).normalize();
  const normal = new THREE.Vector3().crossVectors(forward, across).multiplyScalar(side === 'l' ? -1 : 1);
  if (normal.lengthSq() < 1e-8) normal.set(0, 0, 1);
  normal.normalize();
  const vertical = THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2;
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  const distance = radius / Math.sin(Math.min(vertical, horizontal));
  return { target: center, position: center.clone().addScaledVector(normal, distance) };
}
