import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { prepareCues, transitionStart, sampleArticulationSpeech, createArticulationSpeechPlayer } from './preview/articulation-speech.js';

const sample = JSON.parse(fs.readFileSync(new URL('./output/speech-sample.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const cues = prepareCues(sample.cues);
assert.ok(cues.every((cue, index) => index === 0 || cue.time > cues[index - 1].time));
assert.deepEqual(prepareCues([{time:0,viseme:2},{time:0,viseme:6}]), [{time:0,viseme:6}]);
for (const invalid of [[], [{time:-1,viseme:0}], [{time:0,viseme:22}], [{time:1,viseme:0},{time:0,viseme:1}]]) assert.throws(() => prepareCues(invalid));
assert.equal(sampleArticulationSpeech(cues, NaN).seal, 1);
assert.equal(sampleArticulationSpeech(cues, -1).seal, 1);
const poses = new Map();
const consonants = prepareCues([{time:0,viseme:2},{time:.2,viseme:21},{time:.21,viseme:14},{time:.3,viseme:20}]);
assert.equal(sampleArticulationSpeech(consonants,.2).seal,1);
assert.equal(sampleArticulationSpeech(consonants,.21).tongueLift,.85);
assert.equal(sampleArticulationSpeech(consonants,.3).tongueRetract,.65);
assert.ok(sampleArticulationSpeech(consonants,.18).seal > 0);
for (const [index, cue] of consonants.entries()) {
  for (const time of [transitionStart(consonants,index),cue.time]) {
    if (time <= 0) continue;
    const before = sampleArticulationSpeech(consonants,time - 1e-7);
    const after = sampleArticulationSpeech(consonants,time + 1e-7);
    assert.ok(Object.keys(before).every(key => Math.abs(before[key]-after[key]) < 1e-5));
  }
}
for (const [index, cue] of cues.entries()) {
  const start = transitionStart(cues,index);
  const duration = cue.time - start;
  for (const amount of [0, .25, .5, .75, 1]) {
    const time = start + duration * amount;
    const controls = sampleArticulationSpeech(cues, time);
    assert.ok(Object.values(controls).every(value => Number.isFinite(value) && value >= 0 && value <= 1));
    poses.set(JSON.stringify(controls), {time, controls});
  }
}
class AudioStub extends EventTarget {
  currentTime = 0;
  pause() { this.dispatchEvent(new Event('pause')); }
}
const audio = new AudioStub();
const rig = { weights: {jaw:.4,seal:0,pucker:0,stretch:0,smile:.6,tongueLift:.2}, set(values) { this.weights = {...values}; } };
const saved = {...rig.weights};
const state = {textContent:''};
let starts = 0;
const player = createArticulationSpeechPlayer(rig, audio, cues, state, () => starts++);
audio.dispatchEvent(new Event('play'));
audio.currentTime = 2.15;
player.update();
assert.deepEqual(rig.weights, {...saved,...sampleArticulationSpeech(cues,2.15)});
audio.pause();
audio.currentTime = .01;
audio.dispatchEvent(new Event('seeked'));
assert.equal(rig.weights.seal, 1);
audio.dispatchEvent(new Event('play'));
assert.equal(starts, 2);
audio.dispatchEvent(new Event('ended'));
assert.deepEqual(rig.weights, saved);
assert.equal(audio.currentTime, 0);
assert.equal(player.active, false);
audio.dispatchEvent(new Event('play'));
audio.dispatchEvent(new Event('error'));
assert.deepEqual(rig.weights, saved);
assert.equal(player.active, false);
assert.match(state.textContent, /failed/);
const output = new URL('./output/articulation/', import.meta.url);
const poseFile = new URL('speech-contact-poses.json', output);
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const sourceHash = hash(fs.readFileSync(new URL('./output/speech-sample.json', import.meta.url)));
const samplerHash = hash(fs.readFileSync(new URL('./preview/articulation-speech.js', import.meta.url)));
if (process.argv.includes('--write-poses')) fs.writeFileSync(poseFile, JSON.stringify({source_sha256:sourceHash,sampler_sha256:samplerHash,poses:[...poses.values()]},null,2));
if (process.argv.includes('--check-contacts')) {
  const prepared = JSON.parse(fs.readFileSync(poseFile));
  const report = JSON.parse(fs.readFileSync(new URL('speech-contact-inspection.json', output)));
  assert.equal(prepared.source_sha256, sourceHash);
  assert.equal(prepared.sampler_sha256, samplerHash);
  assert.equal(report.pose_source_sha256, hash(fs.readFileSync(poseFile)));
  assert.equal(report.asset_sha256, hash(fs.readFileSync(new URL('articulation.glb', output))));
  assert.equal(Object.keys(report.poses).length, poses.size);
  assert.equal(report.no_surface_crossings, true);
}
console.log(`Articulation speech tests passed: duplicate cues, audio-clock sampling, seek, restore and error handling; ${poses.size} unique sampled transition poses.`);
