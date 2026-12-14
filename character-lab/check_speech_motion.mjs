import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createVoiceTrack} from './preview/voice-track.js';
import {speakingFrame} from './preview/speech-motion.js';

test('speech motion smooths the jaw while preserving lip contacts and audio cues',()=>{
  const sample=JSON.parse(readFileSync('output/speech-sample.json','utf8').trimStart());
  const voice=createVoiceTrack(new Float32Array(16000*16),16000,sample.cues);
  let raw=0,rendered=0,contacts=0;
  const frames=[];
  for(let i=0;i<voice.duration*60;i++){
    const t=i/60,a=voice.sample(t),b=speakingFrame(voice,t);
    assert.equal(a.accent,b.accent);
    assert.equal(a.pose.seal,b.pose.seal);
    assert.equal(a.pose.lowerLipRoll,b.pose.lowerLipRoll);
    if(a.pose.seal===1||a.pose.lowerLipRoll===1){
      assert.deepEqual(a,b);
      contacts++;
    }
    assert.ok(Object.values(b.pose).every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    frames.push([a.pose.jaw*(1-a.pose.seal),b.pose.jaw*(1-b.pose.seal)]);
    if(i>=2){
      const change=k=>Math.abs(frames[i][k]-2*frames[i-1][k]+frames[i-2][k]);
      raw+=change(0);rendered+=change(1);
    }
  }
  assert.ok(contacts>15);
  console.log('Jaw acceleration at 60 Hz, accumulated absolute second differences',{raw,rendered});
  assert.ok(rendered<.85*raw);
  const a=speakingFrame(voice,3);
  speakingFrame(voice,8);
  assert.deepEqual(speakingFrame(voice,3),a);
});
