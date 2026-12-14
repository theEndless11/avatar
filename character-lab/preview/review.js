import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';

const element = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
element('stage').append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#30343a');
scene.add(new THREE.HemisphereLight(0xffffff, 0x626262, 2));
const key = new THREE.DirectionalLight(0xffffff, 2.5);
key.position.set(-1, 2, 3); scene.add(key);
const camera = new THREE.PerspectiveCamera(32, 1, .001, 100);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const clay = new THREE.MeshStandardMaterial({ color: '#999999', roughness: .75 });
const wire = new THREE.MeshBasicMaterial({ color: '#b8d1df', wireframe: true });
const originals = new Map();
let model, inventory, sourceName, requestId = 0;
let radius = .12, direction = 'front';
const manager = new THREE.LoadingManager();
manager.setURLModifier(url => {
  if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('External GLB resources are not allowed. Embed textures and buffers.');
  return url;
});
const loader = new GLTFLoader(manager);

function dispose(root) {
  const materials = new Set(), textures = new Set(), geometries = new Set();
  root.traverse(object => {
    if (!object.isMesh) return;
    geometries.add(object.geometry);
    for (const material of originals.get(object) ?? (Array.isArray(object.material) ? object.material : [object.material])) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) { texture.source.data?.close?.(); texture.dispose(); }
  for (const geometry of geometries) geometry.dispose();
}

function view() {
  const angle = direction === 'side' ? Math.PI / 2 : direction === 'quarter' ? Math.PI / 4 : 0;
  const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(1, 1 / camera.aspect) * 1.15;
  camera.position.copy(controls.target).add(new THREE.Vector3(Math.sin(angle) * distance, 0, Math.cos(angle) * distance));
  camera.near = Math.max(.0001, distance / 1000); camera.far = distance * 100;
  camera.updateProjectionMatrix(); controls.update();
}

function fit() {
  if (!model) return;
  const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
  controls.target.copy(sphere.center); radius = Math.max(.001, sphere.radius); view();
}

function surface() {
  for (const [mesh, materials] of originals) mesh.material = element('surface').value === 'original' ? (materials.length === 1 ? materials[0] : materials) : element('surface').value === 'clay' ? clay : wire;
}

async function load(buffer, name, currentAster = false) {
  const ticket = ++requestId;
  element('status').textContent = 'Inspecting asset...';
  try {
    const gltf = await loader.parseAsync(buffer, '');
    if (ticket !== requestId) { dispose(gltf.scene); return; }
    if (!gltf.scene.children.length || new THREE.Box3().setFromObject(gltf.scene).isEmpty()) { dispose(gltf.scene); throw new Error('Asset has no visible geometry.'); }
    if (model) { scene.remove(model); dispose(model); }
    originals.clear(); model = gltf.scene; sourceName = name; scene.add(model);
    inventory = { meshes: 0, triangles: 0, morphNames: [], materials: [] };
    const morphNames = new Set(), materials = new Set();
    model.traverse(object => {
      if (!object.isMesh) return;
      inventory.meshes++;
      inventory.triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
      const assigned = Array.isArray(object.material) ? object.material : [object.material];
      originals.set(object, assigned);
      for (const material of assigned) materials.add(material);
      for (const name of Object.keys(object.morphTargetDictionary ?? {})) morphNames.add(name);
    });
    inventory.morphNames = [...morphNames];
    inventory.materials = [...materials].map(material => ({ name: material.name || '(unnamed)', baseColorMap: Boolean(material.map), normalMap: Boolean(material.normalMap), roughnessMap: Boolean(material.roughnessMap) }));
    element('inventory').textContent = JSON.stringify(inventory, null, 2);
    for (const checkbox of document.querySelectorAll('[data-check]')) checkbox.checked = false;
    element('head').disabled = !currentAster;
    element('report').disabled = false;
    surface(); fit();
    if (currentAster) element('head').click();
    element('status').textContent = `${name} — visual review pending`;
    window.headReview = { inventory, model, renderer };
  } catch (error) { if (ticket === requestId) element('status').textContent = `Could not load asset: ${error.message}`; }
}

element('head').onclick = () => { controls.target.set(0, .435, .09); radius = .115; view(); };
element('fit').onclick = fit;
element('surface').onchange = surface;
for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => { direction = button.dataset.view; view(); };
element('asset').onchange = async event => {
  const file = event.target.files[0];
  if (file) await load(await file.arrayBuffer(), file.name);
};
element('report').onclick = () => {
  const review = Object.fromEntries([...document.querySelectorAll('[data-check]')].map(input => [input.dataset.check, input.checked]));
  const report = { version: 1, source: sourceName, inspectedAt: new Date().toISOString(), inventory, humanReview: review, note: 'Manual review flags are not an automated realism or performance certification.' };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'head-inspection.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
new ResizeObserver(() => {
  const bounds = element('stage').getBoundingClientRect();
  renderer.setSize(bounds.width, bounds.height); camera.aspect = bounds.width / bounds.height; camera.updateProjectionMatrix();
}).observe(element('stage'));
renderer.setAnimationLoop(() => { if (!document.hidden) { controls.update(); renderer.render(scene, camera); } });
async function loadRevision() {
  const revision = element('revision').value;
  const path = revision === 'head-v2' ? 'head-v2/aster-head-v2.glb' : 'aster-human.glb';
  try {
    const response = await fetch(`../output/${path}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await load(await response.arrayBuffer(), path, true);
  } catch (error) { element('status').textContent = `Source asset unavailable: ${error.message}`; }
}
element('revision').onchange = loadRevision;
if (new URLSearchParams(location.search).get('revision') === 'head-v2') element('revision').value = 'head-v2';
await loadRevision();
