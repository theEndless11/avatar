import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Bone, Group, PerspectiveCamera, Quaternion, Vector3 } from './preview/vendor/three.module.js';
import { createSocialGaze } from './preview/social-gaze.js';
import { createVoiceTrack } from './preview/voice-track.js';

function fixture(names = ['eyeL', 'eyeR'], Type = Bone) {
  const model = new Group(), head = new Bone(), camera = new PerspectiveCamera();
  model.add(head);
  const eyes = names.map((name, i) => {
    const eye = new Type();
    eye.name = name;
    eye.position.x = i ? -.03 : .03;
    head.add(eye);
    return eye;
  });
  camera.position.z = 2;
  return { model, head, eyes, camera, gaze: createSocialGaze(model) };
}

function run({ gaze, camera }, count, frame = null, fps = 60) {
  for (let i = 0; i < count; i++) {
    gaze.beforeFrame();
    gaze.update(1 / fps, camera, frame);
  }
}

function checkAim(eyes, camera, axes) {
  for (const [i, eye] of eyes.entries()) {
    const forward = axes[i].clone().applyQuaternion(eye.getWorldQuaternion(new Quaternion()));
    const direction = camera.getWorldPosition(new Vector3()).sub(eye.getWorldPosition(new Vector3()));
    assert.ok(forward.angleTo(direction) < 1e-5, eye.name);
  }
}

const asset = new URL('./output/female-lab/female-lab.glb', import.meta.url);
test('female export tracks through mirrored parents and a moving head', { skip: !existsSync(asset) }, () => {
  // Use the exported hierarchy directly without decoding textures in Node.
  const bytes = readFileSync(asset);
  const { nodes, skins } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const joints = new Set(skins.flatMap(skin => skin.joints));
  const objects = nodes.map((n, i) => {
    const object = joints.has(i) ? new Bone() : new Group();
    object.name = n.name || '';
    if (n.translation) object.position.fromArray(n.translation);
    if (n.rotation) object.quaternion.fromArray(n.rotation).normalize();
    if (n.scale) object.scale.fromArray(n.scale);
    return object;
  });
  nodes.forEach((n, i) => n.children?.forEach(child => objects[i].add(objects[child])));
  const model = new Group(), camera = new PerspectiveCamera(), carrier = new Group();
  model.add(...objects.filter(o => !o.parent));
  const eyes = ['eye.L', 'eye.R'].map(name => model.getObjectByName(name));
  const axes = eyes.map(eye => new Vector3(0, 0, 1).applyQuaternion(eye.getWorldQuaternion(new Quaternion()).invert()));
  const gaze = createSocialGaze(model);
  carrier.add(model, camera);
  carrier.rotation.set(.2, .8, -.1);
  carrier.position.set(3, 2, 1);
  camera.position.set(.04, 1.61, 2);
  model.getObjectByName('head').rotateY(-.04);
  run({ gaze, camera }, 36);
  checkAim(eyes, camera, axes);
});

test('pivot eyes converge, follow a camera move and stay within the rotation limit', () => {
  const rig = fixture(['Eye_L', 'Eye_R'], Group);
  const axes = rig.eyes.map(() => new Vector3(0, 0, 1));
  run(rig, 30);
  checkAim(rig.eyes, rig.camera, axes);
  rig.camera.position.set(-.1, .07, 2);
  run(rig, 30);
  checkAim(rig.eyes, rig.camera, axes);
  rig.camera.position.x = 100;
  run(rig, 120);
  for (const eye of rig.eyes) assert.ok(Math.abs(eye.quaternion.angleTo(new Quaternion()) - .12) < 1e-6);
});

test('restores the last layer exactly and respects external edits', () => {
  const rig = fixture(['LeftEye', 'RightEye']);
  const [left, right] = rig.eyes;
  left.rotation.x = .05;
  const base = left.quaternion.clone();
  run(rig, 300);
  assert.ok(!left.quaternion.equals(base));
  right.rotation.y = -.2;
  const external = right.quaternion.clone();
  rig.gaze.beforeFrame();
  rig.gaze.beforeFrame();
  assert.ok(left.quaternion.equals(base));
  assert.ok(right.quaternion.equals(external));
});

test('holds fixations, shifts both eyes together and returns on a voice accent', () => {
  const track = createVoiceTrack(Float32Array.from({ length: 16000 }, (_, i) =>
    i >= 8000 && i < 9600 ? .7 * Math.sin(i * .2) : 0), 8000);
  const quiet = track.sample(.2), accent = track.sample(track.beats[0].time);
  assert.ok(accent.accent > .55);
  const sustained = fixture();
  run(sustained, 60, accent);
  const held = sustained.eyes[0].quaternion.clone();
  for (let i = 0; i < 120; i++) {
    run(sustained, 1, accent);
    assert.ok(sustained.eyes[0].quaternion.angleTo(held) < 1e-6);
  }
  for (const fps of [30, 60, 120]) {
    for (const frame of [null, quiet]) {
      const rig = fixture();
      run(rig, fps, frame, fps);
      const contact = rig.eyes.map(eye => eye.rotation.y);
      run(rig, Math.round(.7 * fps), frame, fps);
      const shift = rig.eyes.map((eye, i) => eye.rotation.y - contact[i]);
      assert.ok(shift.every(value => value > (frame ? .07 : .04)));
      assert.ok(Math.abs(shift[0] - shift[1]) < .001);
      run(rig, Math.round(.15 * fps), frame, fps);
      rig.eyes.forEach((eye, i) => assert.ok(Math.abs(eye.rotation.y - contact[i] - shift[i]) < .001));
      run(rig, Math.round((frame ? .12 : .5) * fps), frame ? accent : null, fps);
      rig.eyes.forEach((eye, i) => assert.ok(Math.abs(eye.rotation.y - contact[i]) < .003));
    }
  }
});

test('incomplete rigs and invalid inputs leave rotations untouched', () => {
  const single = fixture(['eye.L']);
  run(single, 20);
  assert.ok(single.eyes[0].quaternion.equals(new Quaternion()));
  const { gaze, camera, eyes } = fixture();
  for (const dt of [NaN, Infinity, 0, -1]) gaze.update(dt, camera, null);
  gaze.update(.02, null, null);
  camera.position.x = NaN;
  gaze.update(.02, camera, null);
  for (const eye of eyes) assert.ok(eye.quaternion.equals(new Quaternion()));
});
