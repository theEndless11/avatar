import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from './preview/vendor/three.module.js';
import { createCharacterPerformanceLayer } from './preview/character-performance-layer.js';
import { createFemalePerformance } from './preview/female-performance.js';
import { createFemalePlayback } from './preview/female-playback.js';

const shapeNames = ['Smile', 'BrowRaise', 'BrowFrown', 'BlinkL', 'BlinkR',
  'LipSeal', 'LipPucker', 'LipStretch', 'TongueLift', 'TongueRetract',
  'UpperLipRaise', 'UpperInnerLip', 'TongueLower', 'LowerLipRoll', 'LipFunnel',
  'CheekRaiseL', 'CheekRaiseR', 'LidTightenL', 'LidTightenR', 'JawCheekCorrective'];

function sample() {
  return { expression: { Smile: .7, BrowRaise: .3, BrowFrown: .1 },
    blink: .8, gaze: [.12, -.09], head: [.08, -.12, .04] };
}

function fixture() {
  const carrier = new THREE.Group();
  carrier.rotation.set(.17, -.23, .06);
  const model = new THREE.Group();
  model.rotation.set(-.1, .2, .07);
  carrier.add(model);
  const neck = new THREE.Bone();
  neck.name = 'neck';
  neck.rotation.set(.12, -.08, .03);
  model.add(neck);
  const joints = ['head', 'eye.L', 'eye.R', 'jaw'].map((name, index) => {
    const joint = new THREE.Bone();
    joint.name = name;
    joint.rotation.set(.02 * (index + 1), -.03 * index, .01 * index);
    return joint;
  });
  neck.add(joints[0]);
  joints[0].add(...joints.slice(1));
  const meshes = Array.from({ length: 2 }, () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.morphAttributes.position = shapeNames.map(name => {
      const attribute = new THREE.Float32BufferAttribute([0, .01, 0], 3);
      attribute.name = name;
      return attribute;
    });
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    model.add(mesh);
    return mesh;
  });
  carrier.updateMatrixWorld(true);
  const face = createFemalePerformance(model);
  const layer = createCharacterPerformanceLayer(model, face);
  return { carrier, model, joints, meshes, face, layer };
}

function rotations(rig) {
  return rig.joints.map(joint => joint.quaternion.toArray());
}

test('GLTFLoader-sanitized eye names use the same adapter', () => {
  const rig = fixture();
  for (const joint of rig.joints) joint.name = joint.name.replaceAll('.', '');
  const layer = createCharacterPerformanceLayer(rig.model, rig.face);
  layer.setFace(sample());
  layer.setBones(sample());
  layer.clear();
  assert.equal(layer.active, false);
});

test('authored short blink reaches complete closure without another smoothing filter', () => {
  const rig = fixture();
  rig.layer.setFace({ ...sample(), blink: 1 });
  rig.face.update(1 / 60, 2.1);
  assert.equal(rig.face.state.shapes.BlinkL, 1);
  assert.equal(rig.face.state.shapes.BlinkR, 1);
  rig.layer.setFace({ ...sample(), blink: 0 });
  rig.face.update(1 / 60, 2.3);
  assert.equal(rig.face.state.shapes.BlinkL, 0);
  assert.equal(rig.face.state.shapes.BlinkR, 0);
});

test('eyes counter-rotate an added nod instead of dragging a held gaze with the head', () => {
  const rig = fixture();
  const eyes = rig.joints.slice(1, 3);
  const worldBefore = eyes.map(eye => eye.getWorldQuaternion(new THREE.Quaternion()));
  const headBefore = rig.joints[0].quaternion.clone();
  rig.layer.setBones({ ...sample(), gaze: [0, 0] });
  assert.ok(rig.joints[0].quaternion.angleTo(headBefore) > .01);
  eyes.forEach((eye, index) => closeRotation(eye.getWorldQuaternion(new THREE.Quaternion()), worldBefore[index]));
  rig.layer.beforeFrame();
  eyes.forEach((eye, index) => closeRotation(eye.getWorldQuaternion(new THREE.Quaternion()), worldBefore[index]));
});

function closeRotation(actual, expected, message) {
  assert.ok(actual.clone().normalize().angleTo(expected.clone().normalize()) < 1e-6, message);
}

function settle(face) {
  for (let frame = 0; frame < 120; frame++) face.update(1 / 60, 1);
}

function snapshot(rig) {
  return { rotations: rotations(rig), face: rig.face.state, active: rig.layer.active,
    morphs: rig.meshes.map(mesh => mesh.morphTargetInfluences.slice()) };
}

