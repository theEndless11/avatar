import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createArticulationRig, articulationControls, articulationPoses } from './articulation-rig.js';
import { createArticulationSpeechPlayer } from './articulation-speech.js';
import { createArticulationGaze } from './articulation-gaze.js';
import { verifySpeechAudio } from './speech-asset.js';
import { createArticulationBlink, blinkEnvelope } from './articulation-blink.js';
import { createArticulationAppearance } from './articulation-appearance.js';

const element = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
element('stage').append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#30343a');
scene.add(new THREE.HemisphereLight(0xffffff, 0x626262, 1.4));
const light = new THREE.DirectionalLight(0xffffff, 1.8);
light.position.set(-.4, .9, .8); light.target.position.set(0, .4, .1);
light.castShadow = true; light.shadow.mapSize.set(2048, 2048);
Object.assign(light.shadow.camera, { left: -.3, right: .3, top: .3, bottom: -.3, near: .01, far: 3 });
light.shadow.bias = -.00015; light.shadow.normalBias = .0008;
scene.add(light, light.target);
const fill = new THREE.DirectionalLight(0xdceaff, .65);
fill.position.set(.45, .5, .7); fill.target.position.set(0, .43, .1);
scene.add(fill, fill.target);
const rim = new THREE.DirectionalLight(0xffe4ce, .55);
rim.position.set(.35, .7, -.3); rim.target.position.set(0, .43, .1);
scene.add(rim, rim.target);
function updateLighting() {
  const portrait = element('portrait-lighting').checked;
  fill.visible = portrait; rim.visible = portrait;
  light.intensity = portrait ? 1.35 : 1.8;
}
element('portrait-lighting').onchange = updateLighting;
updateLighting();
const camera = new THREE.PerspectiveCamera(32, 1, .001, 10);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.minDistance = .10; orbit.maxDistance = 2; orbit.enableDamping = true;
let rig, model, speech, gaze, blink, appearance, playing = false, elapsed = 0;
element('studio-reflections').onchange = () => appearance?.setReflections(element('studio-reflections').checked);
element('hair-style').onchange = async () => {
  const style = element('hair-style').value;
  element('appearance-status').textContent = 'Loading hairstyle...';
  try {
    if (await appearance.setHair(style)) element('appearance-status').textContent = style === 'none' ? 'Hair hidden for inspection.' : 'Locally fitted hair cards; no runtime simulation.';
  } catch (error) {
    if (element('hair-style').value === style) element('appearance-status').textContent = `Hair unavailable: ${error.message}`;
  }
};
let blinkTime = Infinity, nextBlink = 3.8, blinkIndex = 0;
const blinkIntervals = [3.8,4.6,3.2,5.1];
element('blink-once').onclick = () => { blinkTime = performance.now(); };
element('blink-amount').oninput = () => {
  blinkTime = Infinity; element('auto-blink').checked = false;
  blink?.set(Number(element('blink-amount').value));
};
element('auto-blink').onchange = () => {
  nextBlink = 3.8; blinkTime = Infinity;
  blink?.set(0); element('blink-amount').value = 0;
};
const gazeTarget = new THREE.Vector3(0, .465, 1.2);
element('gaze').checked = !matchMedia('(prefers-reduced-motion: reduce)').matches;
element('auto-blink').checked = !matchMedia('(prefers-reduced-motion: reduce)').matches;
element('stage').addEventListener('pointermove', event => {
  const bounds = element('stage').getBoundingClientRect();
  gazeTarget.set(((event.clientX - bounds.left) / bounds.width - .5) * .18,
    .465 - ((event.clientY - bounds.top) / bounds.height - .5) * .12, 1.2);
});
element('stage').addEventListener('pointerleave', () => gazeTarget.set(0, .465, 1.2));
element('gaze').onchange = () => { if (!element('gaze').checked) gaze?.reset(); };
const inputs = {};
function view(name) {
  const close = name === 'close';
  orbit.target.set(0, close ? .390 : .425, .13);
  camera.position.set(name === 'side' ? .65 : 0, close ? .395 : .425, name === 'side' ? .13 : close ? .40 : .75);
  if (name === 'portrait') {
    orbit.target.set(0,.445,.10); camera.position.set(.25,.455,.70);
  }
  orbit.update();
}
for (const name of ['front', 'portrait', 'side', 'close']) element(name).onclick = () => view(name);
view('front');
function syncInputs() { for (const [name, input] of Object.entries(inputs)) input.value = rig.weights[name]; }
function stop() { playing = false; element('sequence').textContent = 'Play silent test'; }
for (const [name, text] of Object.entries(articulationControls)) {
  const label = document.createElement('label'); label.textContent = text;
  const input = document.createElement('input'); input.id = `art-${name}`;
  input.type = 'range'; input.min = 0; input.max = 1; input.step = .01; input.value = 0; input.disabled = true;
  input.oninput = () => {
    speech?.stop();
    stop(); rig.set({ ...rig.weights, [name]: Number(input.value) }); syncInputs(); element('pose-label').textContent = 'Manual';
  };
  inputs[name] = input; label.append(input); element('controls').append(label);
}
for (const [name, values] of Object.entries(articulationPoses)) {
  const button = document.createElement('button'); button.textContent = name; button.disabled = true;
  button.onclick = () => { speech?.stop(); stop(); rig.set(values); syncInputs(); element('pose-label').textContent = name; };
  element('poses').append(button);
}
element('stop').onclick = () => {
  speech?.stop(); stop(); rig.set({}); syncInputs();
  blinkTime = Infinity; blink?.set(0); element('blink-amount').value = 0;
  element('auto-blink').checked = false; element('pose-label').textContent = 'Neutral';
};
element('sequence').onclick = () => {
  speech?.stop();
  if (playing) { stop(); return; }
  playing = true; elapsed = 0; element('sequence').textContent = 'Pause silent test';
};
element('anatomy').onchange = () => {
  model?.traverse(object => { if (/Aster_Bust|Eye_|Eyebrows/.test(object.name)) object.visible = !element('anatomy').checked; });
  appearance?.setVisible(!element('anatomy').checked);
};
new GLTFLoader().load('../output/articulation/articulation.glb', gltf => {
  try {
    model = gltf.scene; scene.add(model); rig = createArticulationRig(model); rig.set({});
    gaze = createArticulationGaze(model);
    blink = createArticulationBlink(model);
    appearance = createArticulationAppearance(model,scene,renderer);
    appearance.setReflections(element('studio-reflections').checked);
    element('hair-style').disabled = false;
    element('hair-style').onchange();
    model.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } });
    for (const input of Object.values(inputs)) input.disabled = false;
    for (const button of element('poses').children) button.disabled = false;
    element('sequence').disabled = false; element('stop').disabled = false;
    element('status').textContent = 'Ready — jaw bone and independent lip corrections loaded. Visual approval pending.';
    window.articulationPreview = { model, rig, renderer, camera, orbit, gaze, blink, appearance };
    fetch('../output/speech-sample.json').then(response => {
      if (!response.ok) throw new Error('Speech timings could not load.');
      return response.json();
    }).then(async sample => {
      await verifySpeechAudio(sample, element('art-speech-audio').src);
      speech = createArticulationSpeechPlayer(rig, element('art-speech-audio'), sample.cues, element('art-speech-state'), stop);
      element('art-speech-transcript').textContent = sample.text;
      element('art-speech-state').textContent = `Ready: ${sample.voice}. Experimental playback only.`;
      element('art-speech-audio').hidden = false;
      element('art-speech-stop').disabled = false;
      element('art-speech-stop').onclick = () => { speech.stop(); syncInputs(); };
      window.articulationPreview.speech = speech;
      for (const event of ['ended', 'error']) element('art-speech-audio').addEventListener(event, () => {
        syncInputs(); element('pose-label').textContent = 'Manual controls restored';
      });
    }).catch(error => { element('art-speech-state').textContent = error.message; });
    fetch('../output/articulation/rig.json').then(response => {
      if (!response.ok) throw new Error('Contact report unavailable');
      return response.json();
    }).then(report => {
      const maximum = Math.max(...report.contact_checks.map(check => check.maximum_sampled_gap_mm));
      element('contact-status').textContent = `Rim interpolation gap: ${maximum.toFixed(2)} mm (200 edge samples × 9 jaw angles). This is NOT full-surface contact or collision validation. Visual gate: NOT APPROVED. Experimental playback is available below.`;
    }).catch(error => { element('contact-status').textContent = error.message; });
  } catch (error) { element('status').textContent = error.message; }
}, undefined, error => { element('status').textContent = `Asset failed to load: ${error.message}`; });
new ResizeObserver(() => {
  const bounds = element('stage').getBoundingClientRect();
  renderer.setSize(bounds.width, bounds.height); camera.aspect = bounds.width / bounds.height; camera.updateProjectionMatrix();
}).observe(element('stage'));
const clock = new THREE.Clock();
const poses = Object.entries(articulationPoses);
renderer.setAnimationLoop(() => {
  const delta = Math.min(clock.getDelta(), .05);
  if (document.hidden) return;
  if (blink) {
    if (element('auto-blink').checked && !Number.isFinite(blinkTime)) {
      nextBlink -= delta;
      if (nextBlink <= 0) blinkTime = performance.now();
    }
    if (Number.isFinite(blinkTime)) {
      const phase = (performance.now() - blinkTime) / 1000;
      blink.set(blinkEnvelope(phase));
      element('blink-amount').value = blink.amount;
      if (phase >= .28) {
        blinkTime = Infinity; nextBlink = blinkIntervals[++blinkIndex % blinkIntervals.length];
      }
    }
  }
  if (speech?.active) { speech.update(); syncInputs(); element('pose-label').textContent = 'Experimental speech'; }
  if (playing && rig) {
    elapsed += delta;
    const segment = Math.floor(elapsed / 2.5);
    if (segment >= poses.length) { stop(); rig.set({}); element('pose-label').textContent = 'Complete — neutral'; }
    else {
      const [name, target] = poses[segment];
      const previous = poses[Math.max(0, segment - 1)][1];
      const amount = Math.min(1, (elapsed % 2.5) / 1.25);
      const blend = amount * amount * (3 - 2 * amount);
      rig.set(Object.fromEntries(Object.keys(articulationControls).map(key => [key, (previous[key] ?? 0) * (1 - blend) + (target[key] ?? 0) * blend])));
      element('pose-label').textContent = name;
    }
    syncInputs();
  }
  gaze?.update(gazeTarget, delta, element('gaze').checked && !element('anatomy').checked);
  orbit.update(delta); renderer.render(scene, camera);
});
