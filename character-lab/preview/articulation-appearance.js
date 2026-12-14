import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

export const hairStyles = {none:'No hair',short01:'Textured crop',short02:'Soft swept',short03:'Side part',short04:'Swept back'};

export function createArticulationAppearance(model, scene, renderer) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(.12,.12,.12);
  const panels = [];
  for (const [position,size,strength] of [[[-3,2,4],[2,4],3],[[3,1,2],[1.5,3],1.3],[[0,4,-2],[3,2],2]]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(...size),new THREE.MeshBasicMaterial({color:new THREE.Color(strength,strength,strength),side:THREE.DoubleSide}));
    panel.position.set(...position); panel.lookAt(0,0,0); studio.add(panel); panels.push(panel);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromScene(studio,.04);
  generator.dispose();
  for (const panel of panels) {panel.geometry.dispose(); panel.material.dispose();}
  scene.environmentIntensity = .35;
  const loader = new GLTFLoader();
  const cache = new Map();
  let generation = 0, active = null, visible = true, selected = 'none';
  async function setHair(style) {
    if (!Object.hasOwn(hairStyles,style)) throw new Error('Unknown hairstyle.');
    const request = ++generation;
    let hair = null;
    if (style !== 'none') {
      if (!cache.has(style)) cache.set(style,loader.loadAsync(`../output/appearance/${style}.glb`).then(gltf => {
        gltf.scene.traverse(object => {
          if (!object.isMesh) return;
          object.castShadow = true; object.receiveShadow = true;
          for (const material of [object.material].flat()) {
            material.transparent = false; material.alphaTest = .35;
            material.alphaToCoverage = true; material.depthWrite = true;
            material.envMapIntensity = .2;
            material.side = THREE.DoubleSide; material.needsUpdate = true;
          }
        });
        return gltf.scene;
      }).catch(error => {cache.delete(style);throw error;}));
      hair = await cache.get(style);
    }
    if (request !== generation) return false;
    if (active) model.remove(active);
    active = hair; selected = style;
    if (active) {active.visible = visible;model.add(active);}
    return true;
  }
  return {
    setHair,
    setVisible(value) {visible = Boolean(value);if (active) active.visible = visible;},
    setReflections(enabled) {scene.environment = enabled ? environment.texture : null;},
    get hair() {return active;},
    get style() {return selected;}
  };
}
