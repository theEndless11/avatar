import assert from 'node:assert/strict';
import { preparePerformanceTrack, samplePerformanceTrack, createDemoPerformanceTrack } from './preview/character-performance-track.js';

const neutralPose = { expression: { Smile: 0, BrowRaise: 0, BrowFrown: 0 }, blink: 0, gaze: [0, 0], head: [0, 0, 0] };
const near = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const flatten = pose => [...Object.values(pose.expression), pose.blink, ...pose.gaze, ...pose.head];
const neutral = preparePerformanceTrack({ duration: 8 });
assert.deepEqual(samplePerformanceTrack(neutral, 0), neutralPose);
assert.deepEqual(samplePerformanceTrack(neutral, 1.99), neutralPose);
assert.deepEqual(samplePerformanceTrack(preparePerformanceTrack({ duration: 0 }), 100), neutralPose);
assert.deepEqual(samplePerformanceTrack(preparePerformanceTrack({ duration: 2.2 }), 2.1), neutralPose);
near(samplePerformanceTrack(neutral, 2.1).blink, 1);
near(samplePerformanceTrack(neutral, 2.05).blink, .5);
near(samplePerformanceTrack(neutral, 2.19).blink, .5);
near(samplePerformanceTrack(neutral, 2.28).blink, 0);
near(samplePerformanceTrack(neutral, 5.7).blink, 1);
for (let index = 0; index <= 800; index++) {
  const pose = samplePerformanceTrack(neutral, index / 100);
  assert.deepEqual(pose.expression, neutralPose.expression);
  assert.deepEqual(pose.gaze, neutralPose.gaze);
  assert.deepEqual(pose.head, neutralPose.head);
}

const input = {
  duration: 4,
  expressions: [{ time: 3, value: { Smile: 1 } }, { time: 1, value: { Smile: .9 } }, { time: 1, value: {} }],
  gaze: [{ time: 1, value: [-.12, -.1] }, { time: 3, value: [.12, .1] }],
  head: [{ time: 1, value: [-.15, -.2, -.1] }, { time: 3, value: [.15, .2, .1] }],
};
const original = structuredClone(input);
const track = preparePerformanceTrack(input);
assert.deepEqual(input, original);
assert.deepEqual(track.expressions.map(frame => frame.time), [1, 3]);
assert.equal(samplePerformanceTrack(track, 1).expression.Smile, 0);
assert.equal(samplePerformanceTrack(track, 3).expression.Smile, 1);
near(samplePerformanceTrack(track, 1.5).expression.Smile, .15625);
assert.deepEqual(samplePerformanceTrack(track, 2).gaze, [0, 0]);
assert.deepEqual(samplePerformanceTrack(track, 2).head, [0, 0, 0]);
assert.deepEqual(samplePerformanceTrack(track, -100), samplePerformanceTrack(track, 0));
assert.deepEqual(samplePerformanceTrack(track, 100), samplePerformanceTrack(track, 4));
input.expressions[0].value.Smile = 0;
assert.equal(samplePerformanceTrack(track, 3).expression.Smile, 1);
assert.throws(() => { track.gaze[0].value[0] = 1; }, TypeError);
const disposable = samplePerformanceTrack(track, 3);
disposable.expression.Smile = 0;
disposable.gaze[0] = 99;
assert.equal(samplePerformanceTrack(track, 3).expression.Smile, 1);
assert.equal(samplePerformanceTrack(track, 3).gaze[0], .12);
const single = preparePerformanceTrack({ duration: 4, expressions: [{ time: 2, value: { BrowFrown: .3 } }] });
assert.equal(samplePerformanceTrack(single, 0).expression.BrowFrown, .3);
assert.equal(samplePerformanceTrack(single, 4).expression.BrowFrown, .3);

