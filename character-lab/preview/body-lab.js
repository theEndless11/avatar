import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createBodyMotion, speechWindows } from './body-motion.js';
import { createBodyHands, handPoses } from './body-hands.js';
import { frameHand } from './hand-camera.js';
import { createConversationDirector } from './conversation-director.js';
import { createBodyActions } from './body-actions.js';
import { captureMotionRig, importMotionGLB, motionImportLimit } from './motion-import.js';
import { createBodyOutfit } from './body-outfit.js';
import { enhanceSkin, enhanceEyes } from './skin-detail.js';
import { enhanceHair } from './hair-detail.js';
import { createBodyFaceStudy } from './body-face-study.js';
import { createArticulationRig } from './articulation-rig.js';
import { createFaceTiming } from './face-timing.js';
import { verifySpeechAudio } from './speech-asset.js';
import { createFacePresence, expressionPresets, createExpressionTimeline } from './face-presence.js';
import { installCombinedStyles } from './combined-styles.js';
import { localRig } from './rig-profile.js';
let combinedStyles,world;

const element = id => document.getElementById(id);
const stage = element('stage');
const inApartment=new URLSearchParams(location.search).has('world');
const smooth=new URLSearchParams(location.search).has('smooth');
const renderer = new THREE.WebGLRenderer({ antialias: !inApartment||smooth, powerPreference:'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled=inApartment&&smooth;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
stage.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#202329');
scene.add(new THREE.HemisphereLight(0xffffff, 0x59616c, 2));
const key = new THREE.DirectionalLight(0xffffff, 2.5);
key.position.set(-2, 3, 4); scene.add(key);
const camera = new THREE.PerspectiveCamera(35, 1, .01, 50);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
let motion, handRig, helper, speechActive = false, windows = [], paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
const audio = element('speech');
let restoreMotion = () => {};
let faceStudy = null;
let facePromise = null;
let integratedFace = null;
let facePresence = null;
let conversation = null;
let bodyActions = null;
const actionMarkers = new Map();
let idleFaceTime = 0;
let expression = 'neutral';
const expressionTimeline = createExpressionTimeline();
const combined = new URLSearchParams(location.search).get('combined') === '1';
const sampleIntegratedFace = () => {
  if (!integratedFace) return;
  const time = speechActive ? audio.currentTime : idleFaceTime;
  const expressionPose = expressionTimeline.sample(time);
  integratedFace.sample(audio.currentTime, speechActive, expressionPose.smile);
  window.bodyLab.expressionPose = expressionPose;
  if (facePresence) window.bodyLab.presencePose = facePresence.sample(
    time, element('face-presence').checked, expressionPose);
};
const sampleSpeech = () => {
  if (motion && speechActive) motion.sampleSpeech(windows, audio.currentTime);
  if (faceStudy) faceStudy.sample(audio.currentTime, speechActive);
  sampleIntegratedFace();
};
const updatePauseLabel = () => {
  element('pause').textContent = (speechActive ? audio.paused : paused) ? 'Play' : 'Pause';
};
element('pause').textContent = paused ? 'Play' : 'Pause';
const clock = new THREE.Clock();
let renderScale=1,windowTime=0,windowFrames=0;
function adaptRoom(){
  if(smooth)return;
  const pixels=Math.max(1,stage.clientWidth*stage.clientHeight);
  renderer.setPixelRatio(Math.min(1,Math.sqrt(600000/pixels))*renderScale);
}
new ResizeObserver(() => {
  if(inApartment)adaptRoom();
  renderer.setSize(stage.clientWidth, stage.clientHeight);
  camera.aspect = stage.clientWidth / stage.clientHeight;
  camera.updateProjectionMatrix();
}).observe(stage);
try {
  const local=await localRig('combined');
  const asset = local ? await new GLTFLoader().parseAsync(local,'') : await new GLTFLoader().loadAsync(combined ? '../output/combined-lab/combined-lab.glb' : '../output/body-lab/body-lab.glb');
  if (combined) {
    document.querySelector('h1').textContent = 'Combined character lab';
    element('intro').textContent = 'Welded head and body on one skeleton, with speech-driven arm beats and nods. Experimental deformation; not production-approved.';
    element('speech-note').textContent = 'Microsoft David recording, not live Chatterbox. Mouth, alternating arm beats, presenting movements and phrase-ending nods share the audio clock. Timing-based gestures, not word meaning or measured emphasis.';
  }
  scene.add(asset.scene);
  if(combined){enhanceSkin(asset.scene);enhanceHair(asset.scene);enhanceEyes(asset.scene);}
  const outfit = createBodyOutfit(asset.scene);
  element('outfit').disabled = false;
  const garmentControls = [['outfit-top', 'TrainingTop'], ['outfit-shorts', 'TrainingShorts']];
  element('outfit').onchange = event => {
    outfit.setVisible(event.target.checked);
    for (const [id] of garmentControls) element(id).checked = event.target.checked;
    element('outfit').indeterminate = false;
  };
  for (const [id, name] of garmentControls) {
    element(id).disabled = false;
    element(id).onchange = event => {
      outfit.setPieceVisible(name, event.target.checked);
      const count = garmentControls.filter(([control]) => element(control).checked).length;
      element('outfit').checked = count === garmentControls.length;
      element('outfit').indeterminate = count > 0 && count < garmentControls.length;
    };
  }
  const bounds = new THREE.Box3().setFromObject(asset.scene);
  const height = bounds.max.y - bounds.min.y;
  const full = () => {
    orbit.target.set(0, height * .5, 0);
    camera.position.set(height * .65, height * .65, height * 2);
    orbit.update();
  };
  full();
  if(combined&&new URLSearchParams(location.search).has('world')){
    outfit.setStyle('Mayfair navy');
    for(const id of ['outfit','outfit-top','outfit-shorts'])element(id).checked=true;
    const {enterWorld}=await import('./world-controls.js');
    world=enterWorld({scene,model:asset.scene,camera,orbit,canvas:renderer.domElement,audio,male:true,
      acting:()=>combinedStyles?.active,cancelGesture:()=>combinedStyles?.cancel(),
      gesture:name=>Array.from(element('combined-actions').children).find(b=>b.textContent===name)?.click()});
  }
  element('face-close').onclick = () => {
    orbit.target.set(0, height * .92, .08);
    camera.position.set(.12, height * .94, .65);
    orbit.update();
  };
  element('full').onclick = full;
  element('hands').onclick = () => {
    orbit.target.set(0, height * .61, height * .12);
    camera.position.set(height * .65, height * .7, height * .85);
    orbit.update();
  };
  for (const [id, side] of [['left-close', 'l'], ['right-close', 'r']]) {
    element(id).onclick = () => {
      const frame = frameHand(asset.scene, side, camera);
      orbit.target.copy(frame.target);
      camera.position.copy(frame.position);
      orbit.update();
    };
  }
  helper = new THREE.SkeletonHelper(asset.scene);
  helper.visible = false; scene.add(helper);
  element('skeleton').onchange = event => { helper.visible = event.target.checked; };
  const importRig = captureMotionRig(asset.scene);
  handRig = createBodyHands(asset.scene);
  motion = createBodyMotion(asset.scene, asset.animations, () => { bodyActions?.restore(); handRig.restore(); });
  for (const [id, side] of [['left-hand', 'l'], ['right-hand', 'r']]) {
    const handSelect = element(id);
    for (const pose of Object.keys(handPoses)) handSelect.add(new Option(pose, pose));
    handSelect.disabled = false;
    handSelect.onchange = () => {
      handRig.set(side, handSelect.value);
      if (speechActive) sampleSpeech();
      else motion.update(0);
      handRig.update(0, speechActive ? audio.paused : paused);
    };
  }
  const select = element('motion');
  for (const clip of asset.animations) select.add(new Option(clip.name, clip.name));
  if (!asset.animations.length) throw new Error('No exported motion clips');
  select.value = asset.animations.find(clip => clip.name === 'Idle')?.name ?? asset.animations[0].name;
  motion.select(select.value, true);
  select.disabled = false;
  restoreMotion = () => {
    expressionTimeline.reset(expression);
    speechActive = false;
    audio.pause();
    updatePauseLabel();
    motion.select(select.value, paused);
    if (faceStudy) faceStudy.sample(0, false);
    if (integratedFace) integratedFace.sample(0, false);
    element('speech-status').textContent = 'Manual motion restored.';
  };
  select.onchange = () => { bodyActions?.interrupt(); conversation?.enable(false); restoreMotion(); motion.select(select.value, paused); };
  window.bodyLab = { model: asset.scene, camera, orbit, mixer: motion.mixer, motion, handRig, outfit, clips: asset.animations };
  if(world)window.bodyLab.world=world;
  let importCount = 0;
  const motionFile = element('motion-file');
  const conversationMotionButton = element('load-conversation-motion');
  const captureLibrary = element('capture-library');
  const playCapture = element('play-capture');
  const captureMode = element('capture-mode');
  const loadedCaptures = new Map();
  const captureNames = new Set(['motion', 'motion1', 'motion3', 'motion4', 'motion5', 'motion6', 'motion7']);
  let conversationMotionLoaded = false;
  let conversationMotionName = null;
  const capturedSpeechControl = element('speech-captured-motion');
  capturedSpeechControl.onchange = () => {
    motion.setSpeechClip(capturedSpeechControl.checked ? conversationMotionName : null);
    if (speechActive) sampleSpeech();
  };
  const setImportBusy = busy => {
    motionFile.disabled = busy;
    conversationMotionButton.disabled = busy || !combined || conversationMotionLoaded;
    captureLibrary.disabled = busy || !combined;
    playCapture.disabled = busy || !combined;
    captureMode.disabled = busy || !combined;
  };
  async function registerMotion(buffer, filename, source = 'User-supplied local file; rights unverified') {
    if (importCount >= 24) throw new Error('Reload the page before importing more files (24-file limit)');
    const clips = importMotionGLB(buffer, importRig, `Imported ${importCount + 1}`);
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    for (const clip of clips) {
      motion.addClip(clip);
      select.add(new Option(clip.name, clip.name));
    }
    importCount++;
    window.bodyLab.imports ??= [];
    window.bodyLab.imports.push({ filename, sha256, source, clips: clips.map(clip => clip.name) });
    element('motion-import-status').textContent = `${clips.length} clips imported from ${filename}. Select one under Motion; plays once and holds. No automatic retargeting or contact correction.`;
    return clips;
  }
  motionFile.disabled = false;
  playCapture.onclick = async () => {
    if (playCapture.disabled) return;
    const name = captureLibrary.value;
    const mode = captureMode.value;
    if (!captureNames.has(name) || !['baseline', 'calibrated', 'whole'].includes(mode)) return;
    const cacheKey = `${name}:${mode}`;
    setImportBusy(true);
    element('capture-status').textContent = `Loading ${name}...`;
    try {
      let clipName = loadedCaptures.get(cacheKey);
      if (!clipName) {
        const filename = `more-${name}${mode === 'baseline' ? '' : `-${mode}`}.glb`;
        const response = await fetch(`../output/motion/${filename}`);
        if (!response.ok) throw new Error(`Capture unavailable (${response.status})`);
        const clips = await registerMotion(await response.arrayBuffer(), filename,
          `User-provided GVHMR extraction; ${mode} transfer; no paired audio or contact correction`);
        clipName = clips[0].name;
        loadedCaptures.set(cacheKey, clipName);
      }
      select.value = clipName;
      paused = false;
      select.onchange();
      element('capture-status').textContent = `Playing ${name} on our avatar. ${mode === 'whole' ? 'Pelvis and legs included, in place; no root travel or foot locking.' : mode === 'calibrated' ? 'Corrected wrist alignment; upper-body only.' : 'Original upper-body baseline.'} Pause to inspect; Play selected capture replays from the start.`;
    } catch (error) {
      element('capture-status').textContent = `Capture rejected: ${error.message}`;
    } finally {
      setImportBusy(false);
    }
  };
  motionFile.onchange = async () => {
    const file = motionFile.files[0];
    if (!file) return;
    setImportBusy(true);
    try {
      if (file.size > motionImportLimit) throw new Error('Motion file exceeds 20 MiB');
      const buffer = await file.arrayBuffer();
      await registerMotion(buffer, file.name);
    } catch (error) {
      element('motion-import-status').textContent = `Import rejected: ${error.message}`;
    } finally {
      motionFile.value = '';
      setImportBusy(false);
    }
  };
  conversationMotionButton.onclick = async () => {
    if (conversationMotionButton.disabled) return;
    setImportBusy(true);
    try {
      const response = await fetch('../output/motion/conversation-calibrated.glb');
      if (!response.ok) throw new Error(`Conversation study unavailable (${response.status})`);
      const clips = await registerMotion(await response.arrayBuffer(), 'conversation-calibrated.glb', 'CMU 18_08 upper-body study; calibration frame excluded; no paired audio');
      conversationMotionName = clips[0].name;
      capturedSpeechControl.disabled = speechActive && !audio.paused;
      conversationMotionLoaded = true;
      conversationMotionButton.textContent = 'Conversation study loaded';
      element('motion-import-status').textContent += ' Experimental captured gestures; joint/contact realism still needs review.';
    } catch (error) {
      element('motion-import-status').textContent = `Import rejected: ${error.message}`;
    } finally {
      setImportBusy(false);
    }
  };
  setImportBusy(false);
  bodyActions = createBodyActions(asset.scene, state => {
    element('action-status').textContent = state.active
      ? `${state.active.type}: ${state.active.phase}; ${state.queued} queued.`
      : state.last ? `${state.last.type}: ${state.last.status}${state.last.reason ? ` (${state.last.reason})` : ''}.`
        : `${state.queued} actions queued.`;
  });
  window.bodyLab.actions = bodyActions;
  const actionTargets = {
    listener: [0, height * .9, 1],
    left: [.4, height * .65, .3],
    right: [-.4, height * .65, .3],
    custom: [0, height * .65, .4],
  };
  const targetMarkers = new THREE.Group();
  scene.add(targetMarkers);
  for (const [name, coordinates] of Object.entries(actionTargets)) {
    bodyActions.setTarget(name, coordinates);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(.025, 12, 8), new THREE.MeshBasicMaterial({ color: name === 'listener' ? 0x8ce0ff : 0xffc56c }));
    marker.position.set(...coordinates);
    targetMarkers.add(marker);
    actionMarkers.set(name, marker);
  }
  targetMarkers.visible = false;
  element('action-targets').onchange = event => { targetMarkers.visible = event.target.checked; };
  const targetInputs = ['target-x', 'target-y', 'target-z'].map(element);
  const showTarget = () => {
    const coordinates = bodyActions.getTarget(element('action-target').value);
    targetInputs.forEach((input, index) => { input.value = coordinates[index]; });
  };
  element('action-target').onchange = showTarget;
  showTarget();
  element('target-apply').disabled = false;
  element('target-reset').disabled = false;
  element('target-apply').onclick = () => {
    try {
      bodyActions.setTarget(element('action-target').value, targetInputs.map(input => input.valueAsNumber));
      element('target-status').textContent = 'Target updated. Active actions follow gradually when playback is running.';
    } catch (error) { element('target-status').textContent = error.message; }
  };
  element('target-reset').onclick = () => {
    bodyActions.setTarget(element('action-target').value, actionTargets[element('action-target').value]);
    showTarget();
    element('target-status').textContent = 'Target reset to its demonstration position.';
  };
  const launch = commands => {
    try {
      bodyActions.enqueue(commands);
      if (!speechActive) { paused = false; updatePauseLabel(); }
    } catch (error) { element('action-status').textContent = error.message; }
  };
  for (const id of ['action-look', 'action-reach', 'action-coordinated', 'action-sequence', 'action-stop']) element(id).disabled = false;
  element('action-look').onclick = () => launch([{ type: 'look_at', target: element('action-target').value }]);
  element('action-reach').onclick = () => launch([{ type: 'reach', target: element('action-target').value, side: element('action-side').value }]);
  element('action-coordinated').onclick = () => launch([{ type: 'look_reach', target: element('action-target').value, side: element('action-side').value }]);
  element('action-sequence').onclick = () => launch([
    { type: 'look_at', target: element('action-target').value, duration: 1 },
    { type: 'reach', target: element('action-target').value, side: element('action-side').value },
  ]);
  element('action-stop').onclick = () => bodyActions.interrupt();
  element('gesture-strength').onchange = event => {
    motion.setGestureStrength(Number(event.target.value));
    sampleSpeech();
  };
  element('reset').onclick = () => { bodyActions?.interrupt(); conversation?.enable(false); restoreMotion(); motion.restart(); };
  element('status').textContent = `${asset.animations.length} clips loaded. Experimental automatic skinning.`;
  try {
    const response = await fetch('../output/speech-sample.json');
    if (!response.ok) throw new Error(`Cue request failed: ${response.status}`);
    const data = JSON.parse((await response.text()).replace(/^\uFEFF/, ''));
    const audioHash = await verifySpeechAudio(data, audio.currentSrc || audio.src);
    windows = speechWindows(data.cues);
    window.bodyLab.gestureTiming = 'cue-intervals';
    try {
      const energyResponse = await fetch('../output/speech-energy.json');
      if (!energyResponse.ok) throw new Error('Energy report unavailable');
      const energy = await energyResponse.json();
      if (energy.audio !== 'speech-sample.wav' || energy.method !== '20ms-rms-local-peaks') throw new Error('Unrecognized energy report');
      if (audioHash !== energy.sha256) throw new Error('Energy report does not match audio');
      motion.setSpeechAccents(energy.peaks);
      window.bodyLab.gestureTiming = 'measured-loudness';
    } catch {
      motion.setSpeechAccents(null);
    }
    const measured = window.bodyLab.gestureTiming === 'measured-loudness';
    element('gesture-timing').textContent = measured
      ? 'Arm accents follow measured loudness peaks. This is not word meaning, pitch or emotion detection.'
      : 'Measured loudness unavailable; using speech-interval timing only.';
    if (combined) {
      element('speech-note').textContent = 'Microsoft David recording, not live Chatterbox. Mouth, arm accents and phrase-ending nods share the audio clock. See gesture timing below for the active source.';
      const faceRig = createArticulationRig(asset.scene, { deferSkinUpdate: true });
      faceRig.set({ seal: 1 });
      integratedFace = createFaceTiming(faceRig, data.cues);
      window.bodyLab.faceRig = faceRig;
      facePresence = createFacePresence(asset.scene);
      combinedStyles=installCombinedStyles(asset.scene,expressionPresets,element,outfit);
      element('expression').disabled = false;
      element('face-presence').disabled = false;
      element('face-presence').checked = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      element('expression').onchange = event => {
        expression = Object.hasOwn(expressionPresets, event.target.value) ? event.target.value : 'neutral';
        expressionTimeline.select(expression, speechActive ? audio.currentTime : idleFaceTime,
          (speechActive ? audio.paused : paused) || matchMedia('(prefers-reduced-motion: reduce)').matches);
        sampleIntegratedFace();
      };
      element('face-presence').onchange = sampleIntegratedFace;
      conversation = createConversationDirector({
        stopSpeech() {
          bodyActions?.interrupt();
          restoreMotion();
          audio.currentTime = 0;
        },
        apply(preset) {
          if (preset.motion) motion.select(preset.motion, paused);
          expression = preset.expression;
          element('expression').value = expression;
          expressionTimeline.select(expression, speechActive ? audio.currentTime : idleFaceTime,
            (speechActive ? audio.paused : paused) || matchMedia('(prefers-reduced-motion: reduce)').matches);
          sampleIntegratedFace();
        },
        notify({ enabled, state }) {
          element('conversation-enabled').checked = enabled;
          element('conversation-status').textContent = enabled
            ? `Conversation: ${state}${state === 'speaking' && audio.paused ? ' (paused)' : ''}.`
            : 'Manual controls active.';
        },
      });
      window.bodyLab.conversation = conversation;
      element('conversation-enabled').disabled = false;
      element('conversation-enabled').onchange = event => {
        conversation.enable(event.target.checked, speechActive);
        if (!event.target.checked) {
          if (!speechActive) motion.select(select.value, paused);
        }
      };
      for (const state of ['idle', 'listening', 'thinking']) {
        element(`conversation-${state}`).disabled = false;
        element(`conversation-${state}`).onclick = () => conversation.set(state);
      }
      element('conversation-interrupt').disabled = false;
      element('conversation-interrupt').onclick = () => conversation.interrupt();
      element('face-study-status').textContent = 'Articulated face is attached to the moving body. Neck and material integration remain experimental.';
    }
    element('face-study').disabled = false;
    element('face-study').onchange = async () => {
      if (!element('face-study').checked) return;
      element('face-study-status').textContent = 'Loading face timing study…';
      try {
        facePromise ??= createBodyFaceStudy(data.cues);
        faceStudy = await facePromise;
        window.bodyLab.faceStudy = faceStudy;
        sampleSpeech();
        element('face-study-status').textContent = 'Face and body share the audio clock. Neck geometry is not integrated.';
      } catch (error) {
        facePromise = null;
        element('face-study').checked = false;
        element('face-study-status').textContent = `Face inset unavailable: ${error.message}`;
      }
    };
    audio.hidden = false;
    element('stop-speech').disabled = false;
    element('speech-status').textContent = 'Ready. Play audio to drive arm activity.';
    audio.addEventListener('play', () => {
      if (audio.paused) return;
      if (!speechActive) expressionTimeline.reset(expression);
      speechActive = true;
      capturedSpeechControl.disabled = true;
      conversation?.speechStarted();
      updatePauseLabel();
      sampleSpeech();
      element('speech-status').textContent = 'Speech timing active. Pause and seek preserve the audio clock.';
    });
    audio.addEventListener('seeked', sampleSpeech);
    audio.addEventListener('seeking', () => bodyActions?.interrupt());
    audio.addEventListener('pause', () => {
      capturedSpeechControl.disabled = !conversationMotionLoaded;
      updatePauseLabel(); conversation?.speechPaused();
    });
    audio.addEventListener('ended', () => { restoreMotion(); conversation?.speechEnded(); });
    audio.addEventListener('error', () => {
      restoreMotion();
      conversation?.speechEnded();
      element('speech-status').textContent = 'Audio failed; manual motion restored.';
    });
    element('stop-speech').onclick = () => {
      bodyActions?.interrupt();
      if (conversation?.enabled) conversation.interrupt();
      else { restoreMotion(); audio.currentTime = 0; }
    };
  } catch (error) {
    element('speech-status').textContent = `Speech timing unavailable: ${error.message}`;
  }
} catch (error) {
  element('status').textContent = `Cannot load body lab: ${error.message}`;
  console.error(error);
}
element('pause').onclick = () => {
  if (speechActive) {
    if (audio.paused) audio.play().catch(() => {
      restoreMotion();
      conversation?.speechEnded();
      element('speech-status').textContent = 'Audio playback could not resume; manual motion restored.';
    });
    else audio.pause();
    return;
  }
  paused = !paused;
  updatePauseLabel();
};
renderer.setAnimationLoop(() => {
  world?.beforeFrame();
  combinedStyles?.beforeFrame();
  const wall=clock.getDelta(),delta = Math.min(wall, .05);
  if(world&&wall>0&&wall<2&&!document.hidden){
    windowTime+=wall;windowFrames++;
    if(windowTime>1.2){
      const fps=windowFrames/windowTime;
      const scale=fps<29?Math.max(.6,renderScale-.2):fps>52?Math.min(1,renderScale+.1):renderScale;
      if(scale!==renderScale){renderScale=scale;adaptRoom();}
      windowTime=windowFrames=0;
    }
  }
  if (motion && speechActive) sampleSpeech();
  else if (motion) motion.update(paused ? 0 : delta);
  if (handRig) handRig.update(speechActive ? (audio.paused ? 0 : delta) : (paused ? 0 : delta));
  if (facePresence) {
    if (!speechActive && !paused) idleFaceTime += delta;
    if (!speechActive) sampleIntegratedFace();
  }
  bodyActions?.update(speechActive ? (audio.paused ? 0 : delta) : (paused ? 0 : delta));
  for (const [name, marker] of actionMarkers) marker.position.fromArray(bodyActions.getTarget(name));
  const line=world?.speaking;
  if(line&&combinedStyles){
    if(speechActive)restoreMotion();
    window.bodyLab.faceRig.set({...line.pose,smile:.16});
  }
  combinedStyles?.update(delta,line?.pose||(speechActive?window.bodyLab.faceRig.weights:null),
    element('face-presence').checked && (speechActive
      ? !audio.paused && !element('speech-captured-motion').checked
      : !paused && element('motion').value==='Idle'),camera,line);
  world?.update(wall,!combinedStyles?.active&&!speechActive,{...line,manual:combinedStyles?.active?1:0});
  orbit.update(); renderer.render(scene, camera);
  if (faceStudy && element('face-study').checked) faceStudy.render(renderer, stage.clientWidth, stage.clientHeight);
});
