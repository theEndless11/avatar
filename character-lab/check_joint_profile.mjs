import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from './preview/vendor/three.module.js';
import { readManifest } from './preview/rig-profile.js';
import { resolveJoint } from './preview/joint-profile.js';
import { createVoiceGestures } from './preview/voice-gestures.js';
import { createSecondaryMotion } from './preview/secondary-motion.js';

function loadRig(folder, combined) {
  const file = combined ? 'combined-lab.glb' : 'female-lab.glb';
  const { nodes, skins } = readManifest(readFileSync(new URL('./output/' + folder + '/' + file, import.meta.url)).buffer);
  const joints = new Set(skins.flatMap(s => s.joints));
  const objects = nodes.map((node, i) => {
    const obj = joints.has(i) ? new THREE.Bone() : new THREE.Group();
    obj.name = THREE.PropertyBinding.sanitizeNodeName(node.name || '');
    if (node.rotation) obj.quaternion.fromArray(node.rotation).normalize();
    if (node.translation) obj.position.fromArray(node.translation);
    if (node.scale) obj.scale.fromArray(node.scale);
    return obj;
  });
  nodes.forEach((node, i) => node.children?.forEach(child => objects[i].add(objects[child])));
  return new THREE.Group().add(...objects.filter(obj => !obj.parent));
}

const speech = { speaking: true, energy: 1, accent: 1 };
for (const folder of ['female-lab', 'identity-variant', 'combined-lab']) {
  test(folder + ' resolves both sides and restores gestures and shoulder motion', () => {
    const combined = folder === 'combined-lab';
    const model = loadRig(folder, combined);
    assert.equal(resolveJoint(model, 'head').name, combined ? 'Head' : 'head');
    assert.equal(resolveJoint(model, 'chest').name, combined ? 'Chest' : 'spine01');
    const arms = [];
    for (const side of ['left', 'right']) {
      const suffix = combined ? '_' + side[0] : side[0].toUpperCase();
      for (const [role, female, male] of [
        ['Clavicle', 'clavicle', 'Clavicle'], ['UpperArm', 'upperarm01', 'UpperArm'],
        ['Forearm', 'lowerarm01', 'Forearm'], ['Wrist', 'wrist', 'Hand'],
      ]) {
        const bone = resolveJoint(model, side + role);
        assert.equal(bone.name, (combined ? male : female) + suffix);
        if (role === 'UpperArm' || role === 'Forearm') arms.push(bone);
      }
    }
    const rest = arms.map(b => b.quaternion.clone());
    const gestures = createVoiceGestures(model);
    gestures.apply({ left: .7, right: 1 }, 1);
    arms.forEach((b, i) => assert.ok(b.quaternion.angleTo(rest[i]) > .1));
    gestures.beforeFrame();
    arms.forEach((b, i) => assert.ok(b.quaternion.equals(rest[i])));

    const heights = () => [arms[0], arms[2]].map(b => b.getWorldPosition(new THREE.Vector3()).y);
    const initial = heights();
    const motion = createSecondaryMotion(model);
    for (let i = 0; i < 60; i++) motion.update(1 / 60, speech);
    heights().forEach((y, i) => assert.ok(y > initial[i]));
    motion.reset();
    assert.deepEqual(heights(), initial);
  });
}

test('jointMap overrides defaults for both layers and ignores non-bones', () => {
  const model = new THREE.Group();
  const [arm, shoulder, customArm, customShoulder] = ['UpperArm_r', 'clavicle.L', 'armA', 'collar'].map(name => {
    const bone = new THREE.Bone();
    bone.name = name;
    model.add(bone);
    return bone;
  });
  model.name = 'head';
  model.userData.jointMap = { rightUpperArm: 'arm.A', leftClavicle: 'collar' };
  assert.equal(resolveJoint(model, 'head'), null);
  assert.equal(resolveJoint(model, 'rightUpperArm'), customArm);
  assert.equal(resolveJoint(model, 'leftClavicle'), customShoulder);
  createVoiceGestures(model).apply({ left: 0, right: 1 }, 1);
  createSecondaryMotion(model).update(1 / 60, speech);
  assert.equal(arm.rotation.z, 0);
  assert.equal(shoulder.rotation.z, 0);
  assert.ok(customArm.rotation.z > 0);
  assert.ok(customShoulder.rotation.z > 0);
});
