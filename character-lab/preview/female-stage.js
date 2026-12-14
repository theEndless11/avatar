import * as THREE from './vendor/three.module.js';

export function createFemaleStage(scene) {
  const group = new THREE.Group();
  group.name = 'female-stage';
  const material = (color, roughness = .9) => new THREE.MeshStandardMaterial({ color, roughness });
  const plaster = material(0xc9bcb0);
  const flooring = material(0xb4a596);
  const wood = material(0x85705c);
  const ceramic = material(0xa97861);
  const foliage = material(0x65735b);
  const paper = material(0xe1d6c3);
  const ink = material(0x9b7664);

  function mesh(name, geometry, surface, position, castShadow = true) {
    const object = new THREE.Mesh(geometry, surface);
    object.name = name;
    object.position.set(...position);
    object.castShadow = castShadow;
    object.receiveShadow = true;
    group.add(object);
    return object;
  }

  function box(name, size, surface, position) {
    return mesh(name, new THREE.BoxGeometry(...size), surface, position);
  }

  const floor = mesh('floor', new THREE.PlaneGeometry(10, 10), flooring, [0, -.006, 1], false);
  floor.rotation.x = -Math.PI / 2;
  mesh('back-wall', new THREE.PlaneGeometry(10, 4.2), plaster, [0, 2.094, -2], false);
  box('baseboard', [10, .075, .035], paper, [0, .0315, -1.9825]);

  box('console-top', [1.05, .075, .42], wood, [-1.75, .69, -1.57]);
  for (const horizontal of [-2.18, -1.32]) {
    for (const depth of [-1.72, -1.42]) {
      box(`console-leg-${horizontal}-${depth}`, [.055, .6585, .055], wood, [horizontal, .32325, depth]);
    }
  }
  box('book-bottom', [.32, .045, .23], paper, [-1.92, .75, -1.56]);
  const book = box('book-top', [.28, .035, .21], ink, [-1.9, .79, -1.55]);
  book.rotation.y = .12;
  mesh('vase', new THREE.CylinderGeometry(.065, .095, .23, 20), ceramic, [-1.45, .8425, -1.58]);

  mesh('plant-pot', new THREE.CylinderGeometry(.22, .16, .38, 24), ceramic, [1.72, .184, -1.25]);
  mesh('plant-soil', new THREE.CylinderGeometry(.199, .199, .018, 24), material(0x54483c), [1.72, .368, -1.25]);
  mesh('plant-stem', new THREE.CylinderGeometry(.017, .023, .93, 10), wood, [1.72, .83, -1.25]);
  for (let index = 0; index < 9; index += 1) {
    const angle = index * 2.4;
    const height = .65 + index * .085;
    const leaf = mesh(`plant-leaf-${index}`, new THREE.SphereGeometry(1, 12, 8), foliage,
      [1.72 + Math.cos(angle) * .17, height, -1.25 + Math.sin(angle) * .17]);
    leaf.scale.set(.1, .24, .035);
    leaf.rotation.set(.25, -angle, -.65 * Math.cos(angle));
  }

  box('art-frame', [.7, .88, .045], wood, [-1.72, 1.72, -1.9625]);
  box('art-paper', [.62, .8, .012], paper, [-1.72, 1.72, -1.934]);
  const artDisc = mesh('art-disc', new THREE.CircleGeometry(.17, 32), ink, [-1.76, 1.83, -1.926], false);
  artDisc.scale.y = 1.15;
  box('art-line', [.36, .022, .005], foliage, [-1.68, 1.53, -1.923]);

  const ambient = new THREE.HemisphereLight(0xfff3e2, 0x8a8178, 1.6);
  ambient.name = 'studio-ambient';
  group.add(ambient);

  const key = new THREE.DirectionalLight(0xffedd9, 2.6);
  key.name = 'studio-key';
  key.position.set(-3, 4.5, 3.5);
  key.target.position.set(0, .9, -.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -3.6;
  key.shadow.camera.right = 3.6;
  key.shadow.camera.top = 3.6;
  key.shadow.camera.bottom = -3.6;
  key.shadow.camera.near = .5;
  key.shadow.camera.far = 15;
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -.0002;
  key.shadow.normalBias = .015;
  key.shadow.radius = 3;
  group.add(key, key.target);

  const fill = new THREE.DirectionalLight(0xe7edf3, .8);
  fill.name = 'studio-fill';
  fill.position.set(3, 2.8, 2);
  fill.target.position.set(0, 1, 0);
  group.add(fill, fill.target);

  const grid = new THREE.GridHelper(6, 30, 0x9b8e80, 0xb3a698);
  grid.name = 'stage-grid';
  grid.position.y = -.004;
  grid.visible = false;
  group.add(grid);
  scene.add(group);
  return { group, grid };
}
