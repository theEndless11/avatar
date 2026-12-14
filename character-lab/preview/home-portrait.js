import { portraitFrame, roundPortrait } from './portrait-shape.js';
import * as THREE from './vendor/three.module.js';

export async function furnishRoom(scene, room, camera) {
  const image = await new THREE.ImageLoader().loadAsync(new URL('./living-room.png', import.meta.url).href);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  context.filter = 'blur(7px)';
  context.drawImage(image, -20, -20, image.width + 40, image.height + 40);
  const background = new THREE.CanvasTexture(canvas);
  background.colorSpace = THREE.SRGBColorSpace;
  scene.background = background;
  for (const child of room.group.children) {
    if (child.isMesh && child.name !== 'floor') child.visible = false;
  }
  room.group.getObjectByName('floor').material.color.set(0xaf9175);
  const ambient = room.group.getObjectByName('studio-ambient');
  ambient.color.set(0xe9f1ff);
  ambient.groundColor.set(0xe4a594);
  ambient.intensity = 1.42;
  const key = room.group.getObjectByName('studio-key');
  key.color.set(0xfff6ef);
  key.position.set(-3, 3.1, 4);
  key.intensity = 2.25;
  const fill = room.group.getObjectByName('studio-fill');
  fill.position.set(3, 3, -2);
  fill.color.set(0xffebcf);
  fill.intensity = 3.5;
  return () => {
    const ratio = camera.aspect * canvas.height / canvas.width;
    background.repeat.set(Math.min(1, ratio), Math.min(1, 1 / ratio));
    background.offset.set((1 - background.repeat.x) * .5, (1 - background.repeat.y) * .5);
  };
}

const furnished = new WeakSet();

export function shapePortrait(model, preserveFit = false) {
  if (furnished.has(model)) return;
  let skin, suit;
  model.traverse(mesh => {
    if (mesh.material?.name === 'Female skin') skin = mesh;
    if (mesh.material?.name === 'Opaque diagnostic suit surface') suit = mesh;
  });
  const geometry = skin.geometry;
  const scale = new THREE.Box3().setFromBufferAttribute(geometry.attributes.position).max.y / 1.67;
  if (!preserveFit) {
    const frame = portraitFrame(model);
    if (frame) roundPortrait(skin, frame);
    skin.material.color.multiplyScalar(.88);
  }
  const material = skin.material;
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => cacheKey + '-navy';
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.vertexShader = 'varying vec3 restBody;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nrestBody = position / ' + scale.toFixed(7) + ';');
    shader.fragmentShader = 'varying vec3 restBody;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
      float neckline = 1.375 + .027 * smoothstep(.0,.092,abs(restBody.x)) - restBody.y;
      float armhole = abs(restBody.x) - .024 * (1.0 - smoothstep(1.23,1.33,restBody.y));
      float fabric = smoothstep(-.00055,.00055,neckline) * (1.0-smoothstep(.146,.147,armhole)) * smoothstep(1.08,1.12,restBody.y);
      vec3 navy = vec3(.012,.022,.064) * (.5 + max(0.0, dot(normal, normalize(vec3(-.6,.6,.5)))));
      outgoingLight = mix(outgoingLight, navy * (1.0 - .32 * smoothstep(.002,.003,neckline)), fabric);
      #include <opaque_fragment>
    `);
  };
  suit.material = material.clone();
  suit.material.customProgramCacheKey = () => cacheKey + '-navy-suit';
  suit.material.onBeforeCompile = function(shader, renderer) {
    material.onBeforeCompile.call(this,shader,renderer);
    shader.fragmentShader = shader.fragmentShader.replace('outgoingLight = mix(outgoingLight, navy',
      'fabric = max(fabric, 1.0 - smoothstep(1.13, 1.18, restBody.y));\n outgoingLight = mix(outgoingLight, navy');
  };
  material.needsUpdate = true;
  furnished.add(model);
}