const blinkInput = [
  { time: 3, value: .25, label: 'Open again' },
  { time: 1, value: .8, label: 'Replaced' },
  { time: 2, value: 1, label: 'Closed' },
  { time: 1, value: 0, label: 'Open' },
];
const originalBlinks = structuredClone(blinkInput);
const authoredBlinks = preparePerformanceTrack({ duration: 8, blinks: blinkInput });
assert.deepEqual(blinkInput, originalBlinks);
assert.deepEqual(authoredBlinks.blinks.map(frame => frame.time), [1, 2, 3]);
assert.ok(Object.isFrozen(authoredBlinks));
assert.ok(Object.isFrozen(authoredBlinks.blinks));
assert.ok(authoredBlinks.blinks.every(Object.isFrozen));
assert.throws(() => { authoredBlinks.blinks[0].value = 1; }, TypeError);
assert.throws(() => { authoredBlinks.blinks.push({ time: 4, value: 0 }); }, TypeError);
assert.deepEqual(authoredBlinks.metadata.labels, [
  { channel: 'blinks', time: 1, label: 'Open' },
  { channel: 'blinks', time: 2, label: 'Closed' },
  { channel: 'blinks', time: 3, label: 'Open again' },
]);
assert.ok(Object.isFrozen(authoredBlinks.metadata.labels));
assert.ok(authoredBlinks.metadata.labels.every(Object.isFrozen));
blinkInput[0].value = 0;
blinkInput[0].label = 'Changed';
const blinkSamples = [
  [-10, 0], [0, 0], [1, 0], [1.25, .15625], [1.5, .5], [2, 1],
  [2.5, .625], [3, .25], [5.7, .25], [8, .25], [100, .25],
];
for (const [time, expectedBlink] of blinkSamples) {
  assert.equal(samplePerformanceTrack(authoredBlinks, time).blink, expectedBlink);
}
for (const [time, expectedBlink] of [...blinkSamples].reverse()) {
  assert.equal(samplePerformanceTrack(authoredBlinks, time).blink, expectedBlink);
}
const disabledBlinks = preparePerformanceTrack({ duration: 8, blinks: [] });
const undefinedBlinks = preparePerformanceTrack({ duration: 8, blinks: undefined });
const singleBlink = preparePerformanceTrack({ duration: 8, blinks: [{ time: 4, value: .4 }] });
for (let index = 0; index <= 800; index++) {
  const time = index / 100;
  assert.equal(samplePerformanceTrack(disabledBlinks, time).blink, 0);
  assert.equal(samplePerformanceTrack(singleBlink, time).blink, .4);
  assert.deepEqual(samplePerformanceTrack(undefinedBlinks, time), samplePerformanceTrack(neutral, time));
}
assert.equal(samplePerformanceTrack(preparePerformanceTrack({ duration: 0, blinks: [{ time: 0, value: 1 }] }), 100).blink, 1);
for (const blinks of [null, {}, 0, 'blinks', new Array(1)]) {
  assert.throws(() => preparePerformanceTrack({ duration: 4, blinks }));
}
for (const value of [NaN, Infinity, -Infinity, -.01, 1.01, '0', null, undefined, true, [], {}]) {
  assert.throws(() => preparePerformanceTrack({ duration: 4, blinks: [{ time: 0, value }] }));
}
for (const frame of [
  null, {}, { time: NaN, value: 0 }, { time: -1, value: 0 }, { time: 5, value: 0 },
  { time: '1', value: 0 }, { time: 0, value: 0, label: '' },
  { time: 0, value: 0, label: ' ' }, { time: 0, value: 0, label: 1 },
  { time: 0, value: 0, extra: true },
]) {
  assert.throws(() => preparePerformanceTrack({ duration: 4, blinks: [frame] }));
}
const accessorBlink = Object.defineProperty({ time: 0 }, 'value', { get() { throw new Error('Getter must not run'); } });
assert.throws(() => preparePerformanceTrack({ duration: 4, blinks: [accessorBlink] }), TypeError);
assert.throws(() => preparePerformanceTrack({ duration: 4, blinks: [{ time: 0, value: -1 }, { time: 0, value: 0 }] }), RangeError);

