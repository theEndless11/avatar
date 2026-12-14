import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { createArticulationRig } from './articulation-rig.js';
import { createFaceTiming } from './face-timing.js';

export async function createBodyFaceStudy(cues) {
  const asset = await new GLTFLoader().loadAsync('../output/articulation/articulation.glb');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#30343a');
  scene.add(asset.scene, new THREE.HemisphereLight(0xffffff, 0x626262, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 1.35);
  key.position.set(-.4, .9, .8); scene.add(key);
  const fill = new THREE.DirectionalLight(0xdceaff, .65);
  fill.position.set(.45, .5, .7); scene.add(fill);
  const camera = new THREE.PerspectiveCamera(35, 1, .01, 10);
  camera.position.set(0, .425, .75);
  camera.lookAt(0, .425, .13);
  const rig = createArticulationRig(asset.scene);
  rig.set({ seal: 1 });
  const timing = createFaceTiming(rig, cues);
  return {
    rig, sample: timing.sample,
    render(renderer, width, height) {
      const size = Math.min(260, Math.floor(width * .42), Math.floor(height * .45));
      const viewport = renderer.getViewport(new THREE.Vector4());
      const scissor = renderer.getScissor(new THREE.Vector4());
      const scissorTest = renderer.getScissorTest();
      const autoClear = renderer.autoClear;
      try {
        renderer.setViewport(12, 12, size, size);
        renderer.setScissor(12, 12, size, size);
        renderer.setScissorTest(true);
        renderer.autoClear = true;
        renderer.render(scene, camera);
      } finally {
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(scissorTest);
        renderer.autoClear = autoClear;
      }
    },
  };
}
