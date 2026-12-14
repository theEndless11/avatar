import {prepareCues,sampleArticulationSpeech} from './female-articulation-speech.js';
import {speakingFrame} from './speech-motion.js';
import {seatedPoses} from './seated-poses.js';
import {gestures,sampleGesture} from './gesture-library.js';

export const places={left:[-2,0],right:[2,0],center:[0,0],window:[0,-1.35],sofa:[-1.35,-1.14],closer:[0,1.18]};
const actions=['Wave','Nod','Shrug','Bow','Welcome','Present','Shake head'];
const replies=[
  [/^(hi|hey|hello)( aster| there)?$/,'hello'],
  [/^(who are you|what('?s| is) your name)$/,'name'],
  [/^(what can you do|help)$/,'help'],
  [/^(where are we|describe (the |this )?(view|place|room|apartment)|what do you see)$/,'room'],
  [/^(tell me more|what else|what should i look at)$/,'detail'],
  [/^(where are you|where are you standing)$/,'location'],
  [/^(what time is it|how('?s| is) the light|what('?s| is) it like outside)$/,'light'],
  [/^(bye|goodbye|see you)$/,'goodbye'],
  [/^how are you( doing)?$/,'okay']
];

function parsePart(raw){
  const s=raw.trim().replace(/[.!?]+$/,'').replace(/^(can you |could you |would you )?(please )?/,'').replace(/ please$/,'');
  if(s==='stop'||s==='cancel')return {type:'stop'};
  if(/^(stand( up)?|get up)$/.test(s))return {type:'stand'};
  if(/^sit( down)?( on (the )?(sofa|couch))?$/.test(s))return {type:'sit'};
  const posture={'lean forward':'Listening','lean back':'Reclined','cross your legs':'Cross left','uncross your legs':'Upright'};
  const seatName=Object.hasOwn(posture,s)?posture[s]:Object.keys(seatedPoses).find(n=>n.toLowerCase()===s.replace(/^sit (down )?/,''));
  if(seatName)return {type:'sit',value:seatName};
  if(/^(speak|talk|reply|play reply)$/.test(s))return {type:'audio'};
  if(/^(turn back|face me|look at me|turn around)$/.test(s))return {type:'face'};
  const light=s.replace(/^(set (the )?(light(ing)? to )?|make it |switch to )/,'');
  if(['day','sunset','night'].includes(light))return {type:'light',value:light};
  const action=actions.find(a=>a.toLowerCase()===s.replace(/ your /,' ').replace(/ at me$/,''));
  if(action)return {type:'gesture',value:action};
  for(const [pattern,value] of replies)if(pattern.test(s))return {type:'line',value};
  const name=s.replace(/^(walk|go|come|move|return)\s+/,'').replace(/^(back )?(to |towards? |by )?(the )?/,'').replace(/^couch$/,'sofa').replace(/^centre$/,'center');
  if(Object.hasOwn(places,name))return {type:'walk',value:name};
  throw new Error('Try “walk to the window, wave, then say hello” or “where are you?”');
}

export function parseRequest(input){
  const parts=input.toLowerCase().split(/\s*(?:[,;]\s*(?:and )?(?:then )?|\s+and then\s+|\s+then\s+|\s+and\s+)\s*/);
  if(parts.length>8)throw new Error('Use up to eight steps at once.');
  return parts.map(s=>parsePart(s.trim().replace(/^say /,'')));
}
export function responseId(value,p,light,location='home',seated=false){
  if(value==='location'&&seated)return location==='home'?'couch':'seated';
  if(location!=='home'){
    if(value==='room'||value==='location')return location;
    if(value==='detail')return location+'Detail';
    if(value==='light')return 'deck'+light[0].toUpperCase()+light.slice(1);
    if(value==='help')return 'deckHelp';
  }
  if(value==='detail')return 'room';
  if(value==='light')return light;
  if(value!=='location')return value;
  if(p.z<-.86&&p.x<-.7)return 'sofa';
  if(p.x<-.78)return 'left';
  if(p.x>.78)return 'right';
  if(p.z>.62)return 'near';
  return p.z<-.7?'window':'middle';
}

// One local playback channel, independent of the user's uploaded voice track.
const replyMotions={
  harbor:['present-right','open-explanation','detail'],
  summit:['open-explanation','present-left','quiet-point'],
  orbit:['welcome-in','present-right','expand'],
  harborDetail:['underline','expand'],summitDetail:['quiet-point','detail'],
  orbitDetail:['present-left','separate'],seated:['invite','appreciate'],
  hello:['open-explanation','welcome-in','invite'],
  room:['double-beat','expand','separate'],
  okay:['soft-accent','appreciate','reassure'],
  name:['self-reference','acknowledge'],
  help:['offer-help','build-up','next-step'],
  goodbye:['close-topic','appreciate'],
  window:['quiet-point','present-left'],
  sofa:['gentle-beat','detail'],
  left:['present-right','underline'],right:['present-left','soft-accent'],
  day:['open-explanation','same-level'],night:['slow-down','gentle-beat'],
  sunset:['expand','contrast']
};

// Split at actual silent intervals. Give short clauses a smaller gesture and
// allow the hands to come down before the next clause starts.
export function phraseGestures(line,choices,offset){
  const spans=[];
  let start=0;
  for(let i=0;i<line.cues.length;i++){
    const cue=line.cues[i];
    if(cue.viseme!==0)continue;
    let next=i+1;
    while(next<line.cues.length&&!line.cues[next].viseme)next++;
    const resume=line.cues[next]?.time??line.duration_seconds;
    if(resume-cue.time>.48&&cue.time-start>1.15&&line.duration_seconds-resume>1.25){
      spans.push([start,cue.time+.24]);
      start=resume-.22;
    }
    i=next-1;
  }
  spans.push([start,line.duration_seconds]);
  const clips=spans.map(([a,b],i)=>{
    const clip=gestures.find(g=>g.id===choices[(offset+i)%choices.length]);
    return {a,b,clip,gain:Math.min(.81,.81*(b-a)/clip.duration)};
  });
  return time=>{
    const {a,b,clip,gain}=clips.find(c=>time<=c.b)||clips.at(-1);
    return sampleGesture(clip.id,(time-a)*clip.duration/(b-a),gain);
  };
}
export function createRoomVoice(male){
  const counts=new Map();
  const player=new Audio(),base='../output/room-lines/';
  const bank=fetch(base+(male?'male':'female')+'.json').then(r=>r.json()).catch(()=>null);
  let generation=0,active=null;
  function cancel(){
    generation++;active=null;player.pause();
  }
  async function say(id,caption){
    cancel();
    const token=generation,lines=await bank;
    if(token!==generation)return;
    if(!lines?.[id])throw new Error('Local voice unavailable.');
    const line=lines[id],cues=prepareCues(line.cues);
    caption(line.text);
    player.src=base+line.audio;
    const choices=replyMotions[id]||['gentle-beat','detail','soft-accent'];
    const count=counts.get(id)||0;
    const movement=phraseGestures(line,choices,count);
    counts.set(id,count+1);
    active={id,sample(time){
      const pose=sampleArticulationSpeech(cues,time);
      return {pose,energy:pose.jaw,accent:pose.stretch,...movement(time)};
    }};
    try{await player.play();}
    catch(e){if(token===generation){active=null;throw new Error('Click the room to enable audio and ask again.');}}
  }
  return {say,cancel,get busy(){return !!active&&!player.ended&&!player.error;},
    get frame(){return active&&!player.paused&&!player.ended?speakingFrame(active,player.currentTime):null;}};
}