const demo = createDemoPerformanceTrack(10);
assert.deepEqual(demo, createDemoPerformanceTrack(10));
assert.equal(demo.metadata.audioInferred, false);
assert.equal(demo.metadata.source, 'authored-keyframes');
assert.equal(demo.metadata.labels.length, 5);
assert.ok(demo.metadata.labels.every(entry => entry.label.startsWith('Authored ')));
assert.deepEqual(samplePerformanceTrack(demo, 0), neutralPose);
assert.deepEqual(samplePerformanceTrack(demo, 10), neutralPose);
assert.deepEqual(samplePerformanceTrack(createDemoPerformanceTrack(0), 0), neutralPose);
const sampleTimes = [0, 2.05, 4.8, 9, 2.1, 10, -1, 3.14159];
const expected = sampleTimes.map(time => samplePerformanceTrack(demo, time));
for (let index = sampleTimes.length - 1; index >= 0; index--) {
  assert.deepEqual(samplePerformanceTrack(demo, sampleTimes[index]), expected[index]);
}
for (let index = 0; index <= 10000; index++) {
  const values = flatten(samplePerformanceTrack(demo, index / 1000));
  const limits = [1, 1, 1, 1, .12, .1, .15, .2, .1];
  values.forEach((value, axis) => assert.ok(Number.isFinite(value) && value >= (axis < 4 ? 0 : -limits[axis]) && value <= limits[axis]));
}
for (const time of [0, 2, 2.1, 2.28, 2.2, 4.8, 5.6, 5.7, 5.88, 7.2, 10]) {
  const before = flatten(samplePerformanceTrack(demo, time - 1e-6));
  const current = flatten(samplePerformanceTrack(demo, time));
  const after = flatten(samplePerformanceTrack(demo, time + 1e-6));
  current.forEach((value, axis) => {
    near(before[axis], value, 2e-5);
    near(after[axis], value, 2e-5);
    near((value - before[axis]) / 1e-6, (after[axis] - value) / 1e-6, .001);
  });
}

for (const options of [undefined, null, [], {}, { duration: -1 }, { duration: NaN }, { duration: Infinity }, { duration: '4' }, { duration: 4, typo: [] }, { duration: 4, gaze: null }]) {
  assert.throws(() => preparePerformanceTrack(options));
}
for (const frame of [null, {}, { time: NaN, value: {} }, { time: -1, value: {} }, { time: 5, value: {} }, { time: 0, value: { Smile: NaN } }, { time: 0, value: { Smile: 1.01 } }, { time: 0, value: { Smile: -1 } }, { time: 0, value: { smile: .2 } }, { time: 0, value: {}, label: '' }, { time: 0, value: {}, extra: 1 }]) {
  assert.throws(() => preparePerformanceTrack({ duration: 4, expressions: [frame] }));
}
for (const [channel, invalidValues] of [
  ['gaze', [[0], [0, 0, 0], [.121, 0], [0, -.101], [NaN, 0], ['0', 0], new Array(2)]],
  ['head', [[0, 0], [.151, 0, 0], [0, -.201, 0], [0, 0, .101], [0, 0, Infinity]]],
]) {
  for (const value of invalidValues) assert.throws(() => preparePerformanceTrack({ duration: 4, [channel]: [{ time: 0, value }] }));
}
assert.throws(() => preparePerformanceTrack({ duration: 4, expressions: new Array(1) }));
assert.throws(() => preparePerformanceTrack({ duration: 4, expressions: [{ time: 0, value: { Smile: NaN } }, { time: 0, value: {} }] }));
for (const invalid of [null, {}, { ...demo }, structuredClone(demo)]) assert.throws(() => samplePerformanceTrack(invalid, 0));
for (const time of [NaN, Infinity, -Infinity, undefined, '1']) assert.throws(() => samplePerformanceTrack(demo, time));
for (const duration of [NaN, -1, Infinity, undefined]) assert.throws(() => createDemoPerformanceTrack(duration));
const longest = createDemoPerformanceTrack(Number.MAX_VALUE);
for (const time of [1e20, 1e100, Number.MAX_VALUE / 2, Number.MAX_VALUE]) {
  const pose = samplePerformanceTrack(longest, time);
  assert.ok(flatten(pose).every(Number.isFinite));
  assert.ok(pose.blink >= 0 && pose.blink <= 1);
}
console.log('Character performance track checks passed.');
