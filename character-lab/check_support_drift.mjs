import assert from 'node:assert/strict';
import { createSupportDrift } from './preview/support-drift.js';

const delta = .01;
const zero = { x: 0, z: 0, contacts: 0, limited: false };
const feet = (x = 0, z = 0, height = 0) => [{ x, z, height }, { x: x + .2, z, height }];
const near = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
function settle(reducer, points, frames = 20) {
  for (let frame = 0; frame < frames; frame++) reducer.update(delta, points);
}
function drifting() {
  const reducer = createSupportDrift();
  settle(reducer, feet());
  for (let frame = 1; frame <= 100; frame++) reducer.update(delta, feet(frame * .0005, frame * .0003));
  return reducer;
}

const reducer = createSupportDrift();
assert.deepEqual(reducer.state, zero);
reducer.update(delta, feet());
settle(reducer, feet(), 11);
assert.equal(reducer.state.contacts, 0, 'Support must be sustained for .12 seconds');
settle(reducer, feet(), 2);
assert.equal(reducer.state.contacts, 2);
const frozen = Object.freeze(feet().map(Object.freeze));
reducer.update(delta, frozen);
assert.deepEqual(frozen, feet());

const common = drifting();
assert.equal(common.state.contacts, 2);
assert.ok(Math.hypot(.05 + common.state.x, .03 + common.state.z) < Math.hypot(.05, .03) * .1, 'Common drift should be substantially reduced');
const lifted = feet(.05, .03);
lifted[0].height = .056;
common.update(delta, lifted);
assert.equal(common.state.contacts, 1, 'Lifted foot releases independently');
const correction = common.state;
lifted[1].height = .056;
common.update(delta, lifted);
assert.equal(common.state.contacts, 0);
near(common.state.x, correction.x * Math.exp(-delta / .12));
near(common.state.z, correction.z * Math.exp(-delta / .12));
settle(common, lifted, 300);
assert.ok(Math.hypot(common.state.x, common.state.z) < 1e-10);

const capped = createSupportDrift();
settle(capped, feet());
for (let frame = 1; frame <= 400; frame++) {
  const state = capped.update(delta, feet(frame * .0005, frame * .0005));
  assert.ok(Math.hypot(state.x, state.z) <= .08 + 1e-12, 'Cap applies to horizontal length');
}
assert.equal(capped.state.limited, true);
near(Math.hypot(capped.state.x, capped.state.z), .08);

const mismatch = createSupportDrift();
settle(mismatch, feet());
let opposed;
for (let frame = 1; frame <= 100; frame++) {
  opposed = [{ x: frame * .0006, z: 0, height: 0 }, { x: .2 - frame * .0002, z: 0, height: 0 }];
  mismatch.update(delta, opposed);
}
settle(mismatch, opposed, 150);
near(mismatch.state.x, -.02);
assert.equal(mismatch.state.contacts, 2);
assert.ok(Math.abs(opposed[0].x + mismatch.state.x) > .039);
assert.ok(Math.abs(opposed[1].x + mismatch.state.x - .2) > .039, 'A compromise must not claim perfect locking');

const hysteresis = createSupportDrift();
settle(hysteresis, feet(0, 0, .036));
assert.equal(hysteresis.state.contacts, 0);
settle(hysteresis, feet(0, 0, .035));
assert.equal(hysteresis.state.contacts, 2);
hysteresis.update(delta, feet(.002, 0, .055));
assert.equal(hysteresis.state.contacts, 2, 'Retain support between entry and release thresholds');
hysteresis.update(delta, feet(.006, 0, .055));
assert.equal(hysteresis.state.contacts, 0, 'Fast planar motion releases support');
for (let frame = 1; frame <= 30; frame++) hysteresis.update(delta, feet(.006 + frame * .002));
assert.equal(hysteresis.state.contacts, 0, 'Motion above acquisition speed cannot establish support');

