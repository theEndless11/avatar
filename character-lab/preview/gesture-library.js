// Model-space controls. Each path passes through preparation, stroke and
// follow-through poses, then returns to the same relaxed pose on both sides.
// Columns are lift, arm spread, inward turn, wrist roll and wrist flexion.
// Lift is normalized. All other columns are radians, mirrored by the adapter.
const poses={
  rest:[0,0,0,0,0],
  low:[.29,.01,.04,.04,.04], ready:[.41,.04,.06,.09,.06],
  high:[.76,.03,.08,.14,.04], tap:[.46,.04,.04,-.06,-.08],
  offer:[.61,.08,-.06,.25,.09], open:[.62,.17,-.14,.24,.03],
  aside:[.5,.19,-.17,.06,.03], lowOut:[.32,.12,-.13,.06,-.06],
  wide:[.68,.23,-.18,.18,.06], inward:[.63,-.025,.13,.09,.04],
  gather:[.48,-.035,.12,.16,.06], hold:[.67,.08,.02,-.12,-.09],
  settle:[.38,.095,-.035,-.14,-.11], edge:[.7,.12,-.11,-.085,.1],
  near:[.74,-.045,.16,-.05,.06], flat:[.54,.1,-.08,-.19,-.11],
  small:[.54,-.02,.12,-.08,.02], rise:[.79,.12,-.06,.19,.075]
};
const rows=[
  // id, intent, example phrase, seconds, left path, right path
  ['gentle-beat','emphasis','One thing',1.92,'','ready high tap'],
  ['soft-accent','emphasis','Especially here',2.02,'low offer ready',''],
  ['double-beat','emphasis','Step by step',2.56,'','ready high tap hold ready'],
  ['quiet-point','emphasis','Just this',1.86,'low small low',''],
  ['underline','emphasis','The important part',2.26,'','gather flat aside'],
  ['sum-up','summary','In short',2.36,'low gather settle','ready small settle'],
  ['open-explanation','explanation','Here is how',2.38,'ready offer open','low ready low'],
  ['expand','explanation','More broadly',2.63,'small open wide','gather offer wide'],
  ['narrow','explanation','More precisely',2.49,'aside offer small','lowOut open gather'],
  ['detail','explanation','For example',2.12,'','low small offer ready'],
  ['build-up','sequence','It grows over time',2.68,'low ready offer rise','low ready offer'],
  ['next-step','sequence','Next',2.2,'','gather offer edge'],
  ['first-option','comparison','On one hand',2.31,'ready open aside',''],
  ['second-option','comparison','On the other hand',2.4,'','low ready wide open'],
  ['weigh-options','comparison','Either way',3.05,'offer high ready offer','low ready high offer'],
  ['contrast','comparison','Whereas',2.98,'high offer ready low','low ready open edge'],
  ['same-level','comparison','They are equal',2.55,'low hold flat','ready offer flat'],
  ['separate','comparison','Two different things',2.45,'small hold aside','gather hold aside'],
  ['invite','invitation','What do you think',2.58,'low offer high','ready offer open'],
  ['offer-help','invitation','I can help',2.4,'','near offer open'],
  ['welcome-in','invitation','Come in',2.76,'wide offer gather','open high gather'],
  ['ask','question','Why is that',2.24,'ready rise offer',''],
  ['uncertain','question','Maybe',2.45,'lowOut offer ready','ready rise lowOut'],
  ['clarify','question','Do you mean',2.22,'','ready inward hold'],
  ['acknowledge','agreement','I see',2.01,'','low inward ready'],
  ['agree','agreement','Exactly',2.13,'ready high gather','low ready low'],
  ['appreciate','agreement','Thank you',2.52,'offer near low','ready inward low'],
  ['self-reference','reference','For me',2.33,'','offer near inward'],
  ['shared-reference','reference','Together',2.6,'open inward small','aside inward small'],
  ['present-left','reference','Over here',2.48,'gather rise wide',''],
  ['present-right','reference','Over there',2.48,'','ready edge open aside'],
  ['pause','regulation','One moment',2.37,'ready hold hold settle',''],
  ['slow-down','regulation','Take it slowly',2.95,'hold settle flat lowOut','offer settle flat lowOut'],
  ['reassure','regulation','It is okay',2.57,'','offer flat settle'],
  ['close-topic','summary','That covers it',2.53,'edge flat low','hold flat lowOut'],
  ['return-to-topic','summary','Back to this',2.5,'aside offer inward','']
];

