import { Quaternion, Euler } from './vendor/three.module.js';

export function withReplyMotion(layer, model) {
  const chest = model.getObjectByName('spine01');
  if (!chest?.isBone) return layer;
  const base = new Quaternion(), applied = new Quaternion();
  let offset = false;
  function beforeFrame() {
    layer.beforeFrame();
    if (offset && chest.quaternion.equals(applied)) chest.quaternion.copy(base);
    offset = false;
  }
  function setBones(sample, time = 0) {
    beforeFrame();
    const onset = Math.sin(Math.PI * Math.min(1, time / .52));
    const pitch = .021 * onset + .25 * sample.head[0];
    const yaw = .65 * sample.head[1];
    const parent = chest.parent.getWorldQuaternion(new Quaternion());
    const frame = model.getWorldQuaternion(new Quaternion());
    const local = parent.invert().multiply(frame);
    const tilt = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0));
    base.copy(chest.quaternion);
    applied.copy(local).multiply(tilt).multiply(local.invert()).multiply(base);
    chest.quaternion.copy(applied);
    offset = true;
    layer.setBones({ ...sample, gaze: [sample.gaze[0] - yaw, sample.gaze[1] - pitch] });
  }
  return { beforeFrame, setFace: layer.setFace, setBones, get active() { return layer.active; },
    clear() { beforeFrame(); layer.clear(); } };
}
