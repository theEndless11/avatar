import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as THREE from './preview/vendor/three.module.js';
import { createFemalePerformance } from './preview/female-performance.js';
import { prepareCues, sampleArticulationSpeech } from './preview/female-articulation-speech.js';
import { createConversationalPerformanceTrack } from './preview/conversational-performance.js';
import { samplePerformanceTrack } from './preview/character-performance-track.js';
import { createCharacterPerformanceLayer } from './preview/character-performance-layer.js';

const root = new URL('./output/', import.meta.url);
const glb = fs.readFileSync(new URL('female-lab/female-lab.glb', root));
const document = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
const model = new THREE.Group();
const jaw = new THREE.Bone();
jaw.name = 'jaw';
model.add(jaw);
for (const name of ['head', 'eye.L', 'eye.R']) {
  const bone = new THREE.Bone();
  bone.name = name;
  model.add(bone);
}
for (const mesh of document.meshes.filter(mesh => mesh.extras?.targetNames)) {
  const object = new THREE.Object3D();
  object.morphTargetDictionary = Object.fromEntries(mesh.extras.targetNames.map((name, index) => [name, index]));
  object.morphTargetInfluences = mesh.extras.targetNames.map(() => 0);
  model.add(object);
}
const performance = createFemalePerformance(model);
const source = JSON.parse(fs.readFileSync(new URL('speech-sample.json', root), 'utf8').replace(/^\uFEFF/, ''));
const cues = prepareCues(source.cues);
const conversational = process.argv.includes('--conversation');
const conversation = conversational ? createConversationalPerformanceTrack({ duration: source.duration_seconds, cues }) : null;
const layer = conversational ? createCharacterPerformanceLayer(model, performance) : null;
const frames = [];
for (let frame = 0; frame <= Math.ceil(source.duration_seconds * 30); frame++) {
  const time = Math.min(frame / 30, source.duration_seconds);
  const sample = conversation ? samplePerformanceTrack(conversation.track, time) : null;
  if (sample) layer.setFace(sample);
  performance.setSpeechPose(sampleArticulationSpeech(cues, time));
  performance.update(1 / 30, time);
  frames.push({ time, jaw: performance.state.jaw, shapes: performance.state.shapes,
    ...(sample ? { head: sample.head, gaze: sample.gaze } : {}) });
}
const output = new URL(`female-lab/${conversational ? 'conversational-mouth-sequence' : 'mouth-sequence'}.json`, root);
const inputs = ['preview/female-performance.js', 'preview/facial-coupling.js', 'preview/articulation-speech.js', 'preview/female-articulation-speech.js', 'output/speech-sample.json'];
if (conversational) inputs.push('preview/conversational-performance.js', 'preview/character-performance-track.js', 'preview/character-performance-layer.js');
fs.writeFileSync(output, JSON.stringify({
  model_sha256: crypto.createHash('sha256').update(glb).digest('hex'),
  input_sha256: Object.fromEntries(inputs.map(name =>
    [name, crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex')])),
  fps: 30, frames,
}));
console.log(`Exported ${frames.length} actual speech-controller poses: ${fileURLToPath(output)}`);
