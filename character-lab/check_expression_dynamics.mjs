import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from './preview/vendor/three.module.js';
import { conversationalMoods, createConversationalPerformanceTrack } from './preview/conversational-performance.js';
import { samplePerformanceTrack } from './preview/character-performance-track.js';
import { createCharacterPerformanceLayer } from './preview/character-performance-layer.js';
import { createFemalePerformance } from './preview/female-performance.js';
import { sampleArticulationSpeech } from './preview/female-articulation-speech.js';

const cues = [{ time: 0, viseme: 2 }, { time: 2.4, viseme: 21 }, { time: 4, viseme: 0 }];
const build = mood => createConversationalPerformanceTrack({ duration: 5, cues, mood }).track;
const peak = (track, name) => Math.max(...track.expressions.map(frame => frame.value[name]));

test('moods match female presets and remain deterministic and bounded', () => {
  assert.deepEqual(build(), build('Friendly'));
  assert.ok(peak(build(), 'Smile') > peak(build('neutral'), 'Smile'));
  assert.ok(peak(build('curious'), 'BrowRaise') > peak(build(), 'BrowRaise'));
  assert.ok(peak(build('concerned'), 'BrowFrown') > peak(build(), 'BrowFrown'));
  for (const mood of [null, 3, 'unknown', 'constructor']) assert.throws(() => build(mood), /mood/);
  for (const mood of conversationalMoods) {
    const track = build(mood);
    assert.deepEqual(track, build(mood));
    for (let i = 0; i <= 600; i++) {
      const { expression, gaze } = samplePerformanceTrack(track, i / 120);
      const { Smile, BrowRaise, BrowFrown } = expression;
      assert.ok(Smile >= 0 && Smile <= .500001 && BrowRaise >= 0 && BrowRaise <= .420001);
      assert.ok(BrowFrown >= 0 && BrowFrown <= .4 && BrowRaise * BrowFrown === 0);
      if (i >= 480 || !i) {
        assert.deepEqual(expression, { Smile: 0, BrowRaise: 0, BrowFrown: 0 });
        assert.deepEqual(gaze, [0, 0]);
      }
    }
  }
});

test('vowel timing shifts the glance, brow and later smile within the same phrase', () => {
  function accents(time) {
    const { track } = createConversationalPerformanceTrack({ duration: 1, cues: [
      { time: 0, viseme: 15 }, { time, viseme: 2 }, { time: time + .1, viseme: 14 },
    ] });
    const crest = name => track.expressions.find(frame => frame.value[name] === peak(track, name)).time;
    return [track.gaze.find(frame => frame.value[0]).time, crest('BrowRaise'), crest('Smile')];
  }
  const early = accents(.22);
  const late = accents(.39);
  assert.ok(early[0] <= early[1] && early[1] + .1 < early[2]);
  early.forEach((time, i) => assert.ok(late[i] - time > .15));
});

test('sustained speech varies cheeks, lids and gaze through the female performance layer', () => {
  const model = new THREE.Group();
  for (const name of ['head', 'eye.L', 'eye.R', 'jaw']) model.add(Object.assign(new THREE.Bone(), { name }));
  const shapes = ['Smile', 'BrowRaise', 'BrowFrown', 'LipSeal', 'LipPucker', 'BlinkL', 'BlinkR',
    'CheekRaiseL', 'CheekRaiseR', 'LidTightenL', 'LidTightenR'];
  const mesh = new THREE.Object3D();
  mesh.morphTargetDictionary = Object.fromEntries(shapes.map((name, i) => [name, i]));
  mesh.morphTargetInfluences = shapes.map(() => 0);
  model.add(mesh);
  const face = createFemalePerformance(model);
  const layer = createCharacterPerformanceLayer(model, face);
  const track = build();
  const frames = [];
  for (let i = 0; i <= 246; i++) {
    const time = i / 60;
    const pose = samplePerformanceTrack(track, time);
    layer.setFace(pose);
    layer.setBones(pose);
    face.setSpeechPose(sampleArticulationSpeech(cues, time));
    face.update(1 / 60, time);
    const { shapes, jaw } = face.state;
    frames.push({ ...shapes, gaze: pose.gaze[0] });
    if (time >= 2.4) {
      assert.equal(shapes.LipSeal, 1);
      assert.equal(jaw, 0);
    }
  }
  assert.ok(frames.some(frame => frame.gaze > .03) && frames.some(frame => frame.gaze < -.03));
  assert.ok(frames.some(frame => frame.BrowFrown > .1));
  for (const side of ['L', 'R']) {
    for (const control of ['CheekRaise', 'LidTighten']) {
      const name = control + side;
      // Measure across windows to allow for smoothing in the face controller.
      const values = frames.map(frame => frame[name]);
      const first = Math.max(...values.slice(15, 45));
      const dip = Math.min(...values.slice(45, 80));
      const second = Math.max(...values.slice(80, 115));
      assert.ok(first > second + .03 && second > dip + .02, name);
    }
    assert.equal(frames.at(-1)['Blink' + side], 1);
    assert.equal(frames.at(-1)['LidTighten' + side], 0);
  }
});
