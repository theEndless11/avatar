import { Quaternion, Vector3 } from './vendor/three.module.js';
import { resolveJoint } from './joint-profile.js';

function findEye(model, side) {
  // Female_Eye_L/R are skinned surfaces. GLTFLoader strips dots from eye.L/R.
  const mapped = resolveJoint(model, side + 'Eye');
  if (mapped) return mapped;
  const suffix = side[0];
  let bone, pivot;
  model.traverse(node => {
    const name = node.name.toLowerCase().replace(/[._ -]/g, '');
    if (name !== 'eye' + suffix && name !== side + 'eye') return;
    if (node.isBone) bone = node;
    else if (!node.isSkinnedMesh && node.name === 'Eye_' + suffix.toUpperCase()) pivot = node;
  });
  return bone || pivot;
}

// Bind in the neutral pose, with model +Z facing the viewer. Call beforeFrame
// before animation sampling and update after all head and eye layers.
export function createSocialGaze(model) {
  const pair = ['left', 'right'].map(side => findEye(model, side));
  if (!pair.every(Boolean) || pair[0] === pair[1]) return { beforeFrame() {}, update() {} };

  const neutral = model.getWorldQuaternion(new Quaternion());
  const eyes = pair.map(node => {
    // The two eye bones have different local axes. Recover a common viewing
    // frame from each animated orientation, including any head movement.
    const alignment = node.getWorldQuaternion(new Quaternion()).invert().multiply(neutral);
    return {
      node, alignment, inverse: alignment.clone().invert(),
      base: new Quaternion(), applied: new Quaternion(), offset: new Quaternion(),
      active: false,
    };
  });
  const cameraPosition = new Vector3(), ray = new Vector3(), forward = new Vector3(0, 0, 1);
  const view = new Quaternion(), target = new Quaternion(), identity = new Quaternion();
  const limit = .12;

  function beforeFrame() {
    for (const eye of eyes) {
      if (eye.active && eye.node.quaternion.equals(eye.applied)) {
        eye.node.quaternion.copy(eye.base);
        eye.node.updateWorldMatrix(true, false);
      }
      eye.active = false;
    }
  }

  // Hold discrete targets between saccades. Strong syllables bring the
  // gaze back to the listener without following audio amplitude every frame.
  let remaining = 1.45, glance = 0, x = 0, y = 0;
  function advance(dt, frame) {
    remaining -= dt;
    const away = x !== 0;
    if (!away && frame?.accent > .55) remaining = Math.max(remaining, .25);
    if (remaining > 0 && !(away && frame?.accent > .55)) return;
    if (away) {
      x = y = 0;
      remaining = (frame ? 1.12 : 2.05) + .23 * (glance % 4);
    } else {
      const direction = frame && Math.abs(frame.right - frame.left) > .12
        ? Math.sign(frame.right - frame.left) : (glance % 2 ? -1 : 1);
      x = direction * (frame ? .079 : .047);
      y = glance % 3 === 1 ? .016 : -.028;
      remaining = frame?.energy > .25 ? .32 : .54;
      glance++;
    }
  }

  function update(dt, camera, frame = null) {
    if (!Number.isFinite(dt) || dt <= 0 || !camera?.getWorldPosition) return;
    camera.getWorldPosition(cameraPosition);
    if (!Number.isFinite(cameraPosition.lengthSq())) return;
    beforeFrame();
    dt = Math.min(dt, .1);
    advance(dt, frame);
    const blend = 1 - Math.exp(-32 * dt);
    for (const eye of eyes) {
      const { node, alignment, offset } = eye;
      node.getWorldPosition(ray);
      node.getWorldQuaternion(view).multiply(alignment).invert();
      ray.subVectors(cameraPosition, ray).applyQuaternion(view);
      target.identity();
      if (ray.z > 0 && Number.isFinite(ray.lengthSq()) && ray.lengthSq() > 1e-10) {
        ray.normalize();
        ray.x += x;
        ray.y += y;
        target.setFromUnitVectors(forward, ray.normalize());
        const angle = target.angleTo(identity);
        if (angle > limit) target.slerp(identity, 1 - limit / angle);
      }
      offset.slerp(target, blend);
      eye.base.copy(node.quaternion);
      eye.applied.copy(eye.base).multiply(alignment).multiply(offset).multiply(eye.inverse);
      node.quaternion.copy(eye.applied);
      node.updateWorldMatrix(false, false);
      eye.active = true;
    }
  }
  return { beforeFrame, update };
}
