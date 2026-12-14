import {writeFileSync} from 'node:fs';
import {gestureCatalog,sampleGesture} from '../preview/gesture-library.js';
const output=new URL('../output/',import.meta.url);
writeFileSync(new URL('gesture-library.json',output),JSON.stringify(gestureCatalog,null,2));
const fps=30;
const rows=gestureCatalog.gestures.map(({id,hand,intent,example,duration})=>{
  const frames=[];
  for(let i=0;i<=Math.ceil(duration*fps);i++){
    const t=Math.min(i/fps,duration);
    const {paths}=sampleGesture(id,t);
    frames.push([t,...paths.flat()].map(x=>+x.toFixed(6)));
  }
  const columns=['timeSeconds',...['left','right'].flatMap(side=>gestureCatalog.channels.map(k=>side+'_'+k))];
  return JSON.stringify({version:1,id,hand,intent,example,duration,source:'authored',fps,columns,frames});
});
writeFileSync(new URL('gesture-sequences.jsonl',output),rows.join('\n')+'\n');
