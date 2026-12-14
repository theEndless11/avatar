import * as THREE from './vendor/three.module.js';

export function createCharacterPerformanceLayer(model, face) {
  const joints = ['head', 'eye.L', 'eye.R'].map(name => model.getObjectByName(name) || model.getObjectByName(name.replaceAll('.', '')));
  if (joints.some(joint => !joint?.isBone)) throw new Error('Performance layer requires head and eye joints');
  const saved = new Map();
  let active = false;
  function validate(sample) {
    if (!sample?.expression || !Array.isArray(sample.gaze) || sample.gaze.length !== 2
        || !Array.isArray(sample.head) || sample.head.length !== 3
        || ![...['Smile', 'BrowRaise', 'BrowFrown'].map(name => sample.expression[name]), sample.blink,
          ...sample.gaze, ...sample.head].every(Number.isFinite)
        || [...Object.values(sample.expression), sample.blink].some(value => value < 0 || value > 1)
        || sample.gaze.some((value, index) => Math.abs(value) > [.12, .10][index])
        || sample.head.some((value, index) => Math.abs(value) > [.15, .20, .10][index])) {
      throw new Error('Invalid character performance sample');
    }
  }
  function beforeFrame() {
    for (const [joint, rotations] of saved) {
      if (joint.quaternion.equals(rotations.applied)) joint.quaternion.copy(rotations.base);
    }
    saved.clear();
  }
  function setFace(sample) {
    validate(sample);
    for (const name of ['Smile', 'BrowRaise', 'BrowFrown']) face.setShape(name, sample.expression[name] ?? 0);
    face.setAutoBlink(false);
    face.setBlinkPose(sample.blink);
    active = true;
  }
  function rotate(joint, rotation) {
    const base = joint.quaternion.clone();
    joint.parent.updateWorldMatrix(true, false);
    const parent = joint.parent.getWorldQuaternion(new THREE.Quaternion());
    const frame = model.getWorldQuaternion(new THREE.Quaternion());
    const delta = rotation.clone();
    delta.premultiply(frame).multiply(frame.clone().invert());
    joint.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
    saved.set(joint, { base, applied: joint.quaternion.clone() });
    joint.updateWorldMatrix(false, true);
  }
  function setBones(sample) {
    validate(sample);
    beforeFrame();
    const headRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...sample.head, 'XYZ'));
    const gazeRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(sample.gaze[1], sample.gaze[0], 0, 'XYZ'));
    rotate(joints[0], headRotation);
    const eyeRotation = gazeRotation.multiply(headRotation.clone().invert());
    for (const eye of joints.slice(1)) rotate(eye, eyeRotation);
  }
  function clear() {
    beforeFrame();
    if (!active) return;
    face.setBlinkPose(null);
    for (const name of ['Smile', 'BrowRaise', 'BrowFrown', 'BlinkL', 'BlinkR']) face.setShape(name, 0);
    active = false;
  }
  return { beforeFrame, setFace, setBones, clear, get active() { return active; } };
}
