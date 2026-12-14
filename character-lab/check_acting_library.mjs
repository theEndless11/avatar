import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readManifest,inspectRig,remapRig} from './preview/rig-profile.js';
import {expressions,actions,actionPose,applyExpression,createActingMotion,addExpressionTargets} from './preview/acting-library.js';
import * as T from './preview/vendor/three.module.js';
import {hierarchy} from './tools/world-fixture.mjs';
import {createVoiceGestures} from './preview/voice-gestures.js';

test('wave shows the palm, then releases to a low, unclenched rest',()=>{
  const root=hierarchy('female-lab'),acting=createActingMotion(root),arms=createVoiceGestures(root);
  const point=name=>root.getObjectByName(name+'R').getWorldPosition(new T.Vector3());
  const pose=t=>{
    acting.beforeFrame();
    const motion=actionPose('Wave',t);
    arms.apply(motion,1);
    acting.update(null,0,motion,t,true,.016);
    const wrist=point('wrist'),up=point('finger3-1').sub(wrist).normalize();
    const palm=up.clone().cross(point('finger5-1').sub(point('finger2-1'))).normalize();
    if(motion.wave===1){
      assert.ok(palm.z>.92&&up.y>.9);
      assert.ok(point('finger1-3').x>wrist.x);
    }
    return wrist;
  };
  const start=pose(0);
  assert.ok(start.z<.13&&point('finger3-3').y<start.y-.10);
  for(let i=1;i<100;i++)pose(i/100);
  assert.ok(pose(1).distanceTo(start)<1e-6);
});

test('profile selection and missing features',()=>{
  for(const [folder,profile] of [['female-lab','female'],['identity-variant','female'],['combined-lab','combined']]){
    const file=profile==='female'?'female-lab':'combined-lab';
    const manifest=readManifest(readFileSync(new URL('./output/'+folder+'/'+file+'.glb',import.meta.url)).buffer);
    assert.equal(inspectRig(manifest).profile,profile);
    manifest.meshes=[];
    assert.throws(()=>inspectRig(manifest),/missing/);
  }
  assert.throws(()=>inspectRig({nodes:[]}),/skeleton/);
  assert.throws(()=>inspectRig({buffers:[{uri:'other.bin'}]}),/Embed/);
});
test('rig aliases preserve binary geometry and reject missing or colliding source names',()=>{
  const buffer=readFileSync(new URL('./output/female-lab/female-lab.glb',import.meta.url)).buffer;
  const body=b=>new Uint8Array(b,new DataView(b).getUint32(12,true)+20);
  const renamed=remapRig(buffer,{nodes:{head:'Skull'},targets:{Smile:'Happy'}});
  assert.deepEqual(body(renamed),body(buffer));
  assert.throws(()=>inspectRig(readManifest(renamed)),/missing/);
  assert.equal(inspectRig(readManifest(remapRig(renamed,{nodes:{Skull:'head'},targets:{Happy:'Smile'}}))).profile,'female');
  assert.throws(()=>remapRig(buffer,{nodes:{head:'jaw'}}),/Ambiguous/);
  assert.throws(()=>remapRig(buffer,{targets:{Missing:'Smile'}}),/Missing/);
});
test('distinct held expressions and no idle jaw or downturn override during speech',()=>{
  for(const sample of [null,{expression:{BrowRaise:.18,Smile:.25,BrowFrown:0},blink:0}]){
    const poses=new Set();
    for(const name of Object.keys(expressions)){
      const data={};
      applyExpression({setShape(k,v){data[k]=v;},setBlinkPose(){}},name,sample);
      assert.ok(Object.values(data).every(x=>Number.isFinite(x)&&x>=0&&x<=1));
      poses.add(JSON.stringify(data));
      if(sample) assert.equal(data.JawOpen+data.Downturn+data.LipPucker+data.LipSeal,0);
    }
    assert.equal(poses.size,10);
  }
});
test('morph fitting follows shifted and scaled local eye positions',()=>{
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([13,5,0,7,5,0,10,1,0,13,1,0],3));
  g.morphTargetsRelative=true;
  g.morphAttributes.position=['BlinkL','BlinkR','Smile','BrowRaise'].map((name,i)=>{
    const attr=new T.Float32BufferAttribute(new Float32Array(12),3);
    attr.name=name;
    if(i===3){attr.setY(0,1);attr.setY(1,1);}else attr.setY(i,1);
    return attr;
  });
  const mesh=new T.Mesh(g);
  assert.equal(addExpressionTargets(mesh),true);
  const brow=g.morphAttributes.position[mesh.morphTargetDictionary.OneBrow];
  assert.equal(brow.getY(0),1);assert.equal(brow.getY(1),0);
  addExpressionTargets(mesh);
  assert.equal(mesh.morphTargetInfluences.length,7);
});
test('gestures return to rest and applied rotations do not accumulate',()=>{
  const root=new T.Group(),head=new T.Bone();head.name='Head';root.add(head);
  const acting=createActingMotion(root);
  for(const action of actions){
    for(const t of [0,1])assert.ok(Object.values(actionPose(action,t)).every(v=>Math.abs(v)<1e-8));
    const p=actionPose(action,.625);
    assert.ok(Object.values(p).some(v=>Math.abs(v)>.01));
    for(let i=0;i<10;i++)acting.update(null,0,p,.625,true,.016);
    acting.reset();
    assert.ok(head.quaternion.equals(new T.Quaternion()));
  }
});
