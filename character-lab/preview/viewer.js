import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createFaceRig, faceControls, facePoses } from './face-rig.js';
import { createSpeechPlayer } from './speech.js';

const $ = id => document.getElementById(id);
const stage = $('stage');
const status = $('status');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
if (reduced.matches) { $('motion').checked = false; $('follow').checked = false; }
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
} catch (error) {
  status.textContent = 'This browser could not start WebGL. You can still download the model below.';
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
stage.prepend(renderer.domElement);
renderer.domElement.setAttribute('aria-label', 'Aster 3D bust; drag to rotate');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, .01, 10);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = .48; controls.maxDistance = 2.5;
controls.minPolarAngle = Math.PI * .18; controls.maxPolarAngle = Math.PI * .72;
controls.enablePan = false;
function reset() { camera.position.set(.40, .43, 1.05); controls.target.set(0, .345, .015); controls.update(); }
reset();
scene.add(new THREE.HemisphereLight(0xc5e5ff, 0x18222c, 1.5));
function light(color, intensity, x, y, z) {
  const l = new THREE.DirectionalLight(color, intensity); l.position.set(x,y,z); scene.add(l);
}
light(0xffe3c8, 3.2, 1, 1.5, 2);
light(0x87bfff, 1.3, -1, .7, .8);
light(0x3caaff, 3, .5, .9, -1);
const envScene = new THREE.Scene(); envScene.background = new THREE.Color('#29343e');
for (const [x,y,z,s,c] of [[-2,2,3,3,'#c6d8e5'],[3,1,1,2,'#fff0dd'],[0,2,-3,2,'#4a98cb']]) {
  const card = new THREE.Mesh(new THREE.PlaneGeometry(s,s), new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide}));
  card.position.set(x,y,z); card.lookAt(0,0,0); envScene.add(card);
}
const pmrem = new THREE.PMREMGenerator(renderer);
const environment = pmrem.fromScene(envScene); scene.environment = environment.texture;
pmrem.dispose();
let model, mixer, faceRig, speechPlayer; const eyes=[], blinks=[], androidParts=[], lights=[];
const faceInputs = {};
for (const [name, labelText] of Object.entries(faceControls)) {
  const label = document.createElement('label');
  label.textContent = labelText;
  const input = document.createElement('input');
  input.type = 'range'; input.min = 0; input.max = 1; input.step = .01; input.value = 0;
  input.id = name; input.disabled = true;
  input.addEventListener('input', () => {
    speechPlayer?.stop();
    if (faceRig) faceRig.weights[name] = Number(input.value);
    for (const button of $('face-poses').children) button.setAttribute('aria-pressed', 'false');
  });
  label.append(input); $('face-controls').append(label); faceInputs[name] = input;
}
for (const [name, values] of Object.entries(facePoses)) {
  const button = document.createElement('button');
  button.textContent = name; button.disabled = true;
  button.setAttribute('aria-pressed', String(name === 'Neutral'));
  button.onclick = () => {
    speechPlayer?.stop();
    faceRig.set(values);
    for (const [control, input] of Object.entries(faceInputs)) input.value = faceRig.weights[control];
    for (const sibling of $('face-poses').children) sibling.setAttribute('aria-pressed', String(sibling === button));
  };
  $('face-poses').append(button);
}
$('face-front').onclick = () => {
  camera.position.set(0, .435, .78); controls.target.set(0, .435, .12); controls.update();
};
$('save-pose').onclick = () => {
  const blob = new Blob([JSON.stringify({ version: 1, rig: 'aster-procedural-v1', weights: faceRig.weights }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = 'aster-pose.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const pointer = new THREE.Vector2();
renderer.domElement.addEventListener('pointermove', e => {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set((e.clientX-r.left)/r.width*2-1, (e.clientY-r.top)/r.height*2-1);
});
renderer.domElement.addEventListener('pointerleave', () => pointer.set(0,0));
new GLTFLoader().load('../output/aster-android.glb', gltf => {
  model = gltf.scene; scene.add(model); mixer = new THREE.AnimationMixer(model);
  faceRig = createFaceRig(model);
  createSpeechPlayer(faceRig, $('speech-audio'), $('speech-transcript'), $('speech-state')).then(player => {
    speechPlayer = player;
    $('speech-audio').hidden = false;
    $('speech-start').disabled = false;
    $('speech-stop').disabled = false;
    $('speech-state').textContent = 'Ready. Press play to hear and see Aster speaking.';
    $('speech-start').onclick = async () => {
      $('face-front').click();
      try { await $('speech-audio').play(); }
      catch { $('speech-state').textContent = 'Playback could not start. Try the audio play control.'; }
    };
    $('speech-stop').onclick = player.stop;
  }).catch(error => { $('speech-state').textContent = error.message; });
  for (const input of Object.values(faceInputs)) input.disabled = false;
  for (const button of $('face-poses').children) button.disabled = false;
  $('save-pose').disabled = false;
  for (const clip of gltf.animations) if (clip.name.includes('Breathing')) mixer.clipAction(clip).play();
  let triangles = 0;
  model.traverse(o => {
    if (o.name.startsWith('Android_')) androidParts.push(o);
    if (o.name.startsWith('Eye_')) eyes.push({object:o, base:o.quaternion.clone()});
    if (o.morphTargetDictionary?.Blink !== undefined) blinks.push(o);
    if (o.isMesh) {
      triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of mats) {
        if (mat.name==='Signal cyan') lights.push(mat);
        if (mat.map) mat.map.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  status.textContent = `Ready · ${Math.round(triangles).toLocaleString()} triangles · ${blinks.length ? 'Blink morph available' : 'Static face'}`;
  window.characterPreview = { model, eyes, blinks, androidParts, renderer, faceRig, camera, controls, animations:gltf.animations.map(c=>c.name) };
  applyAppearance();
}, undefined, error => {
  console.error(error);
  status.textContent = 'Model failed to load. Serve the character-lab folder over HTTP and reload.';
});
let human = false;
function applyAppearance() { for(const o of androidParts) o.visible = !human; }
function appearance(value) {
  human=value; $('human').setAttribute('aria-pressed',String(value)); $('android').setAttribute('aria-pressed',String(!value)); applyAppearance();
}
$('human').onclick=()=>appearance(true); $('android').onclick=()=>appearance(false);
$('signal').oninput=e=>{for(const mat of lights){mat.color.set(e.target.value);mat.emissive.set(e.target.value);}};
$('exposure').oninput=e=>renderer.toneMappingExposure=Number(e.target.value);
$('reset').onclick=reset;
new ResizeObserver(()=>{
  const {width,height}=stage.getBoundingClientRect(); renderer.setSize(width,height); camera.aspect=width/height; camera.updateProjectionMatrix();
}).observe(stage);
const clock = new THREE.Clock(); let elapsed=0;
renderer.setAnimationLoop(()=>{
  const dt=Math.min(clock.getDelta(),.05);
  if(document.hidden)return;
  const motion=$('motion').checked;
  if(motion){elapsed+=dt;mixer?.update(dt);}
  const phase=elapsed%4.8;
  const blink = motion && phase>4.35 && phase<4.62 ? Math.sin((phase-4.35)/.27*Math.PI)**2 : 0;
  for(const o of blinks)o.morphTargetInfluences[o.morphTargetDictionary.Blink]=blink;
  speechPlayer?.update();
  faceRig?.update();
  for(const {object,base} of eyes){
    const enabled=$('follow').checked;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(enabled?pointer.y*.09:0,0,enabled?pointer.x*.12:0));
    object.quaternion.slerp(base.clone().multiply(q),1-Math.exp(-dt*8));
  }
  controls.autoRotate=$('turntable').checked; controls.autoRotateSpeed=.6;
  controls.update(dt);renderer.render(scene,camera);
});
