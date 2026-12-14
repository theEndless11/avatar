import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createFemalePerformance } from './female-performance.js';
import {speakingFrame} from './speech-motion.js';
import { connectVoiceInput, decodeVoice } from './voice-input.js';
import { createSecondaryMotion } from './secondary-motion.js';
import {createConversationBody} from './conversation-body.js';
import {createSocialGaze} from './social-gaze.js';
import { createVoiceGestures } from './voice-gestures.js';
import {gestures as library,gestureAt,sampleGesture} from './gesture-library.js';
import { createPonytailMotion } from './ponytail-motion.js';
import { createHairPresets } from './hair-presets.js';
import { localRig } from './rig-profile.js';
import { createFacialProfile } from './facial-profile.js';
import { createOutfitPresets } from './outfit-presets.js';
import { createLegwear } from './legwear.js';
import { expressions, speakingStyle, actions, actionPose, createActingMotion, addExpressionTargets, applyExpression, clearExpression } from './acting-library.js';
import { verifySpeechAudio } from './speech-asset.js';
import { createFemalePlayback } from './female-playback.js';
import { createFemaleStage } from './female-stage.js';
import { createFemaleGrounding } from './female-grounding.js';
import { createFemaleSupport } from './female-support.js';
import { samplePerformanceTrack } from './character-performance-track.js';
import { createConversationalPerformanceTrack } from './conversational-performance.js';
import { createCharacterPerformanceLayer } from './character-performance-layer.js';
import { createSkinLighting } from './skin-lighting.js';
import { furnishRoom, shapePortrait } from './home-portrait.js';
import { styleFace } from './portrait-face.js';
import {bindOralDepth} from './oral-depth.js';
import { styleHair } from './hair.js';
import { enhanceSkin } from './skin-detail.js';
import { enhanceHair } from './hair-detail.js';
import { withReplyMotion } from './reply-motion.js';

const studio = new URLSearchParams(location.search).has('studio');
const apartment = new URLSearchParams(location.search).has('world');
const chat = apartment || new URLSearchParams(location.search).has('chat');
let world,roomTalking=false;
const fit = new URLSearchParams(location.search).get('fit');
const variant = fit === null && new URLSearchParams(location.search).get('identity') === 'variant';

