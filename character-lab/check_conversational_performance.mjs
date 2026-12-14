import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createConversationalPerformanceTrack } from './preview/conversational-performance.js';
import { samplePerformanceTrack } from './preview/character-performance-track.js';

const build = (duration, cues) => createConversationalPerformanceTrack({ duration, cues });
const silence = build(8, [{ time: 0, viseme: 0 }]);
assert.deepEqual(silence.segments, []);
for (let time = 0; time <= 8; time += .05) {
  assert.deepEqual(samplePerformanceTrack(silence.track, time), {
    expression: { Smile: 0, BrowRaise: 0, BrowFrown: 0 }, blink: 0, gaze: [0, 0], head: [0, 0, 0],
  });
}
assert.deepEqual(build(0, []).segments, []);
const phrases = build(6, [{ time: 0, viseme: 0 }, { time: .5, viseme: 2 },
  { time: 1, viseme: 0 }, { time: 1.1, viseme: 6 }, { time: 2, viseme: 0 },
  { time: 3, viseme: 2 }, { time: 5, viseme: 0 }]);
assert.deepEqual(phrases.segments, [{ start: .5, end: 2 }, { start: 3, end: 5 }]);
assert.equal(samplePerformanceTrack(phrases.track, 2.1).blink, 1);
assert.equal(samplePerformanceTrack(phrases.track, .4).expression.Smile, 0);
assert.deepEqual(samplePerformanceTrack(phrases.track, 6).head, [0, 0, 0]);
const headTimes = phrases.track.head.map(frame => frame.time);
assert.ok(headTimes.every((time, index) => index === 0 || time >= headTimes[index - 1]));
const file = new URL('./output/speech-sample.json', import.meta.url);
const sample = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const original = structuredClone(sample.cues);
const conversation = build(sample.duration_seconds, sample.cues);
assert.deepEqual(sample.cues, original);
assert.equal(conversation.segments.length, 5);
assert.match(conversation.method, /no audio energy, semantic emotion or learned motion/);
for (let time = 0; time < sample.duration_seconds; time += 1 / 120) {
  const pose = samplePerformanceTrack(conversation.track, time);
  assert.ok([...Object.values(pose.expression), pose.blink, ...pose.gaze, ...pose.head].every(Number.isFinite));
  assert.ok(pose.expression.Smile <= .5 + 1e-12 && pose.expression.BrowRaise <= .42 + 1e-12);
  assert.ok(pose.head.every((value, index) => Math.abs(value) <= [.15, .20, .10][index]));
  assert.deepEqual(pose, samplePerformanceTrack(conversation.track, time));
}
assert.ok(conversation.track.gaze.some((frame, index, frames) => index > 0
  && frame.time - frames[index - 1].time > .3 && frame.value.every((value, axis) => value === frames[index - 1].value[axis])), 'Gaze needs held fixations');
assert.ok(conversation.track.head.some(frame => frame.value[0] > .06), 'Expected visible bounded nod accents');
for (const duration of [-1, NaN, Infinity, 3601]) assert.throws(() => build(duration, []));
assert.throws(() => build(2, [{ time: 3, viseme: 0 }]));
assert.throws(() => build(2, [{ time: 0, viseme: 99 }]));
assert.throws(() => build(2, null));
for (const length of [.001, .1, .89, .9, 1, 10]) {
  const result = build(length, [{ time: 0, viseme: 2 }]);
  assert.deepEqual(samplePerformanceTrack(result.track, length).head, [0, 0, 0]);
}
console.log('Conversational performance passed: pause segmentation, fixations, bounded nods, silence, exact pause blink, determinism and validation.');
