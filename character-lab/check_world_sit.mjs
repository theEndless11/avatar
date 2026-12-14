import test from 'node:test';
import assert from 'node:assert/strict';
import {hierarchy} from './tools/world-fixture.mjs';
import {Vector3} from './preview/vendor/three.module.js';
import {createWorldWalk} from './preview/world-walk.js';
import {seatedPoses,createSeatState} from './preview/seated-poses.js';
import {parseRequest} from './preview/room-dialogue.js';
import {gestures,sampleGesture} from './preview/gesture-library.js';

test('sofa dialogue and transitions',()=>{
  assert.deepEqual(parseRequest('sit on the sofa, cross your legs, say hello, then stand up and wave')
    .map(s=>s.type),['sit','sit','line','stand','gesture']);
  const state=createSeatState();
  for(const name of Object.keys(seatedPoses)){
    assert.equal(parseRequest('sit '+name)[0].value,name);
    state.select(name);
    for(let i=0;i<90;i++)state.update(1/30);
    assert.ok(state.settled);
  }
  state.select('Cross left');
  for(let i=0;i<90;i++)state.update(1/30);
  state.stand();
  assert.equal(state.update(.12).weight,1);
  for(let i=0;i<90;i++)state.update(1/30);
  assert.ok(!state.active);
});

for(const id of ['female-lab','combined-lab'])test(id+' sits, gestures and restores',()=>{
  const model=hierarchy(id),walk=createWorldWalk(model);
  const joint=(female,male,i)=>model.getObjectByName(id==='female-lab'?female+'LR'[i]:male+'_'+'lr'[i]);
  const point=o=>o.getWorldPosition(new Vector3());
  const feet=[0,1].map(i=>joint('foot','Foot',i));
  const hands=[0,1].map(i=>joint('wrist','Hand',i));
  const initial=feet.map(point);
  for(const [name,pose] of Object.entries(seatedPoses)){
    const sample={pose,weight:1,time:.5};
    walk.sit(sample);
    feet.map(point).forEach((p,i)=>{
      const crossed=pose[9]*(i?-1:1)>0;
      assert.ok(crossed?p.y>initial[i].y+.07:Math.abs(p.y-initial[i].y)<.025,name+' ankle '+p.y);
    });
    const rest=hands.map(point);
    assert.ok(rest[0].distanceTo(rest[1])>.11,name);
    for(const clip of gestures){
      walk.sit(sample,sampleGesture(clip.id,clip.duration*.5));
      assert.ok(hands.some((hand,i)=>point(hand).distanceTo(rest[i])>.045),clip.id);
    }
    walk.beforeFrame();
    feet.forEach((foot,i)=>assert.ok(point(foot).distanceTo(initial[i])<1e-6));
  }
});
