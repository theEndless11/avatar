// Measure the extra skin displacement alone, excluding head motion and jaw rotation.
import {readFileSync} from 'node:fs';
import {facialFixture} from './facial-fixture.mjs';
import {createFacialProfile} from '../preview/facial-profile.js';
import {tissueModes} from '../preview/speech-tissue.js';
import {prepareCues,sampleArticulationSpeech} from '../preview/female-articulation-speech.js';
const sample=JSON.parse(readFileSync(new URL('../output/speech-sample.json',import.meta.url),'utf8').trimStart());
const cues=prepareCues(sample.cues);
for(const id of ['female-lab','identity-variant','combined-lab']){
  const profile=createFacialProfile(facialFixture(id));
  const [{mesh,landmarks:l}]=profile.records;
  const p=mesh.geometry.attributes.position;
  const regions={upperCheek:[],lowerCheek:[],besideNose:[],outerLip:[],chin:[]};
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)-l.mid)/l.half,y=(p.getY(i)-l.mouth.y)/l.height;
    if(p.getZ(i)<l.mouth.z-1.15*l.half)continue;
    if(x>.8&&x<1.45&&y>.25&&y<.58)regions.upperCheek.push(i);
    if(x>.82&&x<1.5&&y>-.29&&y<.12)regions.lowerCheek.push(i);
    if(x>.42&&x<.75&&y>.16&&y<.37)regions.besideNose.push(i);
    if(x<.65&&Math.abs(y)>.07&&Math.abs(y)<.18)regions.outerLip.push(i);
    if(x<.68&&y<-.25&&y>-.48)regions.chin.push(i);
  }
  const indexes=tissueModes.map(k=>mesh.morphTargetDictionary['Act_'+k]);
  const peak={};
  for(let t=0;t<cues.at(-1).time;t+=1/60){
    profile.update(null,0,1/60,sampleArticulationSpeech(cues,t));
    for(const [region,vertices] of Object.entries(regions)){
      let sum=0;
      for(const i of vertices){
        let x=0,y=0,z=0;
        for(const k of indexes){
          const a=mesh.geometry.morphAttributes.position[k],w=mesh.morphTargetInfluences[k];
          x+=w*a.getX(i);y+=w*a.getY(i);z+=w*a.getZ(i);
        }
        sum+=Math.hypot(x,y,z);
      }
      peak[region]=Math.max(peak[region]||0,sum*1000/vertices.length);
    }
  }
  console.log(id,'peak regional mean (mm)',Object.fromEntries(Object.entries(peak).map(([k,v])=>[k,+v.toFixed(3)])));
}
