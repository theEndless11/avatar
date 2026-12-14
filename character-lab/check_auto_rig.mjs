import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readManifest} from './preview/rig-profile.js';
import {autoRig} from './preview/auto-rig.js';

import {strippedBody} from './auto_rig_fixture.mjs';
function verify(result){
  const {buffer,bones}=result,doc=readManifest(buffer);
  const base=28+new DataView(buffer).getUint32(12,true);
  const array=(i,T,n)=>new T(buffer,base+doc.bufferViews[i].byteOffset,n);
  const counts={};
  for(const skin of doc.skins){
    assert.equal(skin.joints.length,bones);
    const matrices=array(doc.accessors[skin.inverseBindMatrices].bufferView,Float32Array,bones*16);
    const world=[];
    for(const [i,id] of skin.joints.entries()){
      const parent=doc.nodes.findIndex(n=>n.children?.includes(id));
      world[id]=doc.nodes[id].translation.map((v,k)=>v+(world[parent]?.[k]||0));
      for(let k=0;k<3;k++)assert.ok(Math.abs(world[id][k]+matrices[i*16+12+k]-(doc.nodes[0].translation?.[k]||0))<1e-5);
    }
    for(const p of doc.meshes[skin.extras.sourceMesh].primitives){
      const a=doc.accessors[p.attributes.WEIGHTS_0],n=a.count*4;
      const w=array(a.bufferView,Float32Array,n),ids=array(doc.accessors[p.attributes.JOINTS_0].bufferView,Uint16Array,n);
      for(let i=0;i<n;i+=4){
        assert.ok(Math.abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1)<1e-5);
        for(let k=i;k<i+4;k++){
          assert.ok(w[k]>=0&&ids[k]<bones);
          const name=doc.nodes[skin.joints[ids[k]]].name;
          counts[name]=(counts[name]||0)+w[k];
        }
      }
      assert.equal(p.targets.length,13);
      for(const t of p.targets){
        const s=doc.accessors[t.POSITION].sparse;
        if(!s)continue;
        const indexes=array(s.indices.bufferView,Uint32Array,s.count);
        assert.ok(indexes.every((v,i)=>v<a.count&&(!i||v>indexes[i-1])));
        assert.ok(array(s.values.bufferView,Float32Array,3*s.count).every(Number.isFinite));
      }
    }
  }
  assert.ok(counts.jaw>1);
  return counts;
}
test('bind the imported bust once and preserve the rest pose',()=>{
  const r=autoRig(readFileSync('output/auto-rig/hy3d-source.glb').buffer);
  assert.equal(r.bones,5);verify(r);
  assert.throws(()=>autoRig(r.buffer),/existing skeleton/);
});
test('bind the stripped and translated female body with separate wrist weights',()=>{
  const r=autoRig(strippedBody());
  assert.equal(r.bones,19);
  const counts=verify(r);
  for(const side of ['L','R']){
    const [x,y]=r.fit.limbs[side].wrist;
    assert.ok(Math.abs(x)>.22&&Math.abs(x)<.29&&y>.57&&y<.64);
    for(const joint of ['wrist','lowerarm01','upperarm01','thigh','shin','foot'])assert.ok(counts[joint+side]>5,joint);
  }
});

