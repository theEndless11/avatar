import {MathUtils} from './vendor/three.module.js';

const unit=x=>Number.isFinite(x)?MathUtils.clamp(x,0,1):0;
const rates={LipVolume:64,CheekVolume:32,ChinFollow:42,Compression:50,
  JawDrape:39,CornerPull:48,CheekGather:35};
export const tissueModes=Object.keys(rates);

export function createSpeechTissue(){
  const state={},position={},velocity={};
  function reset(){
    for(const key of tissueModes)state[key]=position[key]=velocity[key]=0;
  }
  reset();
  function update(pose,dt){
    const seal=unit(pose?.seal),roll=unit(pose?.lowerLipRoll);
    const free=1-Math.max(seal,roll);
    const jaw=unit(pose?.jaw),round=unit(pose?.pucker),wide=unit(pose?.stretch);
    const time=unit(dt);
    // Exact critically damped response to a held pose. The cheek pad
    // trails the faster lip ring, including during release into silence.
    function follow(key,target){
      const rate=rates[key],decay=Math.exp(-rate*time);
      const offset=position[key]-MathUtils.clamp(target,-1,1);
      const slope=velocity[key]+rate*offset;
      position[key]+=(offset+slope*time)*decay-offset;
      velocity[key]=(velocity[key]-rate*slope*time)*decay;
      if(!target && Math.abs(position[key])+Math.abs(velocity[key])<1e-8)
        position[key]=velocity[key]=0;
      state[key]=position[key];
    }
    // Clear momentum on contact so a brief seal cannot replay a prior vowel.
    if(!free)state.LipVolume=position.LipVolume=velocity.LipVolume=0;
    else {
      follow('LipVolume',free*(round-.72*wide-.28*jaw));
      state.LipVolume*=free;
    }
    // Opening draws skin down even on a wide vowel. Keep that motion
    // independent from the opposing lateral pulls of rounding and spreading.
    // Limit combined strain when a custom track drives multiple shapes hard.
    const pull=free/Math.max(1,(jaw+wide+round)/.84);
    follow('JawDrape',pull*jaw);
    follow('CornerPull',pull*wide);
    follow('CheekGather',pull*round);
    follow('CheekVolume',pull*(.68*wide-.7*round-.34*jaw));
    follow('ChinFollow',jaw*(1-seal)-.55*roll);
    follow('Compression',Math.max(seal,roll));
    return state;
  }
  return {state,update,reset};
}

const bell=(x,y)=>Math.exp(-x*x-y*y);
const smooth=MathUtils.smoothstep;
// Normalized rest coordinates and the profile's depth/edge falloff.
// Leave the inner lip seam to the authored contact correctives.
export function writeTissueDeltas(deltas,i,x,y,scale){
  const a=Math.abs(x),side=Math.tanh(6*x);
  const rim=smooth(Math.abs(y),.045,.115);
  const lip=scale*rim*(1-smooth(Math.abs(y),.19,.28))*bell(x/.65,(Math.abs(y)-.12)/.09);
  const cheek=scale*smooth(a,.7,1)*(1-smooth(y,.48,.73))*bell((a-1.08)/.49,(y-.18)/.32);
  const chin=scale*(1-smooth(y,-.24,-.15))*bell(x/.62,(y+.35)/.16);
  const corner=scale*smooth(a,.76,.94)*(1-smooth(Math.abs(y),.25,.42))*bell((a-.92)/.23,y/.18);
  deltas.LipVolume.setXYZ(i,-.019*side*lip,.009*Math.tanh(12*y)*lip,.047*lip);
  deltas.CheekVolume.setXYZ(i,.016*side*cheek,.014*cheek,.038*cheek);
  deltas.ChinFollow.setXYZ(i,0,-.046*chin,-.022*chin);
  // Continuous tissue between the lip corners, nasolabial fold and cheek pad.
  // Taper before the lids and preserve contact along the entire inner seam.
  const pad=scale*(1-smooth(y,.52,.73))*smooth(y,-.6,-.39);
  const free=pad*Math.max(smooth(a,.7,.93),smooth(Math.abs(y),.06,.17));
  const lower=free*bell((a-1.03)/.63,(y+.075)/.39);
  const upper=free*bell((a-1.08)/.61,(y-.36)/.36);
  const fold=free*bell((a-.81+.85*y)/.28,(y-.19)/.31);
  const fan=free*bell((a-.86)/.59,(y-.11)/.43);
  deltas.JawDrape.setXYZ(i,-side*.018*lower,-.069*lower-.037*upper-.022*fold,-.021*lower);
  deltas.CornerPull.setXYZ(i,side*(.071*fan+.032*upper),.046*upper+.035*fold,.026*fold-.018*fan);
  deltas.CheekGather.setXYZ(i,-side*(.042*fan+.012*upper),-.015*upper,.041*fold+.021*fan);
  // Compression pushes volume outward beside the corners and above the chin.
  deltas.Compression.setXYZ(i,.012*side*corner,.01*chin+.012*lower,.024*corner+.018*chin+.013*fan);
}
