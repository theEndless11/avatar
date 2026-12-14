import assert from 'node:assert/strict';
import * as THREE from './preview/vendor/three.module.js';
import { createBodyActions, solveArm } from './preview/body-actions.js';

function fixture() {
  const model = new THREE.Group();
  for (const name of ['Chest', 'Neck', 'Foot_l', 'Foot_r']) {
    const bone = new THREE.Bone(); bone.name = name; model.add(bone);
  }
  const chest = model.getObjectByName('Chest');
  chest.add(model.getObjectByName('Neck'));
  model.getObjectByName('Neck').position.y = 1.5;
  for (const side of ['l', 'r']) {
    const upper = new THREE.Bone(); upper.name = `UpperArm_${side}`;
    upper.position.set(side === 'l' ? .2 : -.2, 1.3, 0);
    const elbow = new THREE.Bone(); elbow.name = `Forearm_${side}`; elbow.position.y = -.3;
    const wrist = new THREE.Bone(); wrist.name = `Hand_${side}`; wrist.position.y = -.3;
    chest.add(upper); upper.add(elbow); elbow.add(wrist);
  }
  model.updateMatrixWorld(true);
  return model;
}
for (const side of ['l', 'r']) {
  const model = fixture();
  model.rotation.y = .7;
  model.position.set(.3, .2, -.4);
  model.updateMatrixWorld(true);
  const target = model.localToWorld(new THREE.Vector3(side === 'l' ? .2 : -.2, .75, .1));
  const result = solveArm(model, side, target);
  assert.ok(result.reached, JSON.stringify(result));
  assert.ok(model.getObjectByName(`UpperArm_${side === 'l' ? 'r' : 'l'}`).quaternion.equals(new THREE.Quaternion()));
}
const model = fixture();
assert.throws(() => solveArm(model, 'l', new THREE.Vector3(NaN, 0, 0)));
assert.throws(() => solveArm(model, 'l', new THREE.Vector3(), 2));
const actions = createBodyActions(model);
actions.setTarget('near', [.2, .75, .1]);
actions.setTarget('far', [10, 10, 10]);
assert.throws(() => actions.setTarget('bad', [NaN, 0, 0]));
assert.throws(() => actions.enqueue([{ type: 'walk', target: 'near' }]));
assert.throws(() => actions.enqueue([{ type: 'reach', target: 'near', side: 'bad' }]));
assert.throws(() => actions.enqueue([{ type: 'look_at', target: 'near' }, { type: 'reach', target: 'missing', side: 'l' }]));
assert.equal(actions.state.queued, 0, 'Queue validation must be atomic');
const feet = ['Foot_l', 'Foot_r'].map(name => model.getObjectByName(name).matrixWorld.toArray());
actions.enqueue([{ type: 'reach', target: 'near', side: 'l', duration: .5 }]);
for (let frame = 0; frame < 10; frame++) actions.update(.1);
const pose = model.getObjectByName('UpperArm_l').quaternion.clone();
for (let frame = 0; frame < 50; frame++) actions.update(0);
assert.ok(pose.angleTo(model.getObjectByName('UpperArm_l').quaternion) < 1e-6);
actions.interrupt();
for (let frame = 0; frame < 6; frame++) actions.update(.1);
assert.equal(actions.state.last.status, 'interrupted');
assert.ok(model.getObjectByName('UpperArm_l').quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
actions.enqueue([{ type: 'reach', target: 'far', side: 'l', duration: .5 }, { type: 'look_at', target: 'near', duration: .5 }]);
for (let frame = 0; frame < 18; frame++) actions.update(.1);
assert.equal(actions.state.last.reason, 'out-of-reach');
for (let frame = 0; frame < 20; frame++) actions.update(.1);
assert.equal(actions.state.last.type, 'look_at');
assert.equal(actions.state.last.status, 'completed');
model.updateMatrixWorld(true);
assert.deepEqual(['Foot_l', 'Foot_r'].map(name => model.getObjectByName(name).matrixWorld.toArray()), feet);
assert.throws(() => actions.update(NaN));
const movingModel = fixture();
const moving = createBodyActions(movingModel);
moving.setTarget('moving', [.2, .75, .1]);
const targetCopy = moving.getTarget('moving');
targetCopy[0] = 99;
assert.equal(moving.getTarget('moving')[0], .2);
assert.throws(() => moving.getTarget('missing'));
moving.enqueue([{ type: 'look_reach', target: 'moving', side: 'l', duration: 5 }]);
for (let frame = 0; frame < 10; frame++) moving.update(.1);
const pausedPose = movingModel.getObjectByName('UpperArm_l').quaternion.clone();
const oldTarget = moving.state.active.trackedTarget;
moving.setTarget('moving', [2, 1.5, 1]);
for (let frame = 0; frame < 10; frame++) moving.update(0);
assert.deepEqual(moving.state.active.trackedTarget, oldTarget);
assert.ok(movingModel.getObjectByName('UpperArm_l').quaternion.angleTo(pausedPose) < 1e-6);
moving.update(.1);
const tracked = moving.state.active.trackedTarget;
assert.ok(Math.hypot(...tracked.map((value, index) => value - oldTarget[index])) <= .080001);
assert.equal(moving.state.active.result.reached, false);
assert.equal(moving.state.active.result.reason, 'target-moving');
assert.ok(moving.state.active.result.errorMeters > 1);
moving.interrupt();
moving.setTarget('moving', [-2, 1, -1]);
moving.update(.1);
assert.deepEqual(moving.state.active.trackedTarget, tracked, 'Cancellation must freeze its tracked target');
const late = createBodyActions(fixture());
late.setTarget('object', [.2, .75, .1]);
late.enqueue([{ type: 'reach', target: 'object', side: 'l', duration: .5 }]);
for (let frame = 0; frame < 14; frame++) late.update(.1);
late.setTarget('object', [2, 2, 2]);
for (let frame = 0; frame < 5; frame++) late.update(.1);
assert.equal(late.state.last.reached, false);
assert.equal(late.state.last.reason, 'target-changed-during-recovery');
for (const side of ['l', 'r']) {
  const coordinatedModel = fixture();
  const coordinated = createBodyActions(coordinatedModel);
  coordinated.setTarget('object', [side === 'l' ? .2 : -.2, .75, .1]);
  assert.throws(() => coordinated.enqueue([{ type: 'look_reach', target: 'object' }]));
  coordinated.enqueue([{ type: 'look_reach', target: 'object', side, duration: .5 }]);
  coordinated.update(.1);
  const upper = coordinatedModel.getObjectByName(`UpperArm_${side}`);
  const neck = coordinatedModel.getObjectByName('Neck');
  assert.ok(neck.quaternion.angleTo(new THREE.Quaternion()) > .001);
  assert.ok(upper.quaternion.angleTo(new THREE.Quaternion()) < 1e-6, 'Head must lead the arm');
  for (let frame = 0; frame < 9; frame++) coordinated.update(.1);
  assert.ok(upper.quaternion.angleTo(new THREE.Quaternion()) > .05);
  assert.ok(neck.quaternion.angleTo(new THREE.Quaternion()) > .05, 'Look must hold during reach');
  assert.ok(coordinated.state.active.result.reached, JSON.stringify(coordinated.state));
  const frozen = [upper, neck].map(bone => bone.quaternion.toArray());
  coordinated.interrupt();
  coordinated.update(0);
  assert.deepEqual([upper, neck].map(bone => bone.quaternion.toArray()), frozen, 'Interrupt begins without a pose jump');
  for (let frame = 0; frame < 6; frame++) coordinated.update(.1);
  assert.equal(coordinated.state.last.status, 'interrupted');
  for (const name of ['Chest', 'Neck', `UpperArm_${side}`, `Forearm_${side}`]) {
    assert.ok(coordinatedModel.getObjectByName(name).quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  }
  coordinated.enqueue([{ type: 'look_reach', target: 'object', side, duration: .5 }]);
  for (let frame = 0; frame < 22; frame++) coordinated.update(.1);
  assert.equal(coordinated.state.last.status, 'completed');
}
console.log('Body actions: atomic queue, rotated-root reach, limits, pause, interrupt, sequence, recovery and unchanged feet pass.');
