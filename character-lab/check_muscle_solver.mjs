import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from './preview/vendor/three.module.js';
import {createMuscleSolver} from './preview/muscle-solver.js';
import {createFacialProfile,musclePresets} from './preview/facial-profile.js';
import {facialFixture} from './tools/facial-fixture.mjs';

test('one active fiber shortens, transfers load and relaxes',()=>{
  const s=createMuscleSolver();
  const node=name=>s.nodes.find(n=>n.name===name);
  const corner=node('cornerL'),fiber=corner.fibers[0];
  s.update({CornerLiftL:1},1,1/240);
  assert.ok(corner.v.length()>0 && s.state.CornerLiftL<.01);
  s.update({CornerLiftL:1},1,.5);
  assert.ok(fiber.anchor.distanceTo(corner.u)<fiber.anchor.length());
  assert.ok(s.state.CornerLiftL>.7 && s.state.CornerLiftR<.01);
  for(const name of ['cheekL','noseL','upperLipL','lowerLipL','chin']){
    assert.ok(node(name).u.length()>.0005,name);
    assert.ok(node(name).fibers.every(f=>f.activation===0));
  }
  assert.ok(s.difference.CheekLift>.01);
  s.update({},0,1/60);
  assert.ok(s.state.CornerLiftL>.4);
  s.update({},0,1);
  for(const n of s.nodes)assert.ok(n.u.length()<1e-6 && n.v.length()<1e-5);
});

test('fixed steps agree at common sample times across render rates',()=>{
  function trajectory(fps){
    const s=createMuscleSolver(),samples=[];
    for(const name of ['Joyful','Sad','Angry','Playful','Neutral']){
      for(let i=1;i<=fps;i++){
        s.update(musclePresets[name],1,1/fps);
        for(const n of s.nodes)assert.ok(n.u.length()<.22 && n.v.length()<5);
        if((i*6)%fps===0)samples.push([...Object.values(s.state),...Object.values(s.difference),
          ...s.nodes.flatMap(n=>[...n.u,...n.v])]);
      }
    }
    return samples;
  }
  const reference=trajectory(60);
  for(const fps of [12,24,30,48,90,120,144,300])assert.deepEqual(trajectory(fps),reference);
});

test('frame stalls, fractional steps, reset and immediate speech constraints',()=>{
  const s=createMuscleSolver();
  s.update(musclePresets.Angry,1,.001);
  assert.ok(s.nodes.every(n=>!n.u.length()));
  for(const dt of [NaN,-1,Infinity,900])s.update(musclePresets.Angry,1,dt);
  assert.ok(s.state.LipPress>.3 && s.state.ChinRaise>.1);
  for(const key of ['seal','lowerLipRoll','pucker']){
    s.update(musclePresets.Playful,1,.5);
    assert.ok(s.state.DimpleR>.4);
    s.update(musclePresets.Playful,1,0,{[key]:1});
    for(const n of s.nodes)if(n.contact)assert.ok(!n.u.length() && !n.v.length());
    assert.ok(s.state.CheekLift>.2);
  }
  s.update(musclePresets.Playful,1,.5,{pucker:.5});
  assert.ok(s.state.CornerLiftR>0 && s.state.CornerLiftR<=.21);
  s.reset();
  assert.ok(s.nodes.every(n=>!n.u.length() && !n.v.length()));
  assert.ok(Object.values(s.state).every(v=>v===0));
});

for(const id of ['female-lab','identity-variant','combined-lab']){
  test(id+' deforms actual GLB vertices through all relative targets',()=>{
    const face=createFacialProfile(facialFixture(id));
    const [{mesh,landmarks:l}]=face.records;
    const p=mesh.geometry.attributes.position,rest=new Vector3(),moved=new Vector3();
    const sample=()=>{
      const peaks={left:0,right:0,cheek:0,nose:0,chin:0,all:0};
      for(let i=0;i<p.count;i++){
        rest.fromBufferAttribute(p,i);
        mesh.getVertexPosition(i,moved);
        const mm=1000*moved.distanceTo(rest);
        const x=(rest.x-l.mid)/l.half,y=(rest.y-l.mouth.y)/l.height;
        peaks.all=Math.max(peaks.all,mm);
        if(y>1.05||y<-.65||Math.abs(x)>2.1)assert.equal(mm,0);
        const zone=y>.27 && y<.65?(Math.abs(x)<.58?'nose':'cheek'):
          y<-.19?'chin':Math.abs(y)<.13 && Math.abs(x)>.5?(x>0?'left':'right'):null;
        if(zone)peaks[zone]=Math.max(peaks[zone],mm);
      }
      return peaks;
    };
    for(const name of Object.keys(musclePresets)){
      face.reset();
      for(let i=0;i<30;i++)face.update(name,1,1/60);
      const d=sample();
      assert.ok(d.all<10 && (name==='Neutral'?d.all===0:d.all>1),name+' '+d.all);
      if(name==='Angry')assert.ok(d.nose>2 && d.chin>1);
      if(name==='Playful'){
        assert.ok(d.right>d.left+2 && d.cheek>1);
        console.log(id,'Playful peak mm',d.all.toFixed(3));
        assert.ok(mesh.morphTargetInfluences[mesh.morphTargetDictionary.Act_Side_CheekLift]<0);
        const weights=mesh.morphTargetInfluences.slice();
        face.reset();
        for(let i=0;i<12;i++)face.update(name,1,1/24);
        assert.deepEqual(mesh.morphTargetInfluences,weights);
        assert.deepEqual(sample(),d);
      }
    }
    face.reset();
    assert.equal(sample().all,0);
  });
}
