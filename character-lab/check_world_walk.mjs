import assert from 'node:assert/strict';
import { hierarchy } from './tools/world-fixture.mjs';
import { Group, Quaternion, Vector3 } from './preview/vendor/three.module.js';
import { createWorldWalk } from './preview/world-walk.js';

for (const id of ['combined-lab', 'female-lab']) {
  const model = hierarchy(id);
  const carrier = new Group();
  carrier.add(model);
  carrier.position.set(3, .2, -5);
  carrier.rotation.y = .91;
  const pair = (m, f) => ['L', 'R'].map(s => model.getObjectByName(
    id === 'combined-lab' ? m + '_' + s.toLowerCase() : f + s));
  const feet = pair('Foot', 'foot');
  const arms = [...pair('UpperArm', 'upperarm01'), ...pair('Forearm', 'lowerarm01')];
  const hands = pair('Hand', 'wrist');
  const world = o => o.getWorldPosition(new Vector3());
  const local = o => carrier.worldToLocal(world(o));
  const home = feet.map(local);
  const flat = feet.map(o => o.getWorldQuaternion(new Quaternion()).normalize());
  const walk = createWorldWalk(model);
  const pose = [];
  model.traverse(o => pose.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  function restored() {
    for (const [o, p, q, s] of pose) {
      assert.ok(o.position.equals(p) && o.quaternion.equals(q) && o.scale.equals(s), o.name);
    }
  }
  let previous = feet.map(world), maxSlip = 0, opposed = 0;
  const lifts = [0, 0], contacts = [0, 0];
  function frame(dt, speed, swingArms) {
    walk.beforeFrame();
    restored();
    carrier.translateZ(dt * speed);
    carrier.updateMatrix();
    const parent = carrier.matrix.clone();
    walk.update(dt, speed, swingArms);
    carrier.updateMatrix();
    assert.ok(parent.equals(carrier.matrix));
    assert.ok(model.position.lengthSq() === 0 && model.quaternion.w === 1);
    if (!swingArms) for (const a of arms) assert.ok(a.quaternion.equals(pose.find(([o]) => o === a)[2]));
    const now = feet.map(world);
    const slip = now.map((p, i) => p.distanceTo(previous[i]));
    maxSlip = Math.max(maxSlip, Math.min(...slip));
    const offsets = feet.map((o, i) => local(o).sub(home[i]));
    assert.ok(offsets.some(v => Math.abs(v.y) < 1e-6), 'both feet airborne');
    offsets.forEach(({ y }, i) => {
      assert.ok(y > -1e-6 && y < .15);
      if (Math.abs(y) < 1e-6) {
        const q = feet[i].getWorldQuaternion(new Quaternion()).normalize();
        assert.ok(flat[i].angleTo(q) < 1e-5, 'planted sole rotated');
      }
      lifts[i] = Math.max(lifts[i], y);
      if (speed && slip[i] < 1e-6) contacts[i]++;
    });
    if (swingArms && (local(hands[0]).z - local(hands[1]).z) * (offsets[0].z - offsets[1].z) < -.04) opposed++;
    previous = now;
  }
  for (let i = 0; i < 360; i++) frame(1 / 60, i < 90 ? .65 : i < 260 ? 1.3 : .9, true);
  for (let i = 0; i < 60; i++) frame(1 / 60, 0, true);
  restored();
  for (let i = 0; i < 70; i++) frame(1 / 30, 1.1, false);
  for (let i = 0; i < 30; i++) frame(1 / 30, 0, false);
  restored();
  assert.ok(maxSlip < 1e-6, 'support drift ' + maxSlip);
  assert.ok(contacts.every(n => n > 150) && lifts.every(h => h > .06));
  assert.ok(opposed > 140);
  // Restart before the settling step finishes.
  for (let i = 0; i < 300; i++) frame(1 / 60, i % 60 < 12 ? 0 : 1.45, true);
  assert.ok(maxSlip < 1e-6, 'restart drift ' + maxSlip);
  walk.beforeFrame();
  restored();
  // The layer must restore the incoming pose even when it changes per frame.
  arms[0].rotateZ(.19);
  const incoming = arms[0].quaternion.clone();
  walk.update(.016, 1);
  walk.beforeFrame();
  assert.ok(incoming.equals(arms[0].quaternion));
  console.log(id, { maxSlip, lifts, contacts, opposed });
}