function headClip(rig) {
  const start = rig.joints[0].quaternion.clone();
  const end = start.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(.4, .3, -.2)));
  return new THREE.AnimationClip('Head motion', 1, [
    new THREE.QuaternionKeyframeTrack('head.quaternion', [0, 1], [...start.toArray(), ...end.toArray()]),
  ]);
}

test('repeated bone application never accumulates head or eye rotations', () => {
  const rig = fixture();
  const base = rotations(rig);
  rig.layer.setBones(sample());
  const applied = rotations(rig);
  for (let index = 0; index < 3; index++) assert.notDeepEqual(applied[index], base[index]);
  assert.deepEqual(applied[3], base[3]);
  for (let frame = 0; frame < 240; frame++) {
    rig.layer.setBones(sample());
    assert.deepEqual(rotations(rig), applied);
  }
  rig.layer.beforeFrame();
  assert.deepEqual(rotations(rig), base);
  rig.layer.beforeFrame();
  assert.deepEqual(rotations(rig), base);
});

test('beforeFrame restores each mixer base before the next real Three mixer update', () => {
  const rig = fixture();
  const control = fixture();
  const clip = headClip(rig);
  const mixer = new THREE.AnimationMixer(rig.model);
  const controlMixer = new THREE.AnimationMixer(control.model);
  mixer.clipAction(clip).play();
  controlMixer.clipAction(clip.clone()).play();
  for (let frame = 0; frame < 120; frame++) {
    rig.layer.beforeFrame();
    rig.joints.forEach((joint, index) => closeRotation(joint.quaternion, control.joints[index].quaternion));
    mixer.update(1 / 60);
    controlMixer.update(1 / 60);
    rig.joints.forEach((joint, index) => closeRotation(joint.quaternion, control.joints[index].quaternion));
    rig.layer.setBones(sample());
  }
  rig.layer.clear();
  rig.joints.forEach((joint, index) => closeRotation(joint.quaternion, control.joints[index].quaternion));
});

test('expression and blink reach both real morph meshes and clear to zero', () => {
  const rig = fixture();
  const base = rotations(rig);
  rig.face.setAutoBlink(true);
  rig.layer.setFace(sample());
  rig.layer.setBones(sample());
  settle(rig.face);
  assert.equal(rig.layer.active, true);
  for (const mesh of rig.meshes) {
    for (const [name, value] of Object.entries({ ...sample().expression, BlinkL: .8, BlinkR: .8 })) {
      assert.ok(Math.abs(mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]] - value) < 1e-8, name);
    }
  }
  rig.layer.setFace({ ...sample(), blink: 0 });
  for (let frame = 0; frame < 120; frame++) rig.face.update(1 / 60, .11);
  assert.ok(rig.face.state.shapes.BlinkL < 1e-8, 'Layer disables procedural blink');
  rig.layer.clear();
  assert.equal(rig.layer.active, false);
  assert.deepEqual(rotations(rig).slice(0, 3), base.slice(0, 3));
  settle(rig.face);
  for (const name of ['Smile', 'BrowRaise', 'BrowFrown', 'BlinkL', 'BlinkR']) {
    assert.ok(Math.abs(rig.face.state.shapes[name]) < 1e-8, name);
  }
  const cleared = snapshot(rig);
  rig.layer.clear();
  assert.deepEqual(snapshot(rig), cleared);
});

test('layer apply and clear preserve immediate speech closure through female-performance', () => {
  const rig = fixture();
  const restJaw = rig.joints[3].quaternion.clone();
  rig.face.setShape('JawOpen', 1);
  rig.face.setShape('LipPucker', 1);
  rig.face.setSpeechPose({ jaw: .8, seal: 0, pucker: .4, stretch: .3 });
  rig.face.update(1 / 60, 1);
  assert.equal(rig.face.state.jaw, .8);
  rig.layer.setFace(sample());
  rig.face.setSpeechPose({ jaw: .8, seal: 1, pucker: 0, stretch: 0 });
  rig.face.update(1 / 60, 1);
  rig.layer.setBones(sample());
  for (const clear of [false, true]) {
    if (clear) rig.layer.clear();
    rig.face.update(1 / 60, 1);
    assert.equal(rig.face.state.jaw, 0);
    assert.equal(rig.face.state.shapes.LipSeal, 1);
    assert.equal(rig.face.state.shapes.LipPucker, 0);
    assert.equal(rig.face.state.shapes.UpperInnerLip, 0);
    closeRotation(rig.joints[3].quaternion, restJaw);
    for (const mesh of rig.meshes) assert.equal(mesh.morphTargetInfluences[mesh.morphTargetDictionary.LipSeal], 1);
  }
});

