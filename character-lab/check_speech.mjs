import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { validateSpeechAsset, inspectSpeechWav } from './preview/speech-asset.js';
import { sampleSpeech } from './preview/speech.js';

const sample = JSON.parse(fs.readFileSync(new URL('./output/speech-sample.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const audio = fs.readFileSync(new URL('./output/speech-sample.wav', import.meta.url));
const hash = crypto.createHash('sha256').update(audio).digest('hex');
const metadata = validateSpeechAsset(sample, audio, hash);
assert.equal(metadata.sampleRate, 16000);
assert.throws(() => validateSpeechAsset({ ...sample, audio_sha256: '0'.repeat(64) }, audio, hash));
assert.throws(() => validateSpeechAsset({ ...sample, duration_seconds: metadata.duration + 1 }, audio, hash));
assert.throws(() => validateSpeechAsset({ ...sample, cues: [...sample.cues, { time: metadata.duration + 1, viseme: 0 }] }, audio, hash));
assert.throws(() => inspectSpeechWav(audio.subarray(0, 30)));
const legacy = JSON.parse(fs.readFileSync(new URL('./output/speech-audit/legacy-speech-sample.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
assert.ok(legacy.cues.at(-1).time > metadata.duration + 4);
assert.ok(sample.cues.length > 50);
assert.ok(sample.cues.every((cue, index) => Number.isFinite(cue.time) && cue.viseme >= 0 && cue.viseme <= 21 && (!index || cue.time >= sample.cues[index - 1].time)));
assert.equal(sample.cues.at(-1).viseme, 0);
for (let time = 0; time < sample.cues.at(-1).time + 1; time += .01) {
  assert.ok(Object.values(sampleSpeech(sample.cues, time)).every(value => Number.isFinite(value) && value >= 0 && value <= 1));
}
assert.equal(sampleSpeech([{ time: 0, viseme: 21 }], .1).mouthClose, 1);
assert.equal(sampleSpeech([{ time: 0, viseme: 2 }], .1).jawOpen, .65);
assert.equal(sampleSpeech(sample.cues, -1).jawOpen, 0);
assert.equal(sampleSpeech(sample.cues, sample.cues.at(-1).time + 1).jawOpen, 0);
assert.equal(fs.readFileSync(new URL('./output/speech-sample.wav', import.meta.url)).toString('ascii', 0, 4), 'RIFF');
console.log('Speech timing, interpolation, closure, silence and WAV checks passed.');
