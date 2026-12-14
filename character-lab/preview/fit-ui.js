import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { profileFromLandmarks, referenceProfile, fitGLB } from './face-fit.js';
import { textureFit, portraitCanvas } from './portrait-atlas.js';
import { styleHair } from './hair.js';
import { createFemalePerformance } from './female-performance.js';
import { shapePortrait } from './home-portrait.js';

const el = id => document.getElementById(id);
const canvas = el('fit-preview');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, .01, 100);
camera.position.set(.025, 1.54, .69);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.51, 0);
controls.enablePan = false;
controls.minDistance = .28;
controls.maxDistance = 2;
controls.update();
controls.saveState();
el('front').onclick = () => controls.reset();

scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d8d8, 1.45));
function light(x, y, z, intensity) {
  const lamp = new THREE.DirectionalLight(0xffffff, intensity);
  lamp.position.set(x, y, z);
  scene.add(lamp);
}
light(-3, 4, 5, 2);
light(4, 1, 3, .85);
light(1, 3, -4, 1.5);
const render = () => renderer.render(scene, camera);
controls.addEventListener('change', render);
new ResizeObserver(() => {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  render();
}).observe(canvas.parentElement);

const loader = new GLTFLoader();
let base, original, fitted, result, source, revision = 0;
const styles = new WeakMap();
async function parse(buffer, textured = false) {
  const { scene: model } = await loader.parseAsync(buffer, '../output/female-lab/');
  styleHair(model, true);
  shapePortrait(model, true);
  const face = createFemalePerformance(model);
  const hair = model.getObjectByName('HoneyPonytail');
  styles.set(model, () => {
    hair.visible = el('style').checked;
    face.reset();
    if (!hair.visible) return;
    face.setShape('Smile', .85);
    face.setShape('JawOpen', .145);
    face.setShape('UpperLipRaise', 1);
    face.setShape('LipStretch', .1);
    face.setShape('BrowRaise', .12);
    face.setBlinkPose(.125);
    for (let frame = 0; frame < 10; frame++) face.update(.1, 1);
  });
  styles.get(model)();
  model.traverse(node => {
    if (/^Female_Hair/.test(node.name)) node.visible = false;
    if (textured && node.name === 'Female_Brows') node.visible = false;
    if (node.material?.name === 'Eye texture') {
      node.material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          float amber = max(0.0, diffuseColor.r - diffuseColor.g);
          diffuseColor.rgb += amber * vec3(-.38, 1.05, 2.15);
        `);
      };
    }
  });
  return model;
}

function dispose(model) {
  model.removeFromParent();
  const resources = new Set();
  model.traverse(node => {
    if (!node.isMesh) return;
    resources.add(node.geometry);
    if (node.skeleton) resources.add(node.skeleton);
    for (const material of [node.material].flat()) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) resources.add(value);
      }
    }
  });
  resources.forEach(resource => resource.dispose());
}

function compare(useFit) {
  if (original) original.visible = !useFit;
  if (fitted) fitted.visible = useFit;
  el('original').setAttribute('aria-pressed', String(!useFit));
  el('fitted').setAttribute('aria-pressed', String(useFit));
  render();
}
el('original').onclick = () => compare(false);
el('fitted').onclick = () => compare(true);
el('style').onchange = () => {
  if (original) styles.get(original)();
  if (fitted) styles.get(fitted)();
  render();
};

function drawPortrait() {
  const photo = el('portrait');
  const ctx = photo.getContext('2d');
  ctx.clearRect(0, 0, photo.width, photo.height);
  if (!source) return;
  const { image, points } = source;
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
  photo.width = Math.round(image.naturalWidth * scale);
  photo.height = Math.round(image.naturalHeight * scale);
  const { width, height } = photo;
  ctx.drawImage(image, 0, 0, width, height);
  el('count').textContent = points.length ? points.length + ' points' : '';
  if (!el('points').checked) return;
  const radius = Math.max(1, Math.max(width, height) / 360);
  ctx.fillStyle = '#76ffe0';
  ctx.strokeStyle = '#073537bb';
  ctx.lineWidth = radius * .55;
  for (const { x, y } of points) {
    ctx.beginPath();
    ctx.arc(x * width, y * height, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  }
}
el('points').onchange = drawPortrait;

function status(message, error = false) {
  el('status').textContent = message;
  el('status').classList.toggle('error', error);
}

async function loadBase() {
  const response = await fetch('../output/female-lab/female-lab.glb');
  if (!response.ok) throw new Error('Model request failed (' + response.status + ')');
  const buffer = await response.arrayBuffer();
  original = await parse(buffer);
  scene.add(original);
  el('original').disabled = false;
  compare(false);
  return buffer;
}

let selectedFile;
async function selectPortrait(file) {
  selectedFile = file;
  const textured = el('texture').checked;
  const token = ++revision;
  const url = file ? URL.createObjectURL(file) : './fit-reference.png';
  source = result = null;
  el('count').textContent = el('report').textContent = '';
  el('reference').setAttribute('aria-pressed', String(!file));
  const actions = ['fitted', 'json', 'glb', 'viewer'].map(el);
  actions.forEach(button => button.disabled = true);
  drawPortrait();
  compare(false);
  status(file ? 'Reading photo…' : 'Loading supplied reference…');
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (token !== revision) return;
    source = { image, points: [] };
    drawPortrait();
    let profile = referenceProfile;
    if (file) {
      status('Detecting facial landmarks…');
      const { detectFace } = await import('./face-detector.js');
      if (token !== revision) return;
      const points = await detectFace(image);
      if (token !== revision) return;
      if (!points?.length) throw new Error('No face found. Try a clear frontal photo.');
      source.points = points;
      profile = profileFromLandmarks(points, image.naturalWidth, image.naturalHeight);
    } else {
      source.points = referenceProfile.points;
    }
    drawPortrait();
    status('Fitting model…');
    base ??= loadBase().catch(error => {
      base = null;
      throw error;
    });
    const bytes = await base;
    if (token !== revision) return;
    const { buffer: geometry, report } = fitGLB(bytes, profile);
    if (textured) status('Transferring portrait to the skin texture…');
    const buffer = textured ? await textureFit(geometry, profile, image) : geometry;
    if (token !== revision) return;
    const model = await parse(buffer, textured);
    if (token !== revision) return dispose(model);
    if (fitted) dispose(fitted);
    fitted = model;
    scene.add(model);
    result = { buffer, profile, textured };
    compare(true);
    el('report').textContent = report.changedVertices.toLocaleString() +
      ' vertices adjusted · Maximum displacement ' + report.maxDisplacementMm.toFixed(2) + ' mm';
    actions.forEach(button => button.disabled = false);
    status(file ? 'Photo fit ready' : 'Supplied reference fit ready');
  } catch (error) {
    if (token === revision) status('Fit unavailable. ' + error.message, true);
  } finally {
    if (file) URL.revokeObjectURL(url);
  }
}

el('portrait-file').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) selectPortrait(file);
};
el('reference').onclick = () => selectPortrait();
el('texture').onchange = () => selectPortrait(selectedFile);

function download(data, type, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = 'portrait-fit.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
el('glb').onclick = () => download(result.buffer, 'model/gltf-binary', 'glb');
el('json').onclick = () => download(JSON.stringify(result.profile, null, 2), 'application/json', 'json');
el('viewer').onclick = () => {
  try {
    sessionStorage.setItem('portraitFit', JSON.stringify(result.profile));
    sessionStorage.removeItem('portraitPhoto');
    if (result.textured && selectedFile) {
      sessionStorage.setItem('portraitPhoto', portraitCanvas(source.image).toDataURL('image/jpeg', .94));
    }
    location.assign('female-lab.html?fit=' + (selectedFile ? '' : 'reference') + (result.textured ? '' : '&geometry'));
  } catch (error) {
    status('Could not open viewer. ' + error.message, true);
  }
};
selectPortrait();
