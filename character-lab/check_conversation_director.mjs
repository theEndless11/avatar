import assert from 'node:assert/strict';
import { createConversationDirector } from './preview/conversation-director.js';

const applied = [];
const notices = [];
let stops = 0;
const director = createConversationDirector({
  apply(preset, state) { applied.push({ preset, state }); },
  stopSpeech() { stops++; },
  notify(snapshot) { notices.push(snapshot); },
});
director.speechStarted();
assert.equal(applied.length, 0);
director.enable(true);
assert.equal(director.state, 'idle');
director.set('listening');
assert.deepEqual(applied.at(-1).preset, { motion: 'Listening', expression: 'curious' });
director.set('thinking');
assert.deepEqual(applied.at(-1).preset, { motion: 'Idle', expression: 'thoughtful' });
director.speechStarted();
assert.equal(director.state, 'speaking');
assert.equal(applied.at(-1).preset.motion, null);
director.interrupt();
assert.equal(director.state, 'listening');
assert.equal(stops, 3);
director.speechStarted();
director.speechEnded();
assert.equal(director.state, 'listening');
director.enable(false);
const count = applied.length;
director.speechStarted();
director.speechEnded();
assert.equal(applied.length, count);
assert.equal(notices.at(-1).enabled, false);
assert.throws(() => director.set('speaking'));
assert.throws(() => director.set('unknown'));
assert.equal(applied.length, count);
director.enable(true, true);
assert.equal(director.state, 'speaking');
applied.at(-1).preset.expression = 'invalid';
const beforeResume = applied.length;
director.speechPaused();
assert.equal(director.state, 'speaking');
assert.equal(notices.at(-1).paused, true);
director.speechStarted();
assert.equal(applied.length, beforeResume, 'Resume must not restart the expression transition');
director.set('thinking');
director.speechStarted();
assert.equal(applied.at(-1).preset.expression, 'warm');
console.log('Conversation director: opt-in, turn states, interruption, audio ownership, disabled isolation and preset copies pass.');