for (const [step, points] of [[.26, feet(.05, .03)], [delta, feet(.151, .03)], [delta, feet(.05, .131)]]) {
  const discontinuous = drifting();
  const before = discontinuous.state;
  discontinuous.update(step, points);
  assert.equal(discontinuous.state.contacts, 0);
  assert.equal(discontinuous.state.limited, false);
  near(discontinuous.state.x, before.x * Math.exp(-step / .12));
  near(discontinuous.state.z, before.z * Math.exp(-step / .12));
  settle(discontinuous, points, 11);
  assert.equal(discontinuous.state.contacts, 0, 'Discontinuity clears acquisition history');
}

const paused = drifting();
const control = drifting();
assert.deepEqual(paused.update(0, feet(10)), control.state);
assert.deepEqual(paused.update(delta, feet(.0505, .0303)), control.update(delta, feet(.0505, .0303)), 'Zero delta must freeze hidden history');
const invalid = [null, [], [feet()[0]], [...feet(), feet()[0]], new Array(2), [feet()[0], null], [{ x: '0', z: 0, height: 0 }, feet()[1]]];
for (const field of ['x', 'z', 'height']) for (const value of [NaN, Infinity, -Infinity, undefined]) {
  const points = feet();
  points[1][field] = value;
  invalid.push(points);
}
for (const points of invalid) {
  const before = paused.state;
  assert.throws(() => paused.update(delta, points), TypeError);
  assert.throws(() => paused.update(0, points), TypeError);
  assert.deepEqual(paused.state, before);
}
for (const step of [-1, NaN, Infinity, -Infinity, '0', undefined]) assert.throws(() => paused.update(step, feet()), TypeError);
assert.deepEqual(paused.update(delta, feet(.051, .0306)), control.update(delta, feet(.051, .0306)), 'Invalid calls must preserve hidden history');
paused.state.x = 100;
assert.deepEqual(paused.state, control.state, 'Returned state cannot mutate the reducer');
paused.reset();
assert.deepEqual(paused.state, zero);
const fresh = createSupportDrift();
for (let frame = 0; frame < 30; frame++) assert.deepEqual(paused.update(delta, feet()), fresh.update(delta, feet()), 'Reset clears all history');

const extreme = drifting();
for (const [step, points] of [[Number.MIN_VALUE, feet(.051)], [delta, feet(Number.MAX_VALUE)], [delta, feet(-Number.MAX_VALUE)], [Number.MAX_VALUE, feet()]]) {
  const state = extreme.update(step, points);
  assert.ok(Number.isFinite(state.x) && Number.isFinite(state.z));
  assert.ok(Math.hypot(state.x, state.z) <= .08 + 1e-12);
}

const switched = drifting();
const saved = switched.state;
switched.reset({ preserveOffset: true });
assert.deepEqual(switched.state, { ...saved, contacts: 0, limited: false });
const newSource = feet(2, -3);
switched.update(delta, newSource);
near(switched.state.x, saved.x * Math.exp(-delta / .12));
near(switched.state.z, saved.z * Math.exp(-delta / .12));
settle(switched, newSource, 11);
assert.equal(switched.state.contacts, 0, 'Preserving offset clears contact timers and previous positions');
let beforeEntry;
for (let frame = 0; frame < 3 && switched.state.contacts === 0; frame++) {
  beforeEntry = switched.state;
  switched.update(delta, newSource);
}
assert.equal(switched.state.contacts, 2);
near(switched.state.x, beforeEntry.x);
near(switched.state.z, beforeEntry.z);
settle(switched, newSource);
near(switched.state.x, beforeEntry.x, 1e-9);
near(switched.state.z, beforeEntry.z, 1e-9);
capped.reset({ preserveOffset: true });
assert.equal(capped.state.limited, false);
near(Math.hypot(capped.state.x, capped.state.z), .08);
switched.reset({ preserveOffset: false });
assert.deepEqual(switched.state, zero);
capped.reset();
assert.deepEqual(capped.state, zero);
console.log('Support drift passed: common drift improvement, release, hysteresis, cap, compromise, discontinuities, full and offset-preserving reset, zero delta, atomic validation, immutable inputs and finite outputs.');