export const gestures=rows.map(([id,intent,example,duration,left,right])=>{
  const path=value=>['rest',...(value?value.split(' '):[]),'rest'].map(k=>poses[k]);
  return {id,intent,example,duration,hand:left&&right?'both':left?'left':'right',
    left:path(left),right:path(right)};
});
const lookup=new Map(gestures.map(g=>[g.id,g]));
export const gestureCatalog={version:1,source:'authored',timeUnit:'seconds',space:'avatar relative, mirrored by side',
  channels:['lift','spreadRad','inwardRad','rollRad','flexRad'],interpolation:'uniform monotone cubic Hermite, harmonic tangents, zero endpoint velocity',gestures};

function samplePath(keys,t,gain){
  const x=Math.min(1,Math.max(0,t))*(keys.length-1);
  const i=Math.min(keys.length-2,Math.floor(x)),u=x-i,w=u*u*(3-2*u);
  // Carry velocity through intermediate poses, stopping only at reversals.
  const slope=(a,b)=>a*b>0?2*a*b/(a+b):0;
  return keys[i].map((v,j)=>{
    const next=keys[i+1][j],d=next-v;
    const enter=i?slope(v-keys[i-1][j],d):0;
    const leave=i+2<keys.length?slope(d,keys[i+2][j]-next):0;
    return gain*(v+d*w+u*(1-u)*((1-u)*enter-u*leave));
  });
}
export function sampleGesture(id,seconds,gain=1){
  const g=lookup.get(id);
  if(!g||!Number.isFinite(seconds)||!Number.isFinite(gain)||gain<0||gain>1)throw new RangeError('Invalid gesture sample');
  const left=samplePath(g.left,seconds/g.duration,gain),right=samplePath(g.right,seconds/g.duration,gain);
  return {id,left:left[0],right:right[0],paths:[left,right],speaking:true};
}

// Audio gives timing, not semantic labels. Only a supplied track asserts intent.
const conversational=['gentle-beat','soft-accent','detail','open-explanation','quiet-point','underline','soft-accent','double-beat','open-explanation','detail'];
export function planGestures(beats,duration,labels){
  let end=0;
  if(labels!==undefined){
    if(!Array.isArray(labels))throw new Error('Expected gestures array');
    return labels.map(({id,start,gain=1,text='',source})=>{
      const g=lookup.get(id);
      if(!g||!Number.isFinite(start)||start<end||start+g.duration>duration+1e-6||
         !Number.isFinite(gain)||gain<0||gain>1||typeof text!=='string')throw new Error('Invalid, overlapping or out-of-range gesture '+id);
      end=start+g.duration;
      return {id,start,end,gain,text,source:source==='audio'?'audio':'supplied'};
    });
  }
  const track=[];
  for(const beat of beats){
    const g=lookup.get(conversational[track.length%conversational.length]);
    const start=beat.time-g.duration*.5;
    if(start<end||start+g.duration>duration||beat.strength<.51)continue;
    track.push({id:g.id,start,end:start+g.duration,gain:.62+.22*beat.strength,source:'audio'});
    end=start+g.duration+.38;
  }
  return track;
}

export function gestureAt(track,t){
  const clip=track.find(c=>t>=c.start&&t<c.end);
  return clip?sampleGesture(clip.id,t-clip.start,clip.gain):{left:0,right:0,speaking:true};
}