const element = id => document.getElementById(id);
const stage = element('stage');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#151e28');
const camera = new THREE.PerspectiveCamera(35, 1, .01, 100);
const renderer = new THREE.WebGLRenderer({ antialias: studio || new URLSearchParams(location.search).has('smooth'), powerPreference: 'high-performance' });
renderer.setPixelRatio(studio ? Math.min(devicePixelRatio, 2) : 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = studio||(apartment&&new URLSearchParams(location.search).has('smooth'));
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * .49;
controls.minDistance = .35;
controls.maxDistance = 6;
let cameraMove = null;
function view(preset, immediate = false) {
  if (preset === 'reference') {
    cameraMove = null;
    camera.fov = 15;
    camera.position.set(.155, 1.54, 1.35);
    controls.target.set(.008, 1.478, .104);
    camera.updateProjectionMatrix();
    controls.update();
    return;
  }
  camera.fov = 35;
  camera.updateProjectionMatrix();
  const positions = { body: [.45, 1.12, 3.25], portrait: [.08, 1.48, 1.45], face: studio ? [.12, 1.57, .65] : [.025, 1.55, .68], mouth: [.03, 1.51, .36] };
  positions.gesture=[.035,1.42,Math.max(1.98, .48+1.5/Math.max(.5,camera.aspect))];
  const heights = { body: .85, portrait: 1.3, gesture:1.29, face: 1.53, mouth: 1.495 };
  const position = new THREE.Vector3(...positions[preset]);
  const target = new THREE.Vector3(0, heights[preset], 0);
  if (variant && preset !== 'body') {
    position.y += .045;
    target.y += .045;
  }
  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    camera.position.copy(position);
    controls.target.copy(target);
    cameraMove = null;
    controls.update();
  } else cameraMove = { from: camera.position.clone(), targetFrom: controls.target.clone(), position, target, time: 0 };
}
view(chat ? 'portrait' : studio ? 'body' : 'face', true);
controls.addEventListener('start', () => { cameraMove = null; });
element('body-view').onclick = () => view('body');
element('face-view').onclick = () => view('face');
element('mouth-view').onclick = () => view('mouth');
element('portrait-view').onclick = () => view('portrait');
element('reference-view').onclick = () => view('reference');
const room = createFemaleStage(scene);
let fitRoom;
const furnishing = studio || apartment ? null : furnishRoom(scene, room, camera).then(fit => {
  fitRoom = fit;
  fit();
}).catch(error => console.error('Home background failed to load', error));
element('grid').onchange = event => { room.grid.visible = event.target.checked; };
element('presentation').onclick = () => {
  const enabled = document.body.classList.toggle('presentation');
  element('presentation').textContent = enabled ? 'Show controls' : 'Hide controls';
  element('presentation').setAttribute('aria-pressed', String(enabled));
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('presentation')) element('presentation').click();
});
let scale = 1;
function resize() {
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
  fitRoom?.();
  const limit = Math.sqrt(600000 / Math.max(1, stage.clientWidth * stage.clientHeight));
  renderer.setPixelRatio(element('adaptive').checked ? Math.min(1, limit) * scale : Math.min(devicePixelRatio, 2));
  renderer.setSize(stage.clientWidth, stage.clientHeight);
}
element('adaptive').checked = !studio&&!new URLSearchParams(location.search).has('smooth');
element('adaptive').onchange = () => { scale = 1; resize(); };
new ResizeObserver(resize).observe(stage);
const clock = new THREE.Clock();
let mixer, playback, performance, analyser, audioContext, samples, grounding, support, performanceLayer, performanceTrack;
let elapsed = 0;
let voice, secondary, gestures, ponytail, listening=false;
let demoGesture=null;
const gestureStatus=element('gesture-status');
let acting, facialProfile, held=null, action=null;
let bodyDrive,socialGaze,lipSupport;
const mood=element('mood');
const strength=element('expression-strength');
const speech = element('speech');
const pace = element('pace');
if (studio) pace.value = '1';
pace.onchange = () => { speech.defaultPlaybackRate = speech.playbackRate = Number(pace.value); };
pace.onchange();
const reply = element('speak-now');
reply.onclick = async () => {
  if (!speech.paused) return speech.pause();
  try { await speech.play(); }
  catch (error) { element('speech-status').textContent = error.message; }
};
let frames = 0, seconds = 0;
document.addEventListener('visibilitychange', () => { clock.getDelta(); });
renderer.setAnimationLoop(() => {
  const wallDelta = clock.getDelta();
  const delta = Math.min(wallDelta, .5);
  if (performance && wallDelta < 2 && !document.hidden) {
    frames++;
    seconds += wallDelta;
    if (seconds >= 1.2) {
      const fps = frames / seconds;
      element('rate').textContent = `${Math.round(fps)} fps · ${renderer.domElement.width} × ${renderer.domElement.height}`;
      const next = fps < 29 ? Math.max(.6, scale - .2) : fps > 52 ? Math.min(1, scale + .1) : scale;
      if (element('adaptive').checked && next !== scale) { scale = next; resize(); }
      frames = seconds = 0;
    }
  }
  elapsed += delta;
  socialGaze?.beforeFrame();
  secondary?.beforeFrame();
  world?.beforeFrame();
  bodyDrive?.beforeFrame();
  acting?.beforeFrame();
  gestures?.beforeFrame();
  performanceLayer?.beforeFrame();
  if (playback) {
    playback.update(delta * (playback.state.capture ? Number(pace.value) : 1));
    element('time').value = playback.state.time;
    element('play').textContent = playback.state.playing ? 'Pause' : playback.state.finished ? 'Replay' : 'Play';
  }
  if (performance) {
    const time = speech.currentTime;
    const line=world?.speaking;
    const frame = line || (voice && !speech.paused && !speech.ended ? speakingFrame(voice,time) : null);
    if(roomTalking&&!frame)performance.setSpeechPose(null);
    roomTalking=!!line;
    if(frame&&!line)Object.assign(frame,gestureAt(voice.gestures,time));
    if(demoGesture&&elapsed-demoGesture.start>=demoGesture.clip.duration)demoGesture=null;
    const preview=demoGesture?sampleGesture(demoGesture.clip.id,elapsed-demoGesture.start):null;
    const layered = !line && frame && performanceTrack && element('full-performance').checked;
    const performanceSample = layered ? samplePerformanceTrack(performanceTrack, time) : null;
    if (performanceSample) performanceLayer.setFace(performanceSample);
    else if (performanceLayer.active) clearPerformance();
    const activeFace=held && (!frame || layered || line);
    const amount=Number(strength.value);
    if (activeFace) applyExpression(performance,held,line?{expression:{},blink:0}:performanceSample,amount);
    const progress=action ? Math.min(element('hold-action').checked ? action.peak : 1,(elapsed-action.start)/action.duration) : 0;
    if (action && progress===action.peak) action.start=elapsed-action.duration*progress;
    const pose=actionPose(action?.name,progress);
    const freeBody=!playback.state.clip || !playback.state.capture;
    const playingId=freeBody&&!action?(preview?.id||(layered?frame.id:null)):null;
    const label=playingId?'Playing '+playingId.replaceAll('-',' '):'At rest';
    if(gestureStatus.textContent!==label)gestureStatus.textContent=label;
    const arms=(left,right)=>({left:Math.max(left,pose.left),right:Math.max(right,pose.right),spread:pose.spread,wave:pose.wave,time:elapsed});
    if (frame) {
      performance.setSpeechPose(frame.pose);
    } else if (analyser && !speech.paused && !speech.ended) {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      performance.setSpeech(Math.min(1, Math.max(0, (rms - .008) * 7)));
    }
    performance.update(delta, elapsed);
    if(lipSupport&&performance.state.enabled)lipSupport(performance.state.jaw);
    facialProfile.update(activeFace ? held : null,amount,delta,frame?.pose,element('skin-drive').valueAsNumber);
    if (performanceSample) {
      const ease = Math.min(1,time/.22,Math.max(0,voice.duration-time)/.32);
      const head = [...performanceSample.head];
      head[0] += .026*frame.accent*ease;
      head[2] += .017*(frame.right-frame.left);
      performanceLayer.setBones({...performanceSample,head}, time);
      if (freeBody) gestures.apply(action?arms(0,0):preview||frame,listening || action ? 1 : ease*ease*(3-2*ease));
    } else {
      if ((listening || action) && !playback.state.clip) {
        gestures.apply(preview||(!action&&line)||arms(0,0),1);
      }
    }
    acting.update(activeFace ? held : null,amount,pose,progress,freeBody,delta);
    const conversational=!playback.state.clip && (line || layered || (!frame && listening));
    if(conversational && !(action && element('hold-action').checked)){
      bodyDrive.update(delta,preview||frame,{action:!!action,gain:Number(element('body-drive').value)});
    }
    world?.update(wallDelta,!action&&!preview&&!playingId&&!line,{
      ...(preview||frame),...(action?{left:pose.left,right:pose.right,wave:pose.wave,paths:[[0,pose.spread],[0,pose.spread]]}:{})
    });
    if (element('follow').checked && (layered || listening || action)) {
      secondary.update(delta,{...frame,speaking:!!layered});
      ponytail?.update(delta);
    } else {secondary.reset();ponytail?.reset();}
    if(conversational && !action && element('eye-contact').checked) socialGaze.update(delta,camera,frame);
    if (progress===1) {action.button?.setAttribute('aria-pressed','false');action=null;}
  }
  if (support && element('support').checked) {
    const wholeCapture = playback?.state.capture && playback.state.clip?.tracks.some(track => /^foot\.?[LR]\.quaternion$/.test(track.name));
    if (wholeCapture) {
      if (playback.state.playing) support.update(delta);
      const state = support.state;
      element('support-status').textContent = `Estimated supports: ${state.contacts}; horizontal correction: ${(Math.hypot(state.x, state.z) * 1000).toFixed(1)} mm${state.limited ? ' (limit reached)' : ''}. Heuristic, not leg IK.`;
    } else {
      support.reset();
      element('support-status').textContent = 'Select a whole-body capture to try support stabilization.';
    }
  }
  if (grounding) {
    if (element('grounding').checked) {
      const clearance = grounding.update(wallDelta);
      element('grounding-status').textContent = `Foot clearance: ${(clearance.clearance * 1000).toFixed(1)} mm; vertical correction: ${(clearance.lift * 1000).toFixed(1)} mm. No planted-foot locking.`;
    } else grounding.reset();
  }
  if (cameraMove) {
    cameraMove.time = Math.min(1, cameraMove.time + wallDelta / .24);
    const progress = cameraMove.time ** 2 * (3 - 2 * cameraMove.time);
    camera.position.lerpVectors(cameraMove.from, cameraMove.position, progress);
    controls.target.lerpVectors(cameraMove.targetFrom, cameraMove.target, progress);
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
    if (cameraMove.time === 1) cameraMove = null;
  } else controls.update();
  renderer.render(scene, camera);
});

