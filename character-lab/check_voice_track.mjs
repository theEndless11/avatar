import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createVoiceTrack} from './preview/voice-track.js';
import {prepareCues,sampleArticulationSpeech} from './preview/female-articulation-speech.js';
import * as THREE from './preview/vendor/three.module.js';
import {createVoiceGestures} from './preview/voice-gestures.js';
import {createPonytailMotion} from './preview/ponytail-motion.js';
const rate=24000;
const pcm=new Float32Array(rate*3);
for (const start of [.3,1.1,2]) {
  for(let j=0;j<rate*.32;j++) pcm[Math.round(start*rate)+j]=.25*Math.sin(2*Math.PI*j*204/rate);
}
test('audio-only timing respects pauses, detects beats and anticipates the vowel',()=>{
  const voice=createVoiceTrack(pcm,rate);
  assert.equal(voice.beats.length,3);
  assert.equal(voice.sample(.9).pose.jaw,0);
  assert.ok(voice.sample(.28).pose.jaw>0);
  assert.ok(voice.sample(1.1).left>.4);
  assert.ok(voice.sample(2).right>.4);
  assert.deepEqual(voice.sample(.3),voice.sample(.3));
  const silence=createVoiceTrack(new Float32Array(rate),rate);
  assert.equal(silence.beats.length,0);
  assert.equal(silence.sample(.7).pose.seal,1);
  assert.throws(()=>createVoiceTrack(pcm,rate,[{time:5,viseme:1}]));
});
test('hand beats have a slower attack than the voice and a bounded release',()=>{
  const voice=createVoiceTrack(pcm,rate);
  let previous=0,peak=0,speed=0;
  for(let i=0;i<=300;i++){
    const {left}=voice.sample(i/100);
    peak=Math.max(left,peak);
    speed=Math.max(speed,Math.abs(left-previous)*100);
    previous=left;
  }
  assert.ok(peak>.4 && peak<=.82 && speed<3);
  assert.ok(voice.sample(voice.beats[1].time-.3).left>.06);
});
test('fast random access preserves the full sample articulation at every 10 ms and on seeks',()=>{
  const sample=JSON.parse(readFileSync(new URL('./output/speech-sample.json',import.meta.url),'utf8').trimStart());
  const cues=prepareCues(sample.cues);
  const voice=createVoiceTrack(new Float32Array(rate*16),rate,cues);
  for(let i=1500;i>=0;i--) assert.deepEqual(voice.sample(i/100).pose,sampleArticulationSpeech(cues,i/100));
});
test('arm beats are reversible, including when a mixer takes control',()=>{
  const model=new THREE.Group(),arm=new THREE.Bone(),elbow=new THREE.Bone();
  arm.name='upperarm01.L';elbow.name='lowerarm01L';arm.add(elbow);model.add(arm);
  const layer=createVoiceGestures(model);
  layer.apply({left:1,right:0},1);
  const pose=elbow.quaternion.clone();
  layer.apply({left:1,right:0},1);
  assert.ok(pose.equals(elbow.quaternion));
  arm.rotation.set(.1,0,0);
  layer.beforeFrame();
  assert.ok(elbow.quaternion.equals(new THREE.Quaternion()));
  assert.ok(Math.abs(arm.rotation.x-.1)<1e-6);
});
test('tail follows a turn, remains bounded and settles',()=>{
  const model=new THREE.Group(),head=new THREE.Bone(),hair=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  head.name='head';hair.name='HoneyPonytail';hair.geometry.userData.tailStart=1;model.add(head,hair);
  const spring=createPonytailMotion(model);
  spring.update(1/60);
  head.rotation.y=.2;
  spring.update(1/60);
  assert.ok(spring.offset<0);
  for(let i=0;i<180;i++) {spring.update(1/60);assert.ok(Math.abs(spring.offset)<=.014);}
  assert.ok(Math.abs(spring.offset)<1e-6);
});
