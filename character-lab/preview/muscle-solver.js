import {Vector3} from './vendor/three.module.js';

// Lengths in half interocular distances, time in seconds. Spring and drag
// constants are divided by a reference lumped mass. The skin binding uses
// these same insertion displacements for one unit of each action (left side).
export const strokes={
  CornerLiftL:[.072,.129,-.037],CornerLiftR:[-.072,.129,-.037],
  DimpleR:[-.012,.055,-.068],CornerDepress:[.018,-.10,-.018],
  CheekLift:[.024,.094,.082],CheekStretch:[-.05,-.082,-.056],
  NoseWrinkle:[.013,.104,.046],NostrilFlare:[.064,.008,.035],
  ChinRaise:[0,.087,.085],LipPress:[.055,-.05,-.052]
};
export const bilateral=['CheekLift','CheekStretch','CornerDepress','NoseWrinkle','NostrilFlare'];
const clamp=x=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0;
const h=1/240, tether=1250;

export function createMuscleSolver(){
  const nodes=[],links=[],fibers=[],state={},difference={};
  const direction=new Vector3(),force=new Vector3();
  let remainder=0;
  function node(name,x,y,z,mass,contact=''){
    const n={name,rest:new Vector3(x,y,z),u:new Vector3(),v:new Vector3(),
      force:new Vector3(),mass,contact,fibers:[]};
    nodes.push(n);
    return n;
  }
  function link(a,b,k){
    links.push({a,b,k,rest:b.rest.clone().sub(a.rest)});
  }
  function fiber(n,key,side=1,vertical=1){
    const stroke=new Vector3(...strokes[key]);
    stroke.x*=side;
    stroke.y*=vertical;
    // At full excitation the slack length shortens by 2 strokes.
    // One stroke then balances the local passive foundation load.
    const f={n,key,side,stroke,anchor:stroke.clone().multiplyScalar(6),
      slack:4*stroke.length(),activation:0,goal:0};
    n.fibers.push(f);
    fibers.push(f);
  }
  const chin=node('chin',0,-.52,-.1,1.2,'lip');
  fiber(chin,'ChinRaise');
  let otherNose,otherUpper,otherLower;
  for(const side of [1,-1]){
    const tag=side===1?'L':'R';
    const upper=node('upperLip'+tag,side*.23,.1,0,.65,'lip');
    const lower=node('lowerLip'+tag,side*.23,-.1,0,.65,'lip');
    fiber(upper,'LipPress',side);
    fiber(lower,'LipPress',side,-1);
    link(lower,chin,155);
    if(otherUpper){
      link(upper,otherUpper,110);
      link(lower,otherLower,110);
    }
    otherUpper=upper;
    otherLower=lower;
    const cheek=node('cheek'+tag,side*1.03,.9,-.26,1.65);
    const nose=node('nose'+tag,side*.39,.84,.15,.55);
    const corner=node('corner'+tag,side*.74,.04,-.12,.9,'corner');
    fiber(cheek,'CheekLift',side);
    fiber(cheek,'CheekStretch',side);
    fiber(nose,'NoseWrinkle',side);
    fiber(nose,'NostrilFlare',side);
    fiber(corner,'CornerLift'+tag);
    fiber(corner,'CornerDepress',side);
    link(cheek,nose,135);
    link(cheek,corner,190);
    link(nose,upper,95);
    link(corner,upper,100);
    link(corner,lower,115);
    link(corner,chin,80);
    if(otherNose)link(nose,otherNose,125);
    otherNose=nose;
    const dimple=node('dimple'+tag,side*.95,.22,-.18,.6,'corner');
    if(side<0)fiber(dimple,'DimpleR');
    link(dimple,corner,160);
    link(dimple,cheek,110);
  }

  function step(){
    for(const n of nodes){
      n.force.copy(n.u).multiplyScalar(-tether)
        .addScaledVector(n.v,-1.65*Math.sqrt(tether*n.mass));
    }
    for(const f of fibers){
      const tau=f.goal>f.activation ? .028 : .055;
      f.activation+=(f.goal-f.activation)*(1-Math.exp(-h/tau));
      direction.copy(f.anchor).sub(f.n.u);
      const length=direction.length();
      if(length>f.slack)
        f.n.force.addScaledVector(direction,tether*f.activation*(length-f.slack)/length);
    }
    // Equal and opposite tissue forces from shear and axial strain.
    for(const {a,b,k,rest} of links){
      force.copy(b.u).sub(a.u);
      direction.copy(rest).add(force);
      const length=direction.length();
      force.multiplyScalar(.45*k);
      if(length>0)force.addScaledVector(direction,.55*k*(length-rest.length())/length);
      a.force.add(force);
      b.force.sub(force);
    }
    for(const n of nodes){
      if(n.locked)continue;
      n.v.addScaledVector(n.force,h/n.mass);
      n.u.addScaledVector(n.v,h);
    }
  }

  // Nonnegative projection of the simulated displacement onto the local
  // skin modes. Nearly opposing cheek actions share a single signed axis.
  function project(n){
    if(!n.fibers.length)return;
    const [a,b]=n.fibers;
    const aa=a.stroke.lengthSq(),au=a.stroke.dot(n.u);
    a.value=clamp(au/aa);
    if(!b)return;
    const bb=b.stroke.lengthSq(),bu=b.stroke.dot(n.u),ab=a.stroke.dot(b.stroke);
    const det=aa*bb-ab*ab;
    const x=(bb*au-ab*bu)/det,y=(aa*bu-ab*au)/det;
    if(det>.2*aa*bb && x>0 && y>0){
      a.value=clamp(x);
      b.value=clamp(y);
    }else if(au/Math.sqrt(aa)>=bu/Math.sqrt(bb)){
      b.value=0;
    }else{
      a.value=0;
      b.value=clamp(bu/bb);
    }
  }
  function update(preset,strength,dt,speech){
    const cornerLimit=speech ? .42*(1-Math.max(clamp(speech.seal),clamp(speech.pucker),clamp(speech.lowerLipRoll))):1;
    for(const n of nodes){
      n.locked=!!speech && (n.contact==='lip'||(n.contact==='corner' && !cornerLimit));
      if(n.locked){
        n.u.setScalar(0);
        n.v.setScalar(0);
      }
    }
    for(const f of fibers){
      f.goal=clamp(preset[f.key]*strength);
      if(f.n.locked)f.activation=0;
    }
    // Bound catch-up after a suspended tab, retain fractional steps.
    remainder+=clamp(dt);
    const count=Math.floor(remainder/h+1e-9);
    remainder-=count*h;
    for(let i=0;i<count;i++)step();
    for(const n of nodes)project(n);
    for(const key in strokes)state[key]=0;
    for(const key of bilateral)difference[key]=0;
    for(const f of fibers){
      const value=speech && f.n.contact==='corner'?Math.min(f.value,cornerLimit*f.goal):f.value;
      if(bilateral.includes(f.key)){
        state[f.key]+=.5*value;
        difference[f.key]+=.5*value*f.side;
      }else state[f.key]+=f.key==='LipPress'?value*.25:value;
    }
    return state;
  }
  function reset(){
    remainder=0;
    for(const n of nodes){
      n.u.setScalar(0);
      n.v.setScalar(0);
    }
    for(const f of fibers)f.activation=0;
    update({},0,0);
  }
  reset();
  return {nodes,state,difference,update,reset};
}
