import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from './preview/vendor/three.module.js';
import {blinkEnvelope,createArticulationBlink} from './preview/articulation-blink.js';

const model=new THREE.Group(), mesh=new THREE.Mesh();
mesh.morphTargetDictionary={LipSeal_0:0,Blink_1:1,Blink_2:2,Blink_3:3,Blink_4:4};
mesh.morphTargetInfluences=[.6,0,0,0,0]; model.add(mesh);
const blink=createArticulationBlink(model);
for(let step=0;step<=100;step++) {
  const value=step/100;
  blink.set(value);
  const weights=mesh.morphTargetInfluences.slice(1);
  assert.ok(weights.every(weight=>weight>=0 && weight<=1));
  assert.ok(Math.abs(weights.reduce((sum,weight,index)=>sum+weight*(index+1)/4,0)-value)<1e-10);
  assert.equal(mesh.morphTargetInfluences[0],.6);
}
for(const invalid of [NaN,Infinity,-1]) {blink.set(invalid);assert.equal(blink.amount,0);}
assert.equal(blinkEnvelope(.08),1);
assert.equal(blinkEnvelope(.12),1);
assert.equal(blinkEnvelope(.28),0);
assert.equal(blinkEnvelope(NaN),0);
assert.ok(blinkEnvelope(.04)>.4 && blinkEnvelope(.2)>.4);
assert.throws(()=>createArticulationBlink(new THREE.Group()),/missing/);
const output=new URL('./output/articulation/',import.meta.url);
const asset=fs.readFileSync(new URL('articulation.glb',output));
const report=JSON.parse(fs.readFileSync(new URL('eyelid-inspection.json',output)));
assert.equal(report.asset_sha256,crypto.createHash('sha256').update(asset).digest('hex'));
assert.equal(report.maximum_lower_face_motion_mm,0);
for(const name of ['Eye_L','Eye_R']) {
  assert.ok(report.eyes[name].neutral_visible_rays>100);
  assert.equal(report.eyes[name].uncovered_at_closure,0);
  assert.ok(report.eyes[name].maximum_edge_gap_mm<.2);
  const coverage=report.eyes[name].visible_rays_at_sixteenth_steps;
  assert.equal(coverage.length,17);
  assert.ok(coverage.every((value,index)=>index===0 || value<=coverage[index-1]));
}
console.log('Blink weights/envelope checks passed; lip controls remain independent.');
