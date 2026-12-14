import * as T from 'three';
import {createWorldWalk} from './world-walk.js';
import {createWorldScene} from './world-scene.js';
import {locations,createLocation} from './locations.js';
import {seat,seatedPoses,createSeatState} from './seated-poses.js';

import {places,parseRequest,responseId,createRoomVoice} from './room-dialogue.js';
const directions={w:[0,-1],a:[-1,0],s:[0,1],d:[1,0]};
const clamp=T.MathUtils.clamp;

export function enterWorld({scene,model,root=model,camera,orbit,canvas,audio,male=false,gesture,acting,cancelGesture}){
  const actor=new T.Group();
  const params=new URLSearchParams(location.search);
  if(params.has('smooth'))model.traverse(o=>{if(o.isMesh)o.castShadow=true;});
  actor.add(root);
  scene.add(actor);
  const walk=createWorldWalk(model);
  for(const o of scene.children)if(o.isLight||o.name==='female-stage')o.visible=false;
  scene.background=new T.Color(0x52637a);
  const initial=new URLSearchParams(location.search).get('location');
  let locationId,room;
  const panel=document.createElement('section');
  panel.id='apartment';
  panel.innerHTML=`<h2>Explore</h2>
    <label>Location <select id="location"></select></label>
    <label><input type="checkbox" id="smooth-view"> Full resolution</label>
    <a href="${male?'female-lab.html?chat&world':'body-lab.html?combined=1&world'}">Switch to ${male?'female':'male'} character</a>
    <label>Light <select id="sky"><option value="day">Day</option><option value="sunset">Sunset</option><option value="night">Night</option></select></label>
    <label>View <select id="framing"><option value="follow">Follow</option><option value="room">Room</option><option value="talk">Conversation</option><option value="portrait">Portrait</option></select></label>
    <p>Click the floor, hold WASD, or choose a destination.</p>
    <div id="destinations"></div>
    <label>Seat <select id="posture"></select></label>
    <button id="sit">Sit</button><button id="stand">Stand</button><button id="chat-seat">Sit and talk</button>
    <form><input aria-label="Character command" style="width:65%;padding:7px" placeholder="Ask or give directions"><button>Go</button></form>
    <button id="greet">Say hello</button><button id="tour">Walk and explain</button>
    <button id="describe">Describe view</button><button id="detail">Tell me more</button>
    <p id="caption" aria-live="polite"></p>
    <small role="status">Try “wave”, “walk left”, “come closer” or “speak”. Speech plays the loaded recording.</small>`;
  document.querySelector('aside').prepend(panel);
  const status=panel.querySelector('small'),framing=panel.querySelector('#framing');
  const caption=panel.querySelector('#caption'),sky=panel.querySelector('#sky');
  const picker=panel.querySelector('#location'),switcher=panel.querySelector('a');
  const smooth=panel.querySelector('#smooth-view');
  smooth.checked=new URLSearchParams(location.search).has('smooth');
  smooth.onchange=()=>{
    const url=new URL(location.href);
    if(smooth.checked)url.searchParams.set('smooth','1');else url.searchParams.delete('smooth');
    location.assign(url);
  };
  for(const [id,name] of Object.entries(locations))picker.add(new Option(name,id));
  function travel(id){
    if(!Object.hasOwn(locations,id)||id===locationId)return;
    const next=id==='home'?createWorldScene(scene):createLocation(scene,id,smooth.checked);
    room?.dispose();room=next;locationId=id;picker.value=id;
    room.setTime(sky.value);
    const link=new URL(switcher.href);link.searchParams.set('location',id);
    if(smooth.checked)link.searchParams.set('smooth','1');
    switcher.href=link;
    const url=new URL(location.href);url.searchParams.set('location',id);history.replaceState(null,'',url);
    const home=id==='home';
    panel.querySelector('#detail').hidden=home;
    panel.querySelector('#tour').textContent=home?'Walk and explain':'Explore deck';
    for(const b of panel.querySelectorAll('#destinations button')){
      if(b.dataset.place==='window')b.textContent=home?'Window':'Lookout';
      if(b.dataset.place==='sofa')b.textContent=home?'Sofa':'Bench';
    }
    status.textContent=locations[id]+' · Walk, sit or ask for a gesture.';
  }
  const voice=createRoomVoice(male);
  let queue=[],waiting=null,pending=false,epoch=0;
  function clearPlan(){
    epoch++;queue=[];waiting=null;pending=false;
  }
  audio.addEventListener('play',()=>voice.cancel());
  status.textContent='Ask “where are you?” or try “walk to the sofa and wave”. Local scripted replies.';
  const keys=new Set(),goal=new T.Vector3(),p=actor.position;
  let moving=false,speed=0,settle=0,manual=false,swing=1;
  const seated=createSeatState(),posture=panel.querySelector('#posture');
  for(const name of Object.keys(seatedPoses))posture.add(new Option(name,name));
  let approach='',weight=0,exitGoal=null;
  function takeSeat(name){
    stop();exitGoal=null;
    if(name)posture.value=name;
    if(seated.active||p.distanceTo(new T.Vector3(seat.x,0,seat.front))<.02){
      approach='';seated.select(posture.value);
    }else{
      approach='aisle';goal.set(seat.x,0,-1.42);moving=true;
    }
    status.textContent='Taking a seat.';
  }
  if(new URLSearchParams(location.search).has('seated')){
    p.set(seat.x,0,seat.front);takeSeat('Listening');
  }
  posture.onchange=()=>command('sit '+posture.value);
  panel.querySelector('#sit').onclick=()=>command('sit');
  panel.querySelector('#stand').onclick=()=>command('stand');
  panel.querySelector('#chat-seat').onclick=()=>command('sit, hello, nod, lean back, '+(locationId==='home'?'describe the room':'how are you')+', cross right, what can you do, lean forward');
  function place(x,z){
    if(!Number.isFinite(x)||!Number.isFinite(z))return;
    approach='';seated.stand();exitGoal=null;
    const extent=locationId==='home'?2.65:6.9;
    goal.set(clamp(x,-extent,extent),0,clamp(z,-1.45,locationId==='home'?1.45:3.8));
    if(p.z< -1.46){exitGoal=goal.clone();goal.set(seat.x,0,-1.44);}
    moving=true;
    status.textContent='Walking to the selected spot.';
  }
  function stop(){
    moving=false;keys.clear();manual=false;speed=0;settle=.46;
    status.textContent='Stopped.';
  }
  function advance(){
    if(!queue.length||pending)return;
    const {type,value}=queue.shift(),token=epoch;
    waiting=type;
    if(type==='stop'){
      clearPlan();approach='';exitGoal=null;stop();voice.cancel();audio.pause();cancelGesture?.();caption.textContent='';return;
    }
    if(type==='sit'){takeSeat(value);return;}
    if(type==='stand'){approach='';exitGoal=null;stop();seated.stand();status.textContent='Standing up.';return;}
    if(type==='walk'){
      const deck={left:[-5.4,0],right:[5.4,0],closer:[0,3.1]};
      place(...(locationId!=='home'&&deck[value]||places[value]));return;
    }
    if(type==='face'){approach='';exitGoal=null;stop();settle=0;status.textContent='Turning to face you.';return;}
    if(type==='light'){sky.value=value;room.setTime(value);status.textContent='Lighting changed.';return;}
    if(type==='gesture'){gesture(value);status.textContent=value;return;}
    pending=true;
    if(type==='line')audio.pause();
    else {voice.cancel();caption.textContent='';}
    const started=type==='line'
      ?voice.say(responseId(value,p,sky.value,locationId,seated.down),text=>caption.textContent=text)
      :audio.play();
    started.catch(e=>{if(token===epoch){clearPlan();status.textContent=e.message;}})
      .finally(()=>{if(token===epoch)pending=false;});
  }
  function command(input){
    let plan;
    try{plan=parseRequest(input.replace(/\bbench\b/gi,'sofa').replace(/\blookout\b/gi,'window'));}catch(e){status.textContent=e.message;return;}
    clearPlan();queue=plan;advance();
  }
  panel.querySelector('#greet').onclick=()=>command('hello');
  panel.querySelector('#describe').onclick=()=>command('describe the view');
  panel.querySelector('#detail').onclick=()=>command('tell me more');
  panel.querySelector('#tour').onclick=()=>command(locationId==='home'?'walk to the window, face me, wave, then where are you?':'walk right, face me, describe the view, walk to the bench, sit, tell me more');
  for(const name of [...Object.keys(places),'stop','wave','speak']){
    const b=document.createElement('button');
    b.textContent=name[0].toUpperCase()+name.slice(1);
    b.dataset.place=name;
    b.onclick=()=>command(name);
    panel.querySelector('#destinations').append(b);
  }
  panel.querySelector('form').onsubmit=e=>{e.preventDefault();command(e.target.querySelector('input').value);};
  panel.querySelector('#sky').onchange=e=>room.setTime(e.target.value);
  const aim=new T.Vector3();
  function adjustSeatCamera(change){
    if(framing.value==='room')return;
    const close=['talk','portrait'].includes(framing.value);
    camera.position.x+=change*(close?0:.72);
    camera.position.y-=change*(close?walk.drop:.35);
    camera.position.z-=change*(framing.value==='portrait'?.34:close?.42:1.49);
    orbit.target.y-=change*(close?walk.drop:.22);
    orbit.target.z-=change*.37;
  }
  function frame(){
    const wide=framing.value==='room',close=framing.value==='talk';
    const x=wide?0:p.x,z=wide?0:p.z;
    if(framing.value==='portrait'){
      const eye=male?1.64:1.559;
      orbit.target.set(x,eye-.035,z+.115);
      camera.position.set(x,eye+.009,z+.798);
    }else{
      orbit.target.set(x,close?1.41:.95,z);
      camera.position.set(x,close?1.55:1.58,z+(wide?6.8:close?1.37:4.3));
    }
    adjustSeatCamera(weight);
    orbit.update();
  }
  orbit.maxDistance=8;orbit.enablePan=false;
  if(params.has('portrait'))framing.value='portrait';
  framing.onchange=frame;
  travel(Object.hasOwn(locations,initial)?initial:'home');
  picker.onchange=()=>{
    command('stop');travel(picker.value);
    if(locationId==='home'&&(Math.abs(p.x)>2.65||p.z>1.45)){p.set(0,0,0);frame();}
  };
  frame();
  let down;
  canvas.addEventListener('pointerdown',e=>{down=e.button===0?[e.clientX,e.clientY]:null;});
  canvas.addEventListener('pointerup',e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
    const r=canvas.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera);
    if(ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),aim)){clearPlan();place(aim.x,aim.z);}
  });
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input,select,textarea,[contenteditable]'))return;
    const k=e.key.toLowerCase();
    if(Object.hasOwn(directions,k)){clearPlan();keys.add(k);manual=true;moving=false;}
  });
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur',()=>{if(manual)stop();});
  // A soft contact shadow stays under the feet as the character crosses the room.
  const shadow=new T.Mesh(new T.PlaneGeometry(1.05,.75),new T.ShaderMaterial({
    transparent:true,depthWrite:false,vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 v; void main(){vec2 q=v-.5;gl_FragColor=vec4(.045,.025,.02,.42*exp(-16.*dot(q,q)));}'
  }));
  shadow.rotation.x=-Math.PI/2;shadow.position.y=.009;actor.add(shadow);
  function update(seconds,arms=true,motion={}){
    const dt=clamp(seconds,0,.12),x0=p.x,z0=p.z;
    room.update?.(dt,p);
    if(manual){
      let x=0,z=0;
      for(const k of keys){x+=directions[k][0];z+=directions[k][1];}
      if(x||z)place(p.x+x,p.z+z);
      else stop();
    }
    let d=goal.distanceTo(p);
    if(moving&&d<.015){
      if(approach==='aisle'){approach='cushion';goal.set(seat.x,0,seat.front);}
      else if(exitGoal){goal.copy(exitGoal);exitGoal=null;}
      else {stop();if(approach)approach='turn';status.textContent='Arrived.';}
      d=goal.distanceTo(p);
    }
    settle=Math.max(0,settle-dt);
    const target=seated.active||seated.down||approach==='turn'?0:moving?Math.atan2(goal.x-p.x,goal.z-p.z):settle?actor.rotation.y:Math.atan2(camera.position.x-p.x,camera.position.z-p.z);
    const diff=target-actor.rotation.y;
    const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
    actor.rotation.y+=clamp(turn,-dt*3.9,dt*3.9);
    if(approach==='turn'&&Math.abs(turn)<.04&&!settle){approach='';seated.select(posture.value);}
    const sample=seated.update(dt);
    adjustSeatCamera(sample.weight-weight);weight=sample.weight;
    if(moving&&!weight&&d>.001){
      const desired=Math.abs(turn)<.22?Math.min(1.12,Math.sqrt(3.6*d)):0;
      speed+=clamp(desired-speed,-dt*3.4,dt*2.6);
      if(Math.abs(turn)<.32)p.lerp(goal,Math.min(1,speed*dt/d));
    }
    const dx=p.x-x0,dz=p.z-z0;
    swing=T.MathUtils.damp(swing,arms?1:0,13,dt);
    if(weight)walk.sit(sample,motion);
    else walk.update(dt,dt?Math.hypot(dx,dz)/dt:0,swing);
    if(framing.value!=='room'){
      camera.position.x+=dx;camera.position.z+=dz;
      orbit.target.x+=dx;orbit.target.z+=dz;
    }
    // Start the next step only after consuming this frame's goal and heading.
    if(waiting&&!pending){
      const busy={walk:moving||settle>0||Math.abs(turn)>.06,face:Math.abs(turn)>.06,
        sit:!seated.settled,stand:seated.active,line:voice.busy,audio:!audio.paused,gesture:acting?.()};
      if(!busy[waiting]){
        waiting=null;
        if(queue.length)advance();
        else status.textContent='Ready.';
      }
    }
  }
  return {actor,get room(){return room;},place(x,z){clearPlan();place(x,z);},command,update,beforeFrame:walk.beforeFrame,
    get seated(){return seated.settled;},get posture(){return seated.down?posture.value:null;},
    get moving(){return moving;},get speaking(){return voice.frame;},get busy(){return !!waiting||moving||voice.busy;}};
}
