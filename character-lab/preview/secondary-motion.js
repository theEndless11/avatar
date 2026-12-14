import * as THREE from './vendor/three.module.js';
import { resolveJoint } from './joint-profile.js';

const clamp = THREE.MathUtils.clamp;
const unit = value => Number.isFinite(value) ? clamp(value, 0, 1) : 0;

export function createSecondaryMotion(model) {
  const springs = [];
  function bind(role, axis, lift, limit, frequency) {
    const bone = resolveJoint(model, role);
    if (!bone) return;
    springs.push({
      bone, axis, lift, limit, frequency, angle: 0, speed: 0, sampled: false, active: false,
      previous: new THREE.Quaternion(), base: new THREE.Quaternion(), applied: new THREE.Quaternion(),
    });
  }
  for (const side of ['left', 'right']) {
    // Local +Z raises the left clavicle. Wrist flexion follows arm swings.
    bind(side + 'Clavicle', new THREE.Vector3(0, 0, 1), side === 'left' ? .011 : -.011, .016, 18);
    bind(side + 'Wrist', new THREE.Vector3(1, 0, 0), 0, .032, 23);
  }
  const world = new THREE.Quaternion(), rotation = new THREE.Quaternion();

  function beforeFrame() {
    for (const s of springs) {
      // A seek or mixer write may already have replaced our pose.
      if (s.active && s.bone.quaternion.equals(s.applied)) s.bone.quaternion.copy(s.base);
      s.active = false;
    }
  }

  function reset() {
    beforeFrame();
    for (const s of springs) {
      s.angle = s.speed = 0;
      s.sampled = false;
    }
  }

  function update(deltaSeconds, { energy, accent, speaking } = {}) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) throw new RangeError('Invalid secondary motion delta');
    beforeFrame();
    if (deltaSeconds > .25) return reset();
    const drive = speaking ? .55 * unit(energy) + .45 * unit(accent) : 0;
    const steps = Math.ceil(deltaSeconds * 120);
    const dt = deltaSeconds / Math.max(steps, 1);

    // Sample all primary rotations before any parent offsets reach the wrists.
    for (const s of springs) {
      if (!steps) continue;
      s.bone.getWorldQuaternion(world).normalize();
      let rate = 0;
      if (s.sampled) {
        rotation.copy(s.previous).invert().multiply(world);
        // Project the shortest small-angle rotation onto the local hinge.
        rate = 2 * Math.sign(rotation.w) * s.axis.dot(rotation) / deltaSeconds;
      }
      s.previous.copy(world);
      s.sampled = true;
      const lag = s.lift ? .004 : .009;
      const target = clamp(s.lift * drive - lag * rate, -s.limit, s.limit);
      // Damped angular spring, semi-implicit Euler at <= 1/120 s.
      const w = s.frequency;
      for (let i = 0; i < steps; i++) {
        s.speed += (w * w * (target - s.angle) - 1.5 * w * s.speed) * dt;
        s.angle += s.speed * dt;
        if (Math.abs(s.angle) > s.limit) {
          s.angle = Math.sign(s.angle) * s.limit;
          s.speed = 0;
        }
      }
      if (Math.abs(s.angle) < 1e-7 && Math.abs(s.speed) < 1e-6) s.angle = s.speed = 0;
    }
    for (const s of springs) {
      if (!s.angle) continue;
      s.base.copy(s.bone.quaternion);
      s.bone.quaternion.multiply(rotation.setFromAxisAngle(s.axis, s.angle));
      s.applied.copy(s.bone.quaternion);
      s.active = true;
    }
  }
  return { beforeFrame, update, reset };
}
