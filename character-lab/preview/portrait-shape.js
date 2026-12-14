import { Box3, MathUtils, Vector3 } from './vendor/three.module.js';

// Both eyes and the skin share GLB rest coordinates. Fit the portrait's
// millimetre masks to the eyes independently of body height and vertex order.
export function portraitFrame(model) {
  const eyes = ['L', 'R'].map(side => model.getObjectByName('Female_Eye_' + side)?.geometry)
    .filter(Boolean).map(g => new Box3().setFromBufferAttribute(g.attributes.position));
  if (!eyes.length) return;
  const [a, b] = eyes.map(box => box.getCenter(new Vector3()));
  const center = b ? a.clone().lerp(b, .5) : new Vector3(0, a.y, a.z);
  const diameter = eyes.reduce((sum, box) => sum + box.max.x - box.min.x, 0) / eyes.length;
  const span = b ? Math.abs(a.x - b.x) : 2 * Math.abs(a.x);
  if (!(diameter > 0 && span > diameter && span < 4 * diameter)) return;
  const unit = .5 * (span / 60 + diameter / 30.51);
  const front = eyes.reduce((sum, box) => sum + box.max.z, 0) / eyes.length;
  const origin = new Vector3(center.x, center.y - 58.784 * unit, front - 132.317 * unit);
  // The lip seam follows the bite, even when the head moves relative to the body.
  const upper = model.getObjectByName('Female_UpperTeeth')?.geometry;
  const lower = model.getObjectByName('Female_LowerTeeth')?.geometry;
  let lipOffset = 0;
  if (upper && lower) {
    const top = new Box3().setFromBufferAttribute(upper.attributes.position).min.y;
    const bottom = new Box3().setFromBufferAttribute(lower.attributes.position).max.y;
    lipOffset = MathUtils.clamp((origin.y - (top + bottom) / 2) / unit - .5, -4, 4);
  }
  return { origin, unit, lipOffset };
}

// Move a little of each authored blink into neutral. At weight one the
// base plus remaining displacement still reaches the original closed pose.
function settleLids(g, indices) {
  for (const kind of ['position', 'normal']) {
    const base = g.attributes[kind];
    if (!base || !g.morphAttributes[kind]) continue;
    for (const index of indices) {
      const delta = g.morphAttributes[kind][index];
      if (!delta) continue;
      for (let i = 0; i < base.count; i++) {
        for (let axis = 0; axis < 3; axis++) {
          const d = delta.getComponent(i, axis);
          if (!d) continue;
          base.setComponent(i, axis, base.getComponent(i, axis) + .06 * d);
          delta.setComponent(i, axis, .94 * d);
        }
      }
      delta.needsUpdate = true;
    }
    base.needsUpdate = true;
  }
}

export function roundPortrait(mesh, { origin, unit }) {
  const g = mesh.geometry, p = g.attributes.position;
  const smooth = MathUtils.smoothstep;
  const indices = ['BlinkL', 'BlinkR'].map(name => mesh.morphTargetDictionary?.[name]);
  const lids = indices.map(i => g.morphAttributes.position?.[i]);
  const hasLids = g.morphTargetsRelative && lids.every(Boolean);
  for (let i = 0; i < p.count; i++) {
    const y = (p.getY(i) - origin.y) / unit;
    if (y <= -63 || y >= 50) continue;
    if (hasLids && lids.some(a => a.getX(i) || a.getY(i) || a.getZ(i))) continue;
    const x = (p.getX(i) - origin.x) / unit;
    const z = (p.getZ(i) - origin.z) / unit;
    const w = Math.abs(x);
    const side = smooth(w, 29, 51) * (1 - smooth(w, 68, 82)) * smooth(z, 25, 78);
    // Keep the volume high on the cheek and soften the mandibular angle.
    const jaw = side * smooth(y, -36, 5) * (1 - smooth(y, 6, 35));
    const corner = side * smooth(y,-62,-32) * (1-smooth(y,-22,2));
    const cheek = smooth(y, -22, 19) * (1 - smooth(y, 22, 40))
      * smooth(w, 26, 41) * (1 - smooth(w, 49, 69)) * smooth(z, 76, 119);
    const nose = smooth(y, 20, 24) * (1 - smooth(y, 28, 50))
      * (1 - smooth(w, 13, 27)) * smooth(z, 140, 152);
    p.setX(i, p.getX(i) + unit * (Math.sign(x) * (1.35 * jaw + 1.2 * cheek - 2.85 * corner) - .13 * x * nose));
    p.setY(i,p.getY(i)+unit*1.15*corner);
    p.setZ(i, p.getZ(i) + unit * (3.2 * cheek - 2 * nose));
  }
  if (hasLids) settleLids(g, indices);
  p.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}