try {
  const identity = variant ? 'identity-variant' : 'female-lab';
  element('identity').value = identity === 'identity-variant' ? 'variant' : 'default';
  element('identity').onchange = event => {
    const params = new URLSearchParams(location.search);
    params.set('identity', event.target.value);
    params.delete('fit');
    location.search = params.toString();
  };
  const loader = new GLTFLoader();
  const local=await localRig('female');
  if(local)element('identity').disabled=true;
  const asset = `../output/${identity}/female-lab.glb`;
  let gltf;
  const transfer = fit !== null && !studio && !new URLSearchParams(location.search).has('geometry');
  if(local) gltf=await loader.parseAsync(local,'');
  else if (fit !== null) {
    const { fitGLB, referenceProfile } = await import('./face-fit.js');
    const profile = fit === 'reference' ? referenceProfile : JSON.parse(sessionStorage.getItem('portraitFit'));
    if (!profile) throw new Error('Open the portrait fitter to select a photo first');
    const { buffer } = fitGLB(await (await fetch(asset)).arrayBuffer(), profile);
    if (transfer) {
      const { textureFit } = await import('./portrait-atlas.js');
      const image = new Image();
      image.src = fit === 'reference' ? './fit-reference.png' : sessionStorage.getItem('portraitPhoto');
      await image.decode();
      const textured = await textureFit(buffer, profile, image);
      if (new URLSearchParams(location.search).has('inspectExport')) window.exportedPortrait = textured;
      gltf = await loader.parseAsync(textured, '../output/female-lab/');
    } else gltf = await loader.parseAsync(buffer, '../output/female-lab/');
  } else gltf = await loader.loadAsync(asset);
  const model = gltf.scene;
  const skinLighting = createSkinLighting(model);
  element('skin-diffuse').onchange = event => skinLighting.setStrength(event.target.checked ? .55 : 0);
  const carrier = new THREE.Group();
  carrier.add(model);
  scene.add(carrier);
  grounding = createFemaleGrounding(model, carrier);
  support = createFemaleSupport(model, carrier);
  element('support').onchange = () => {
    support.reset();
    if (!element('support').checked) element('support-status').textContent = 'Support stabilization disabled; original horizontal placement.';
  };
  element('grounding').onchange = () => {
    grounding.reset();
    if (!element('grounding').checked) element('grounding-status').textContent = 'Clearance correction disabled; original retargeted height.';
  };
  const bones = [];
  model.traverse(object => {
    if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
    if (object.isBone) { object.quaternion.normalize(); bones.push(object); }
  });
  bones.sort((left, right) => left.name.localeCompare(right.name));
  const rest = new Map(bones.map(bone => [bone, bone.quaternion.clone()]));
  const enriched=addExpressionTargets(model);
  facialProfile=createFacialProfile(model);
  performance = createFemalePerformance(model);
  acting=createActingMotion(model);
  secondary = createSecondaryMotion(model);
  bodyDrive=createConversationBody(model);
  socialGaze=createSocialGaze(model);
  gestures = createVoiceGestures(model);
  function releaseMotion() {
    demoGesture=null;
    socialGaze.beforeFrame();
    ponytail?.reset();
    secondary.reset();
    world?.beforeFrame();
    bodyDrive.reset();
    acting.reset();
    gestures.beforeFrame();
    performanceLayer.beforeFrame();
  }
  speech.addEventListener('seeking', releaseMotion);
  if (transfer) {
    const faceMeshes = [];
    model.traverse(mesh => {
      if (mesh.morphTargetDictionary?.UpperLipRaise !== undefined) faceMeshes.push(mesh);
      if (mesh.material?.name === 'Tongue texture') mesh.material.color.multiplyScalar(.35);
      if (mesh.material?.name === 'Female enamel') {
        mesh.material.onBeforeCompile = shader => {
          shader.vertexShader = 'varying float toothLight;\n' + shader.vertexShader.replace(
            '#include <begin_vertex>', `#include <begin_vertex>
            toothLight = mix(.14,1.0,smoothstep(.11,.135,position.z)) *
              (1.0-.65*smoothstep(.009,.022,abs(position.x)));`);
          shader.fragmentShader = 'varying float toothLight;\n' + shader.fragmentShader.replace(
            '#include <opaque_fragment>', 'outgoingLight *= toothLight;\n#include <opaque_fragment>');
        };
      }
    });
    const update = performance.update;
    performance.update = (delta, time) => {
      update(delta, time);
      const { shapes } = performance.state;
      for (const mesh of faceMeshes) {
        const weights = mesh.morphTargetInfluences;
        const index = mesh.morphTargetDictionary;
        for (const name of ['BlinkL','BlinkR']) {
          const original = shapes[name] ?? 0;
          weights[index[name]] = original + .125 * (1 - original);
        }
        const lift = weights[index.Smile] * (1 - weights[index.LipSeal]) * (1 - weights[index.LipPucker]);
        weights[index.UpperInnerLip] = Math.min(1, (shapes.UpperInnerLip ?? 0) + lift * .85);
        weights[index.UpperLipRaise] = Math.min(1, (shapes.UpperLipRaise ?? 0) + lift * .42);
      }
    };
  }
  performanceLayer = createCharacterPerformanceLayer(model, performance);
  model.traverse(object => {
    if (object.isMesh && /Female_(Hair|Brows)/.test(object.name)) {
      object.material.alphaTest = .35;
      object.material.transparent = false;
      object.material.depthWrite = true;
      object.material.needsUpdate = true;
    }
  });
  if (!studio) {
    performanceLayer = withReplyMotion(performanceLayer, model);
    model.updateMatrixWorld(true);
    styleHair(model, fit !== null);
    enhanceHair(model);
    ponytail = createPonytailMotion(model);
    if (transfer) model.getObjectByName('Female_Brows').visible = false;
    if (fit === null) styleFace(model);
    facialProfile.bindSkin();
    if(!transfer)lipSupport=bindOralDepth(model);
    shapePortrait(model, fit !== null);
    await furnishing;
    if (transfer) {
      room.group.getObjectByName('studio-key').position.set(3, 3.1, 4);
      room.group.getObjectByName('studio-key').intensity = 2.8;
    }
    model.traverse(mesh => {
      if (mesh.material?.name !== 'Eye texture') return;
      mesh.material.roughness = .24;
      mesh.material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          float amber = max(0.0, diffuseColor.r - diffuseColor.g);
          diffuseColor.rgb += amber * ${transfer?'vec3(-.38, 1.05, 2.15)':'vec3(-.26, .85, 1.48)'};
          ${transfer ? 'diffuseColor.rgb *= mix(.5, 1.0, smoothstep(-.16,.36,-vNormal.y));' : ''}
        `).replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          float glint = distance(normal.xy, vec2(-.145,.105));
          ${transfer ? `
            vec2 eyeUV = vMapUv.y < .5 ? vMapUv - vec2(.705,.295) : vec2(.296-vMapUv.x,vMapUv.y-.699);
            glint = 6.0 * length((eyeUV - vec2(.022,-.018))*vec2(.82,1.5));
            diffuseColor.rgb *= .69 + .31 * smoothstep(-.035,.075,eyeUV.y);
          ` : `
            diffuseColor.rgb *= .72 + .28 * smoothstep(-.36,.08,-normal.y);
          `}
          totalEmissiveRadiance += diffuseColor.rgb * ${transfer?'.25':'.12'} + vec3(1.4) * (1.0 - smoothstep(.045,.115,glint));
        `);
      };
    });
  }
  const offsets = new Map(bones.map(bone => [bone, [0, 0, 0]]));
  const skeleton = new THREE.SkeletonHelper(model);
  skeleton.material.depthTest = false;
  skeleton.material.transparent = true;
  skeleton.renderOrder = 10;
  skeleton.visible = false;
  scene.add(skeleton);
  element('skeleton').onchange = event => { skeleton.visible = event.target.checked; };
  playback = createFemalePlayback(model);
  const hairOptions=createHairPresets(model);
  if(!studio&&fit===null)enhanceSkin(model);
  const wardrobe=createOutfitPresets(model);
  const legwear=variant||fit!==null?{names:[]}:createLegwear(model);
  for (const [id,options] of [['hair-style',hairOptions],['outfit-style',wardrobe],['legwear-style',legwear]]) {
    const select=element(id);
    for (const name of options.names) select.add(new Option(name,name));
    select.disabled=options.names.length<2;
    if (!options.names.length) select.add(new Option('Unavailable on this rig'));
    select.onchange=()=>options.set(select.value);
  }
  element('fit-report').textContent=enriched && facialProfile.records.length ? 'Fitted brow, cheek, nose, lip and chin controls.' : 'Standard facial controls only.';
  if (facialProfile.records.some(r=>r.sealRepaired)) element('fit-report').textContent+=' Excessive lip movement corrected for preview.';
  for(const name of Object.keys(expressions)) mood.add(new Option(name,name));
  mood.disabled=false;
  function stopActing() {
    facialProfile.reset();
    if (held) clearExpression(performance);
    held=null;
    mood.value='Neutral';
    action?.button?.setAttribute('aria-pressed','false');
    action=null;
    acting.reset();
  }
  function performAction(name) {
    if (!actions.includes(name)) throw new RangeError('Unknown gesture');
    if (!world && ['Wave','Welcome','Present','Shrug','Bow'].includes(name) && camera.position.distanceTo(controls.target)<1.9) view('gesture');
    releaseMotion();
    captureRequest++;
    element('capture').disabled=false;
    if (playback.state.clip) playback.stop();
    listening=true;
    action?.button?.setAttribute('aria-pressed','false');
    const button=element('action-buttons').children[actions.indexOf(name)];
    const peak=['Nod','Shake head'].includes(name) ? .625 : .5;
    action={name,start:elapsed,duration:name==='Wave'?2.25:1.65,button,peak};
    button.setAttribute('aria-pressed','true');
  }
  for(const name of actions) {
    const button=document.createElement('button');
    button.textContent=name;
    button.onclick=()=>performAction(name);
    element('action-buttons').append(button);
  }
  mixer = playback.mixer;
  let captureRequest = 0;
  function pause() { playback.pause(); element('play').textContent = 'Play'; }
  function sliders() {
    const values = offsets.get(bones[Number(element('bone').value)]);
    ['x', 'y', 'z'].forEach((axis, index) => {
      element(axis).value = values[index];
      element(`${axis}-value`).textContent = `${values[index]}°`;
    });
  }
  let matching = false;
  function reset() {
    stopActing();
    listening=false;
    releaseMotion();
    matching = false;
    performanceLayer.clear();
    support.reset();
    grounding.reset();
    captureRequest++;
    element('capture').disabled = false;
    pause();
    speech.pause();
    performance.reset();
    element('mouth-check').value = 'rest';
    element('expression').value = 'Neutral';
    element('expression-strength').value = 1;
    element('auto-blink').checked = false;
    for (const name of ['jaw-open', 'pucker', 'blink']) element(name).value = 0;
    playback.stop();
    for (const bone of bones) {
      bone.quaternion.copy(rest.get(bone));
      offsets.set(bone, [0, 0, 0]);
    }
    element('time').value = 0;
    sliders();
  }
  bones.forEach((bone, index) => element('bone').add(new Option(bone.name, index)));
  gltf.animations.forEach((clip, index) => element('clip').add(new Option(clip.name, index)));
  function selectClip({ autoplay = false, transitionSeconds = 0, captureGeneration = null } = {}) {
    stopActing();
    listening=false;
    releaseMotion();
    if (captureGeneration === null) captureRequest++;
    element('capture').disabled = false;
    const clip = gltf.animations[Number(element('clip').value)];
    const captured = captureSet.has(clip);
    support.reset({ preserveOffset: captured });
    if (!captured) {
      speech.pause();
      performance.reset();
      element('expression').value = 'Neutral';
      element('expression-strength').value = 1;
      element('auto-blink').checked = false;
      for (const name of ['jaw-open', 'pucker', 'blink']) element(name).value = 0;
    }
    for (const bone of bones) offsets.set(bone, [0, 0, 0]);
    sliders();
    playback.play(clip, { capture: captured, transitionSeconds });
    if (!autoplay) { playback.pause(); playback.seek(0); }
    element('time').max = clip.duration;
  }
  element('clip').onchange = selectClip;
  const capturedClips = new Map();
  const captureSet = new Set();
  const captureLoader = async url => new GLTFLoader().loadAsync(url);
  function changeCaptureSelection() {
    if (variant) return;
    captureRequest++;
    element('capture').disabled = false;
    element('capture-status').textContent = 'Selection ready; current pose/playback is unchanged. Press Play captured body motion to blend to it. Whole-body mode has no foot locking or root travel.';
  }
  element('capture-source').onchange = element('capture-mode').onchange = changeCaptureSelection;
  element('capture').onclick = async () => {
    if (variant) {
      element('capture-status').textContent = 'Variant captures need identity-specific retargeting; use facial speech comparison here.';
      return;
    }
    const request = ++captureRequest;
    const source = element('capture-source').value;
    const whole = element('capture-mode').value === 'whole';
    const key = `${source}${whole ? '-whole' : ''}`;
    element('capture').disabled = true;
    try {
      let capturedClip = capturedClips.get(key);
      if (!capturedClip) {
        const capture = await captureLoader(`../output/female-lab/captured-${key}.glb`);
        if (request !== captureRequest) return;
        capturedClip = capture.animations[0];
        if (!capturedClip || capturedClip.tracks.length !== (whole ? 27 : 16)) throw new Error('Invalid capture tracks');
        capturedClips.set(key, capturedClip);
        captureSet.add(capturedClip);
        gltf.animations.push(capturedClip);
        element('clip').add(new Option(capturedClip.name, gltf.animations.length - 1));
      }
      if (request !== captureRequest) return;
      element('clip').value = String(gltf.animations.indexOf(capturedClip));
      selectClip({ autoplay: true, transitionSeconds: .25, captureGeneration: request });
      element('play').textContent = 'Pause';
      element('capture-status').textContent = `Playing ${source}: ${whole ? 'whole-body rotations, no foot locking; feet may slide' : 'upper body; legs stay at rest'}. No root travel, finger reconstruction or speech synchronization.`;
    } catch (error) {
      if (request === captureRequest) element('capture-status').textContent = `Capture unavailable: ${error.message}`;
    } finally {
      if (request === captureRequest) element('capture').disabled = false;
    }
  };
  element('bone').onchange = sliders;
  element('reset').onclick = reset;
  element('play').onclick = () => {
    captureRequest++;
    element('capture').disabled = false;
    if (playback.state.playing) { pause(); return; }
    if (!playback.state.clip || playback.state.finished) selectClip({ autoplay: true, transitionSeconds: .25 });
    else playback.resume();
    element('play').textContent = 'Pause';
  };
  element('time').oninput = event => {
    releaseMotion();
    support.reset();
    captureRequest++;
    element('capture').disabled = false;
    const time = Number(event.target.value);
    pause();
    if (!playback.state.clip) selectClip();
    playback.seek(time);
    element('time').value = time;
  };
  function faceMode() {
    captureRequest++;
    element('capture').disabled = false;
    if (playback.state.clip && playback.state.capture) return;
    pause();
    playback.stop();
  }
  element('expression').onchange = event => { stopActing();faceMode(); performance.setExpression(event.target.value); };
  element('expression-strength').disabled = false;
  element('expression-strength').oninput = event => { faceMode(); performance.setExpressionIntensity(Number(event.target.value)); };
  element('mouth-check').onchange = event => {
    stopActing();
    faceMode();
    speech.pause();
    performance.setSpeechPose(null);
    const poses = {
      rest: [0, 0, 0, 0, 0], closed: [0, 1, 0, 0, 0],
      open: [.8, 0, 0, .1, 0], round: [.35, 0, .85, 0, 0],
      wide: [.3, 0, 0, .7, 0], tongue: [.6, 0, 0, 0, .85],
      labiodental: [.056, .3, 0, .15, 0],
    };
    const values = poses[event.target.value];
    ['JawOpen', 'LipSeal', 'LipPucker', 'LipStretch', 'TongueLift'].forEach((name, index) => performance.setShape(name, values[index]));
    performance.setShape('TongueRetract', 0);
    performance.setShape('LowerLipRoll', event.target.value === 'labiodental' ? .7 : 0);
    performance.setShape('UpperLipRaise', values[0] * (1 - values[1]) * (1 - .5 * values[2]));
    element('jaw-open').value = values[0];
    element('pucker').value = values[2];
  };
  element('auto-blink').onchange = event => { faceMode(); performance.setAutoBlink(event.target.checked); };
  for (const [id, shape] of [['jaw-open', 'JawOpen'], ['pucker', 'LipPucker']]) {
    element(id).oninput = event => { stopActing(); faceMode(); performance.setShape(shape, Number(event.target.value)); };
  }
  element('blink').oninput = event => {
    stopActing();
    faceMode();
    for (const name of ['BlinkL', 'BlinkR']) performance.setShape(name, Number(event.target.value));
  };
  element('match-smile').onclick = () => {
    reset();
    matching = true;
    performance.setShape('Smile', .85);
    performance.setShape('JawOpen', .145);
    performance.setShape('UpperLipRaise', .93);
    performance.setShape('LipStretch', .1);
    performance.setShape('BrowRaise', .12);
    element('jaw-open').value = .145;
  };
  speech.onplay = async () => {
    demoGesture=null;
    listening=chat;
    if (matching) {
      matching = false;
      performance.reset();
      element('jaw-open').value = 0;
    }
    reply.textContent = 'Pause reply';
    faceMode();
    if (voice && !audioContext) {
      element('speech-status').textContent = voice.timed ? 'Playing with timed mouth shapes.' : 'Playing with estimated mouth shapes.';
      return;
    }
    try {
      if (!audioContext) {
        audioContext = new AudioContext();
        const source = audioContext.createMediaElementSource(speech);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        samples = new Float32Array(analyser.fftSize);
        source.connect(analyser);
        analyser.connect(audioContext.destination);
      }
      await audioContext.resume();
      element('speech-status').textContent = voice ? 'Playing a prepared voice track.' : 'Playing with loudness-driven jaw.';
    } catch (error) {
      speech.pause();
      element('speech-status').textContent = `Audio driver unavailable: ${error.message}`;
    }
  };
  speech.onpause = speech.onended = () => {
    if (!speech.paused && !speech.ended) return;
    releaseMotion();
    reply.textContent = speech.ended ? 'Replay reply' : 'Play reply';
    clearPerformance();
    performance.setSpeechPose(null);
    performance.setSpeech(0);
    element('speech-status').textContent = 'Speech stopped; jaw returns to its manual setting.';
  };
  for (const axis of ['x', 'y', 'z']) element(axis).oninput = () => {
    performanceLayer.clear();
    captureRequest++;
    element('capture').disabled = false;
    pause();
    speech.pause();
    performance.reset();
    playback.stop();
    const bone = bones[Number(element('bone').value)];
    const values = ['x', 'y', 'z'].map(name => Number(element(name).value));
    offsets.set(bone, values);
    for (const joint of bones) joint.quaternion.copy(rest.get(joint)).multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(
        ...offsets.get(joint).map(THREE.MathUtils.degToRad), 'XYZ')));
    sliders();
  };
  for (const id of ['clip', 'bone', 'play', 'reset', 'time', 'x', 'y', 'z', 'expression', 'auto-blink', 'jaw-open', 'pucker', 'blink', 'capture', 'capture-source', 'capture-mode', 'mouth-check']) element(id).disabled = false;
  selectClip();
  if (chat) {
    playback.stop();
    listening=true;
    held=mood.value='Friendly';
    element('auto-blink').checked=true;
    performance.setAutoBlink(true);
  }
  if (transfer && fit === 'reference') {
    view('reference');
    element('match-smile').click();
  }
  reply.disabled = false;
  element('status').textContent = `${bones.length} joints · ${gltf.animations.length} diagnostic clips · ready`;
  window.femaleLab = { model, bones, mixer, playback, clips: gltf.animations, rest, reset, performance, performanceLayer, skinLighting, room, camera, controls, grounding, support, renderer, scene };
  function updateStyle() {
    if (!voice) return;
    const conversation = createConversationalPerformanceTrack({duration:voice.duration, cues:voice.cues, mood:speakingStyle(held || 'Friendly')});
    window.femaleLab.conversation = conversation;
    performanceTrack = window.femaleLab.performanceTrack = conversation.track;
  }
  mood.onchange = () => {
    faceMode();
    listening=true;
    held=mood.value;
    updateStyle();
  };
  window.femaleLab.performAction=performAction;
  if(apartment){
    const {enterWorld}=await import('./world-controls.js');
    world=window.femaleLab.world=enterWorld({scene,model,root:carrier,camera,orbit:controls,canvas:renderer.domElement,audio:speech,
      gesture:name=>{element('hold-action').checked=false;performAction(name);},
      acting:()=>!!action,cancelGesture:()=>{action?.button?.setAttribute('aria-pressed','false');action=demoGesture=null;}});
  }
  const selectGesture=element('reply-gesture');
  for(const clip of library)selectGesture.add(new Option(clip.id.replaceAll('-',' '),clip.id));
  selectGesture.onchange=()=>{
    const g=library[selectGesture.selectedIndex];
    element('gesture-description').textContent=[g.intent,g.hand,g.duration+' s','“'+g.example+'”'].join(' · ');
  };
  selectGesture.onchange();
  element('preview-gesture').disabled=false;
  element('preview-gesture').onclick=()=>{
    if(!world?.posture){
      speech.pause();
      releaseMotion();
    }
    captureRequest++;
    element('capture').disabled=false;
    if(playback.state.clip)playback.stop();
    action?.button?.setAttribute('aria-pressed','false');
    action=null;
    listening=true;
    if(!world)view('gesture');
    demoGesture={clip:library[selectGesture.selectedIndex],start:elapsed};
  };
  element('export-track').onclick=()=>{
    const data={version:1,duration_seconds:voice.duration,gestures:voice.gestures};
    if(voice.timed)data.cues=voice.cues;
    if(voice.audioHash)data.audio_sha256=voice.audioHash;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    link.download='reply-gestures.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  };
  window.femaleLab.facialProfile=facialProfile;
  window.femaleLab.bodyDrive=bodyDrive;
  window.femaleLab.actionProgress=()=>action ? Math.min(element('hold-action').checked ? action.peak : 1,(elapsed-action.start)/action.duration) : null;
  window.femaleLab.setExpression=name=>{
    if (!Object.hasOwn(expressions,name)) throw new RangeError('Unknown expression');
    mood.value=name;
    mood.onchange();
  };
  window.femaleLab.styles={hair:hairOptions,outfit:wardrobe,legwear};
  const params=new URLSearchParams(location.search);
  if (Object.hasOwn(expressions,params.get('expression'))) {
    window.femaleLab.setExpression(params.get('expression'));
    view('face',true);
  }
  if (params.has('look')) {
    for(const id of ['hair-style','outfit-style']) {
      const select=element(id);
      const index=Number(params.get('look'));
      if (select.options[index] && !select.disabled) {
        select.selectedIndex=index;
        select.onchange();
      }
    }
  }
  if(actions.includes(params.get('gesture'))) {
    element('hold-action').checked=true;
    performAction(params.get('gesture'));
  }
  const input = connectVoiceInput(speech, (track, verified) => {
    voice = window.femaleLab.voice = track;
    element('export-track').disabled=false;
    window.femaleLab.speechTimingVerified = verified;
    updateStyle();
    pace.onchange();
    element('speech-status').textContent = verified ? 'Verified sample ready. Microsoft David voice.' :
      track.timed ? 'Using supplied timing.' : 'Audio-based approximation ready.';
  });
  try {
    const response = await fetch('../output/speech-sample.json');
    if (!response.ok) throw new Error(`Speech timing unavailable: ${response.status}`);
    const sample = await response.json();
    await verifySpeechAudio(sample, speech.currentSrc || speech.src);
    input.ready(await decodeVoice(await (await fetch(speech.src)).blob(),sample));
  } catch (error) {
    input.ready(null);
    element('speech-status').textContent = `Timing unavailable (${error.message}); loudness-only fallback.`;
  }
  window.femaleLab.loadVoice = input.loadVoice;
} catch (error) {
  element('status').textContent = `Unable to load female rig: ${error.message}`;
  console.error(error);
}

function clearPerformance() {
  if (!performanceLayer.active) return;
  performanceLayer.clear();
  performance.setExpression(element('expression').value);
  performance.setAutoBlink(element('auto-blink').checked);
  for (const name of ['BlinkL', 'BlinkR']) performance.setShape(name, Number(element('blink').value));
}
