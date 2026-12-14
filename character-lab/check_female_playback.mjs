import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from './preview/vendor/three.module.js';
import { createFemalePlayback } from './preview/female-playback.js';

function fixture() {
  const model = new THREE.Group();
  const hip = new THREE.Bone();
  hip.name = 'hip';
  hip.position.x = 2;
  const arm = new THREE.Bone();
  arm.name = 'arm';
  hip.add(arm);
  model.add(hip);
  const skeleton = new THREE.Skeleton([hip, arm]);
  const playback = createFemalePlayback(model);
  return { model, hip, arm, skeleton, playback };
}

function motion(name, bone = 'hip', start = 2, end = 10) {
  return new THREE.AnimationClip(name, 1, [
    new THREE.VectorKeyframeTrack(`${bone}.position`, [0, 1], [start, 0, 0, end, 0, 0]),
  ]);
}

function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`); }

test('capture clamps the final pose without wrapping, including large deltas', () => {
  const { playback, hip } = fixture();
  const clip = motion('capture');
  playback.play(clip, { transitionSeconds: 0 });
  playback.update(3.25);
  near(hip.position.x, 10);
  assert.deepEqual(playback.state, { playing: false, time: 1, duration: 1, capture: true, finished: true, clip });
  playback.resume();
  playback.update(1);
  near(hip.position.x, 10);
});

test('diagnostics repeat and paused state and transition pose remain stable', () => {
  const { playback, hip } = fixture();
  playback.play(motion('repeat'), { capture: false, transitionSeconds: .5 });
  playback.update(.25);
  near(hip.position.x, 3);
  playback.pause();
  const state = playback.state;
  playback.update(10);
  assert.deepEqual(playback.state, state);
  near(hip.position.x, 3);
  playback.resume();
  playback.update(.25);
  near(hip.position.x, 6);
  playback.update(.75);
  near(playback.state.time, .25);
  near(hip.position.x, 4);
  assert.equal(playback.state.finished, false);
});

test('transitions start at the displayed pose, including interrupted transitions', () => {
  const { playback, hip } = fixture();
  playback.play(motion('first'), { transitionSeconds: 0 });
  playback.update(.5);
  playback.play(motion('second', 'hip', 20, 20), { transitionSeconds: .5 });
  near(hip.position.x, 6);
  playback.update(.25);
  near(hip.position.x, 13);
  playback.play(motion('third', 'hip', 30, 30), { transitionSeconds: .5 });
  near(hip.position.x, 13);
  playback.update(.25);
  near(hip.position.x, 21.5);
  playback.update(.25);
  near(hip.position.x, 30);
});

test('differing track sets blend omitted bones to rest and new bones from rest', () => {
  const { playback, hip, arm } = fixture();
  playback.play(motion('hip'), { transitionSeconds: 0 });
  playback.seek(1);
  playback.play(motion('arm', 'arm', 8, 8), { transitionSeconds: .5 });
  near(hip.position.x, 10);
  near(arm.position.x, 0);
  playback.update(.25);
  near(hip.position.x, 6);
  near(arm.position.x, 4);
  playback.update(.25);
  near(hip.position.x, 2);
  near(arm.position.x, 8);
  playback.stop();
  near(hip.position.x, 2);
  near(arm.position.x, 0);
});

test('seek samples exact endpoints and interior times regardless of playback history', () => {
  const { playback, hip } = fixture();
  playback.play(motion('seek'));
  playback.update(.1);
  playback.pause();
  for (const seconds of [1, 0, .75, .25, .75]) {
    playback.seek(seconds);
    near(hip.position.x, 2 + 8 * seconds);
    assert.equal(playback.state.time, seconds);
    assert.equal(playback.state.playing, false);
  }
  playback.resume();
  playback.update(.25);
  near(hip.position.x, 10);
});

test('quaternion blending uses spherical interpolation and stop restores original rest', () => {
  const { playback, hip } = fixture();
  const clip = new THREE.AnimationClip('rotation', 1, [
    new THREE.QuaternionKeyframeTrack('hip.quaternion', [0, 1], [0, 0, 1, 0, 0, 0, 1, 0]),
  ]);
  playback.play(clip, { transitionSeconds: 1 });
  playback.update(.5);
  near(hip.quaternion.angleTo(new THREE.Quaternion()), Math.PI / 2);
  playback.stop();
  near(hip.quaternion.angleTo(new THREE.Quaternion()), 0);
  near(hip.position.x, 2);
  assert.equal(playback.state.clip, null);
  assert.equal(playback.state.duration, 0);
  playback.resume();
  assert.equal(playback.state.playing, false);
  playback.stop();
  playback.play(clip, { transitionSeconds: 0 });
  near(hip.quaternion.angleTo(new THREE.Quaternion()), Math.PI);
});

test('zero-duration capture completes after its blend', () => {
  const { playback, hip } = fixture();
  playback.play(new THREE.AnimationClip('still', 0, [
    new THREE.VectorKeyframeTrack('hip.position', [0], [6, 0, 0]),
  ]));
  playback.update(.125);
  near(hip.position.x, 4);
  playback.update(.125);
  near(hip.position.x, 6);
  assert.equal(playback.state.finished, true);
});

test('invalid numeric inputs are rejected without changing active playback', () => {
  const { playback } = fixture();
  playback.play(motion('valid'));
  const state = playback.state;
  for (const value of [NaN, Infinity, -Infinity, -1, '1']) {
    assert.throws(() => playback.update(value));
    assert.throws(() => playback.seek(value));
    assert.throws(() => playback.play(motion('bad'), { transitionSeconds: value }));
  }
  assert.throws(() => playback.seek(2));
  assert.throws(() => playback.play(motion('bad'), { capture: 1 }));
  const bad = motion('bad');
  bad.tracks[0].values[0] = Infinity;
  assert.throws(() => playback.play(bad));
  bad.duration = Infinity;
  assert.throws(() => playback.play(bad));
  assert.deepEqual(playback.state, state);
});

test('captures release diagnostic jaw tracks and leave independent facial animation alone', () => {
  const { playback, model } = fixture();
  const jaw = new THREE.Bone();
  jaw.name = 'jaw';
  model.add(jaw);
  playback.play(motion('diagnostic', 'jaw', 0, 4), { capture: false, transitionSeconds: 0 });
  playback.update(.5);
  near(jaw.position.x, 2);
  playback.play(motion('capture'), { transitionSeconds: .5 });
  near(jaw.position.x, 2);
  playback.update(.25);
  near(jaw.position.x, 1);
  playback.update(.25);
  near(jaw.position.x, 0);
  jaw.position.x = 3;
  playback.update(.1);
  near(jaw.position.x, 3);
  playback.play(motion('another capture'));
  near(jaw.position.x, 3);
  playback.update(.25);
  near(jaw.position.x, 3);
  playback.pause();
  playback.seek(.75);
  near(jaw.position.x, 3);
  assert.equal(playback.state.capture, true);
  assert.equal(playback.state.clip.name, 'another capture');
  assert.equal(playback.state.playing, false);
});

test('initial selection can pause and seek zero without retaining the entry blend', () => {
  const { playback, hip } = fixture();
  playback.play(motion('selected', 'hip', 8, 12));
  playback.pause();
  playback.seek(0);
  near(hip.position.x, 8);
  playback.update(10);
  near(hip.position.x, 8);
  assert.equal(playback.state.time, 0);
});

test('new tracks blend from a manual pose but omitted tracks return to constructor rest', () => {
  const { playback, arm } = fixture();
  playback.play(motion('hip'), { transitionSeconds: 0 });
  arm.position.x = 4;
  playback.play(motion('arm', 'arm', 8, 8), { transitionSeconds: .5 });
  near(arm.position.x, 4);
  playback.update(.25);
  near(arm.position.x, 6);
  playback.update(.25);
  near(arm.position.x, 8);
  playback.play(motion('hip again'), { transitionSeconds: .5 });
  near(arm.position.x, 8);
  playback.update(.25);
  near(arm.position.x, 4);
  playback.update(.25);
  near(arm.position.x, 0);
  playback.update(.25);
  near(arm.position.x, 0);
  playback.stop();
  near(arm.position.x, 0);
});

test('first clip and indexed tracks preserve manual outgoing pose and original rest', () => {
  const { playback, hip } = fixture();
  hip.position.x = 6;
  const clip = new THREE.AnimationClip('indexed', 1, [
    new THREE.NumberKeyframeTrack('hip.position[x]', [0, 1], [10, 10]),
  ]);
  playback.play(clip, { transitionSeconds: .5 });
  near(hip.position.x, 6);
  playback.update(.25);
  near(hip.position.x, 8);
  playback.play(motion('arm', 'arm', 4, 4));
  near(hip.position.x, 8);
  playback.seek(0);
  near(hip.position.x, 2);
  playback.update(.5);
  near(hip.position.x, 2);
});

test('unresolved bindings reject atomically and active transitions keep progressing', context => {
  context.mock.method(console, 'warn', () => {});
  context.mock.method(console, 'error', () => {});
  const { playback, hip, arm } = fixture();
  playback.play(motion('active'), { transitionSeconds: .5 });
  playback.update(.25);
  const state = playback.state;
  const activeActions = playback.mixer.stats.actions.inUse;
  for (const name of ['missing.position', 'hip.missing', 'hip.position[missing]']) {
    const bad = new THREE.AnimationClip('bad binding', 1, [
      new THREE.VectorKeyframeTrack('arm.position', [0, 1], [0, 0, 0, 8, 0, 0]),
      new THREE.NumberKeyframeTrack(name, [0, 1], [0, 1]),
    ]);
    assert.throws(() => playback.play(bad), /Invalid or unresolved animation property/);
    assert.deepEqual(playback.state, state);
    assert.equal(playback.mixer.stats.actions.inUse, activeActions);
    near(hip.position.x, 3);
    near(arm.position.x, 0);
  }
  playback.update(.25);
  near(hip.position.x, 6);
  playback.stop();
  near(hip.position.x, 2);
  near(arm.position.x, 0);
});
