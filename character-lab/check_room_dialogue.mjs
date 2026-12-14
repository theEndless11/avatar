import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseRequest,responseId,createRoomVoice,phraseGestures} from './preview/room-dialogue.js';
import {prepareCues} from './preview/female-articulation-speech.js';

test('a long silence separates strokes and a short consonant gap does not',()=>{
  const cues=[{time:0,viseme:1},{time:.6,viseme:0},{time:.73,viseme:4},
    {time:2,viseme:0},{time:2.7,viseme:0},{time:2.9,viseme:3},{time:5,viseme:0}];
  const sample=phraseGestures({cues,duration_seconds:5.5},['expand','underline'],0);
  assert.equal(sample(1).id,'expand');
  assert.equal(sample(2.5).left+sample(2.5).right,0);
  assert.equal(sample(3.9).id,'underline');
  assert.ok(sample(3.9).right>.1);
});

test('repeated replies vary arm motion on the audio clock',async t=>{
  const bank=JSON.parse(readFileSync(new URL('./output/room-lines/female.json',import.meta.url),'utf8').trimStart());
  const prior=globalThis.Audio;
  t.after(()=>{if(prior===undefined)delete globalThis.Audio;else globalThis.Audio=prior;});
  t.mock.method(globalThis,'fetch',async()=>({json:async()=>bank}));
  let player;
  globalThis.Audio=class{
    constructor(){player=this;}
    pause(){this.paused=true;}
    async play(){this.paused=false;this.currentTime=0;}
  };
  const voice=createRoomVoice(false);
  for(const [id,line] of Object.entries(bank)){
    const seen=new Set();
    for(let i=0;i<3;i++){
      await voice.say(id,()=>{});
      assert.equal(voice.frame.left+voice.frame.right,0);
      let peak=0;
      seen.add(voice.frame.id);
      for(let k=1;k<=24;k++){
        player.currentTime=line.duration_seconds*k/24;
        const frame=voice.frame;
        peak=Math.max(peak,frame.left+frame.right);
      }
      assert.ok(peak>.1,id);
    }
    assert.ok(seen.size>1);
  }
});

test('plans preserve order and reject unsupported steps before starting',()=>{
  assert.deepEqual(parseRequest('Could you walk to the window, turn back and then say hello?'),[
    {type:'walk',value:'window'},{type:'face'},{type:'line',value:'hello'}
  ]);
  assert.equal(parseRequest('please make it sunset then wave')[0].value,'sunset');
  assert.throws(()=>parseRequest('go left and fly away'));
  assert.throws(()=>parseRequest(Array(9).fill('nod').join(' then ')));
  assert.throws(()=>parseRequest('constructor'));
  assert.equal(parseRequest('Stop!')[0].type,'stop');
});

test('answers resolve at the current position and light',()=>{
  const question=parseRequest('Where are you?')[0].value;
  for(const [x,z,id] of [[0,-1.35,'window'],[-1.35,-1.14,'sofa'],[0,0,'middle'],[0,1,'near'],[2,0,'right'],[-2,0,'left']])
    assert.equal(responseId(question,{x,z}),id);
  assert.equal(responseId(parseRequest("What's it like outside?")[0].value,{},'night'),'night');
});

for(const actor of ['female','male'])test(actor+' responses all have matching PCM audio and mouth cues',()=>{
  const base=new URL('./output/room-lines/',import.meta.url);
  const bank=JSON.parse(readFileSync(new URL(actor+'.json',base),'utf8').trimStart());
  assert.equal(Object.keys(bank).length,27);
  for(const place of ['harbor','summit','orbit']){
    for(const [request,expected] of [['describe the view',place],['tell me more',place+'Detail'],['what time is it','deckNight'],['help','deckHelp'],['where are you','seated']]){
      const result=responseId(parseRequest(request)[0].value,{},'night',place,true);
      assert.equal(result,expected);
      assert.ok(bank[result]);
    }
  }
  for(const line of Object.values(bank)){
    const cues=prepareCues(line.cues);
    assert.ok(cues.some(c=>c.viseme>0));
    assert.equal(cues.at(-1).viseme,0);
    const bytes=readFileSync(new URL(line.audio,base));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    const duration=bytes.readUInt32LE(bytes.indexOf('data')+4)/32000;
    assert.ok(Math.abs(duration-line.duration_seconds)<.001&&cues.at(-1).time<=duration+.05);
  }
});