const invalidSamples = [
  ['excessive head rotation', () => ({ ...sample(), head: [.3, 0, 0] })],
  ['excessive gaze rotation', () => ({ ...sample(), gaze: [.3, 0] })],
  ['negative expression', () => ({ ...sample(), expression: { Smile: -.1, BrowRaise: 0, BrowFrown: 0 } })],
  ['null sample', () => null],
  ['missing expression', () => ({ ...sample(), expression: undefined })],
  ['nonfinite expression', () => ({ ...sample(), expression: { Smile: .2, BrowRaise: NaN } })],
  ['nonfinite blink', () => ({ ...sample(), blink: Infinity })],
  ['nonfinite head', () => ({ ...sample(), head: [.2, NaN, 0] })],
  ['nonfinite gaze', () => ({ ...sample(), gaze: [.2, Infinity] })],
  ['short head', () => ({ ...sample(), head: [.2] })],
  ['short gaze', () => ({ ...sample(), gaze: [.2] })],
  ['missing gaze', () => ({ ...sample(), gaze: undefined })],
];

for (const method of ['setFace', 'setBones']) {
  for (const [label, invalid] of invalidSamples) {
    test(`${method} rejects ${label} atomically, including pending restoration`, () => {
      const rig = fixture();
      const control = fixture();
      for (const candidate of [rig, control]) {
        candidate.layer.setFace(sample());
        candidate.face.update(1 / 60, 1);
        candidate.layer.setBones(sample());
      }
      const before = snapshot(rig);
      let rejection;
      try { rig.layer[method](invalid()); } catch (error) { rejection = error; }
      assert.deepEqual(snapshot(rig), before, 'Rejected input must not mutate visible state');
      rig.face.update(1 / 60, .11);
      control.face.update(1 / 60, .11);
      assert.deepEqual(snapshot(rig), snapshot(control), 'Rejected input must not mutate hidden facial targets');
      rig.layer.beforeFrame();
      control.layer.beforeFrame();
      assert.deepEqual(snapshot(rig), snapshot(control), 'Rejected input must preserve pending base restoration');
      assert.ok(rejection instanceof Error, 'Invalid sample must throw');
    });
  }
}

test('viewer lifecycle: paused seek between rendered frames survives beforeFrame', () => {
  const rig = fixture();
  const control = fixture();
  const playback = createFemalePlayback(rig.model);
  const controlPlayback = createFemalePlayback(control.model);
  const clip = headClip(rig);
  for (const player of [playback, controlPlayback]) {
    player.play(clip, { capture: true, transitionSeconds: 0 });
    player.update(.2);
  }
  rig.layer.setFace(sample());
  rig.layer.setBones(sample());
  rig.layer.beforeFrame();
  for (const player of [playback, controlPlayback]) { player.pause(); player.seek(.8); }
  rig.layer.beforeFrame();
  playback.update(1 / 60);
  closeRotation(rig.joints[0].quaternion, control.joints[0].quaternion,
    'female-lab time handler must remove the layer before playback.seek');
});

test('viewer lifecycle: manual bone edit survives delayed speech pause cleanup', () => {
  const rig = fixture();
  const playback = createFemalePlayback(rig.model);
  rig.joints[0].rotation.set(.3, .2, .1);
  rig.layer.setFace(sample());
  rig.layer.setBones(sample());
  playback.pause();
  rig.face.reset();
  playback.stop();
  const manual = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.2, .4, .1));
  rig.joints[0].quaternion.copy(manual);
  rig.layer.clear();
  closeRotation(rig.joints[0].quaternion, manual,
    'female-lab bone handler must clear pending layer rotations before writing manual pose');
});

test('viewer lifecycle: capture transition source excludes the previous layer offset', () => {
  const rig = fixture();
  const control = fixture();
  const playback = createFemalePlayback(rig.model);
  const controlPlayback = createFemalePlayback(control.model);
  const clip = headClip(rig);
  for (const player of [playback, controlPlayback]) {
    player.play(clip, { capture: true, transitionSeconds: 0 });
    player.update(.2);
  }
  rig.layer.setFace(sample());
  rig.layer.setBones(sample());
  rig.layer.beforeFrame();
  for (const player of [playback, controlPlayback]) player.play(clip, { capture: true, transitionSeconds: .25 });
  rig.layer.beforeFrame();
  for (const player of [playback, controlPlayback]) player.update(.05);
  closeRotation(rig.joints[0].quaternion, control.joints[0].quaternion,
    'female-lab selectClip must remove the layer before playback captures outgoing pose');
});
