import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Bone,Vector3} from './preview/vendor/three.module.js';
import {createConversationBody} from './preview/conversation-body.js';
import {createVoiceGestures} from './preview/voice-gestures.js';
import {gestures,gestureCatalog,gestureAt,sampleGesture,planGestures} from './preview/gesture-library.js';

function fixture(id){
  const b=readFileSync(new URL('./output/'+id+'-lab/'+id+'-lab.glb',import.meta.url));
  const {nodes,skins}=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
  const joints=new Set(skins.flatMap(s=>s.joints));
  const all=nodes.map((n,i)=>{
    const o=joints.has(i)?new Bone():new Group();
    o.name=n.name||'';
    if(n.rotation)o.quaternion.fromArray(n.rotation).normalize();
    if(n.scale)o.scale.fromArray(n.scale);
    if(n.translation)o.position.fromArray(n.translation);
    return o;
  });
  nodes.forEach((n,i)=>n.children?.forEach(k=>all[i].add(all[k])));
  const model=new Group();
  model.add(...all.filter(o=>!o.parent));
  return model;
}
test('export and timed labels are reusable and deterministic after seeking',()=>{
  assert.deepEqual(JSON.parse(readFileSync('output/gesture-library.json','utf8')),gestureCatalog);
  const beats=Array.from({length:24},(_,i)=>({time:i*.64,strength:.85}));
  const track=planGestures(beats,16);
  assert.ok(track.length>=4&&track.length<8);
  for(let i=1;i<track.length;i++)assert.ok(track[i].start>track[i-1].end+.3);
  const before=gestureAt(track,1.28);
  gestureAt(track,12);
  assert.deepEqual(gestureAt(track,1.28),before);
  const cue={id:'compare',start:0};
  assert.throws(()=>planGestures(beats,16,[cue]));
  cue.id='weigh-options';
  assert.throws(()=>planGestures(beats,16,[cue,cue]));
  assert.equal(gestureAt(planGestures(beats,16,[cue]),1).id,cue.id);
  assert.equal(gestureAt([],1).left,0);
});
test('all gesture paths move the exported rig and release the wrists and fingers',()=>{
  const m=fixture('female'),arms=createVoiceGestures(m),rest=[],paths=new Set();
  m.traverse(o=>{if(o.isBone)rest.push([o,o.quaternion.clone()]);});
  const wrists=['L','R'].map(s=>m.getObjectByName('wrist.'+s));
  for(const g of gestures){
    const samples=[];
    for(let i=0;i<=40;i++){
      arms.apply(sampleGesture(g.id,g.duration*i/40),1);
      const pair=wrists.map(o=>o.getWorldPosition(new Vector3()));
      assert.ok(pair[0].distanceTo(pair[1])>.13,g.id);
      for(const [k,v] of pair.entries()){
        assert.ok(v.y>.83&&v.y<1.37&&v.z>.1,g.id);
        if(i)assert.ok(v.distanceTo(samples[i-1][k])*40/g.duration<1.15,g.id);
      }
      samples.push(pair);
    }
    assert.ok(samples.every((pair,i)=>i!==40||pair.every((v,k)=>v.distanceTo(samples[0][k])<1e-6)));
    paths.add(JSON.stringify(samples));
    arms.beforeFrame();
    for(const [o,q] of rest)assert.ok(o.quaternion.equals(q),o.name);
  }
  assert.equal(paths.size,36);
});
for(const id of ['female','combined'])test(id+' torso motion restores all bones and respects mixer changes',()=>{
  const model=fixture(id),body=createConversationBody(model);
  const bones=body.bones.map(name=>model.getObjectByName(name));
  assert.ok(bones.length>=8);
  const rest=bones.map(b=>b.quaternion.clone());
  for(let i=0;i<100;i++)body.update(1/60,{accent:.9,energy:.8,left:1});
  assert.ok(bones.filter((b,i)=>b.quaternion.angleTo(rest[i])>.015).length>=5);
  bones[0].rotation.set(.1,.2,.3);
  rest[0].copy(bones[0].quaternion);
  body.reset();
  assert.ok(bones.every((b,i)=>b.quaternion.equals(rest[i])));
});
test('speech lifts the wrist into the portrait and sweeps inward without crossing the chest',()=>{
  const m=fixture('female'),arms=createVoiceGestures(m),body=createConversationBody(m);
  let height=0;
  for(const left of [0,.5,.75,1]){
    body.beforeFrame();arms.apply({left,right:0,speaking:true},1);
    for(let i=0;i<25;i++)body.update(1/60,{left,accent:left,energy:left});
    const wrist=m.getObjectByName('wrist.L').getWorldPosition(new Vector3());
    // Only the active hand reaches forward. At zero lift it hangs beside the thigh.
    assert.ok(wrist.y>height && wrist.z>(left ? .15 : .09) && wrist.x>.12);
    if(!left)assert.ok(wrist.z<.14);
    if(left>=.75)assert.ok(wrist.x<.23 && wrist.y>1.11 && wrist.y<1.22);
    height=wrist.y;
  }
});
