import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from './preview/vendor/three.module.js';
import {facialFixture} from './tools/facial-fixture.mjs';
import {createFacialProfile} from './preview/facial-profile.js';
import {createSpeechTissue,tissueModes} from './preview/speech-tissue.js';

test('cheeks lag the lip ring and release smoothly at different frame rates',()=>{
  const sample=hz=>{
    const tissue=createSpeechTissue();
    for(let i=0;i<hz/4;i++)tissue.update({pucker:1},1/hz);
    for(let i=0;i<hz/12;i++)tissue.update(null,1/hz);
    const released={...tissue.state};
    assert.ok(released.LipVolume>0 && released.LipVolume < -released.CheekVolume);
    assert.ok(Object.values(tissue.update(null,1)).every(v=>v===0));
    return released;
  };
  const slow=sample(24),fast=sample(120);
  for(const key of tissueModes)assert.ok(Math.abs(slow[key]-fast[key])<1e-10);
});

test('seal and labiodental contact stop lip motion immediately without replay',()=>{
  const tissue=createSpeechTissue();
  for(const pose of [{seal:1},{lowerLipRoll:1}]){
    assert.ok(tissue.update({pucker:1},.1).LipVolume>.9);
    assert.equal(tissue.update(pose,0).LipVolume,0);
    assert.equal(tissue.update(null,.01).LipVolume,0);
    assert.ok(tissue.update(pose,.1).Compression>.9);
    tissue.reset();
    assert.ok(Object.values(tissue.update(null,.02)).every(v=>v===0));
  }
});

test('invalid channels, stalled clocks and extreme poses stay bounded',()=>{
  const tissue=createSpeechTissue();
  for(const dt of [NaN,-1,Infinity,10,.01]){
    const state=tissue.update({jaw:10,stretch:5,pucker:NaN,seal:-1,lowerLipRoll:Infinity},dt);
    assert.ok(Object.values(state).every(v=>Math.abs(v)<=1));
  }
  assert.ok(tissue.state.LipVolume<0 && tissue.state.ChinFollow>0);
});

for(const id of ['female-lab','identity-variant','combined-lab']){
  test(id+' applies localized tissue motion without changing authored articulation',()=>{
    const profile=createFacialProfile(facialFixture(id));
    const [{mesh,landmarks:l}]=profile.records;
    const weights=mesh.morphTargetInfluences,index=mesh.morphTargetDictionary;
    const p=mesh.geometry.attributes.position,rest=new Vector3(),moved=new Vector3();
    const value=key=>weights[index['Act_'+key]];
    profile.update(null,0,.25,{jaw:.55,pucker:.85,stretch:0,seal:0});
    assert.ok(value('LipVolume')>0 && value('CheekVolume')<0 && value('ChinFollow')>0);
    let lip=0,cheek=0,chin=0;
    for(let i=0;i<p.count;i++){
      rest.fromBufferAttribute(p,i);
      const a=Math.abs(rest.x-l.mid)/l.half,y=(rest.y-l.mouth.y)/l.height;
      mesh.getVertexPosition(i,moved).sub(rest);
      assert.ok(moved.length()<.065*l.half);
      if(y>.73 || y<-.64 || a>2.1 || (a<.7 && Math.abs(y)<.045))
        assert.equal(moved.length(),0);
      if(a<.5 && Math.abs(y)<.16)lip=Math.max(lip,moved.z);
      if(a>.95 && y>.1)cheek=Math.max(cheek,-moved.z);
      if(a<.5 && y<-.25)chin=Math.max(chin,-moved.y);
    }
    for(const peak of [lip,cheek,chin])assert.ok(peak>.005*l.half);
    weights[index.LipStretch]=.8;
    profile.update(null,0,.25,{jaw:.1,stretch:.8,pucker:0,seal:0});
    assert.ok(value('LipVolume')<0 && value('CheekVolume')>0);
    profile.update(null,0,.1,{seal:1});
    assert.ok(value('Compression')>.9);
    assert.equal(value('LipVolume'),0);
    profile.update(null,0,.25,{jaw:.65},0);
    assert.ok(tissueModes.every(key=>value(key)===0));
    profile.update(null,0,.25,{jaw:.65});
    const areas=[[],[],[]];
    for(let i=0;i<p.count;i++){
      rest.fromBufferAttribute(p,i);
      if(rest.z<l.mouth.z-l.half*1.15)continue;
      const a=Math.abs(rest.x-l.mid)/l.half,y=(rest.y-l.mouth.y)/l.height;
      const dy=-mesh.geometry.morphAttributes.position[index.Act_JawDrape].getY(i)*value('JawDrape');
      if(a>.8&&a<1.45&&y>.25&&y<.58)areas[0].push(dy);
      if(a>.82&&a<1.5&&y>-.29&&y<.12)areas[1].push(dy);
      if(a>.42&&a<.75&&y>.16&&y<.37)areas[2].push(dy);
    }
    for(const area of areas)assert.ok(area.reduce((s,v)=>s+v,0)/area.length>.012*l.half);
    profile.reset();
    assert.ok(tissueModes.every(key=>value(key)===0));
    assert.equal(weights[index.LipStretch],.8);
  });
}
