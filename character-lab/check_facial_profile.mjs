import {test} from 'node:test';
import assert from 'node:assert/strict';
import {facialFixture} from './tools/facial-fixture.mjs';
import {createFacialProfile, musclePresets} from './preview/facial-profile.js';

for(const id of ['female-lab','identity-variant','combined-lab']){
  test(id+' preserves identity and animates the lower face',()=>{
    const model=facialFixture(id);
    const face=createFacialProfile(model);
    assert.equal(face.records.length,1);
    const {mesh,landmarks:l,sealRepaired}=face.records[0];
    assert.equal(sealRepaired,id==='identity-variant');
    const g=mesh.geometry,p=g.attributes.position;
    const deltas=g.morphAttributes.position;
    const lookup=key=>deltas[mesh.morphTargetDictionary[key]];
    if(lookup('LipSeal')){
      let peak=0;
      for(let i=0;i<p.count;i++)peak=Math.max(peak,Math.abs(lookup('LipSeal').getY(i)));
      assert.ok(peak<l.half*.14);
    }
    const regions={};
    for(const name of Object.keys(musclePresets)){
      if(name==='Neutral')continue;
      face.reset();
      face.update(name,1,1);
      let left=0,right=0,cheek=0,nose=0,chin=0;
      for(let i=0;i<p.count;i++){
        const x=(p.getX(i)-l.mid)/l.half,y=(p.getY(i)-l.mouth.y)/l.height;
        if(y<-.6||y>1||Math.abs(x)>2.1)continue;
        let dx=0,dy=0,dz=0;
        for(const key of Object.keys(musclePresets[name])){
          const k=mesh.morphTargetDictionary['Act_'+key];
          const v=mesh.morphTargetInfluences[k],a=deltas[k];
          dx+=a.getX(i)*v;dy+=a.getY(i)*v;dz+=a.getZ(i)*v;
        }
        const d=1000*Math.hypot(dx,dy,dz);
        assert.ok(Number.isFinite(d)&&d<10);
        if(y>.27&&y<.65) {
          if(Math.abs(x)<.58)nose=Math.max(nose,d);
          else cheek=Math.max(cheek,d);
        }
        if(y<-.19)chin=Math.max(chin,d);
        if(Math.abs(y)<.13 && Math.abs(x)>.5){
          if(x>0)left=Math.max(left,d);else right=Math.max(right,d);
        }
      }
      regions[name]={left,right,cheek,nose,chin};
      assert.ok(Math.max(left,right,cheek,nose,chin)>1,name);
    }
    const {Angry,Playful}=regions;
    assert.ok(Angry.nose>2 && Angry.chin>1 && Angry.left>1);
    assert.ok(Playful.right>Playful.left+2 && Playful.cheek>1);
    console.log(id,'peak corrective motion (mm)',{Angry,Playful});
    face.update('Angry',1,.2,{seal:1});
    for(const key of ['CornerDepress','ChinRaise','LipPress','CornerLiftR','DimpleR'])assert.equal(face.state[key],0);
    face.reset();
    assert.ok(mesh.morphTargetInfluences.every(x=>x===0));
    const count=deltas.length;
    createFacialProfile(model);
    assert.equal(count,deltas.length);
  });
}
test('missing landmarks leave a model alone',()=>{
  const group=facialFixture('female-lab');
  group.clear();
  const profile=createFacialProfile(group);
  assert.equal(profile.records.length,0);
  profile.update('Joyful',1,.016);
});
