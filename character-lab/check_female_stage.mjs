import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from './preview/vendor/three.module.js';
import { createFemaleStage } from './preview/female-stage.js';

function fixture() {
  const scene = new THREE.Scene();
  const stage = createFemaleStage(scene);
  scene.updateMatrixWorld(true);
  return { scene, ...stage };
}

test('stage owns its room, lights and optional hidden grid', () => {
  const scene = new THREE.Scene();
  const existing = new THREE.Group();
  scene.add(existing);
  const background = new THREE.Color(0x123456);
  scene.background = background;
  const { group, grid } = createFemaleStage(scene);
  assert.ok(group.isGroup);
  assert.deepEqual(scene.children, [existing, group]);
  assert.equal(scene.background, background);
  assert.equal(grid.parent, group);
  assert.equal(grid.visible, false);
  grid.visible = true;
  assert.equal(grid.visible, true);
  scene.remove(group);
  assert.deepEqual(scene.children, [existing]);
});

test('geometry, transforms and materials are finite and require no textures', () => {
  const { group } = fixture();
  let meshCount = 0;
  group.traverse(object => {
    assert.ok(object.matrixWorld.elements.every(Number.isFinite), object.name);
    if (!object.geometry) return;
    for (const attribute of Object.values(object.geometry.attributes)) {
      assert.ok(Array.from(attribute.array).every(Number.isFinite), object.name);
    }
    const geometry = object.geometry;
    geometry.computeBoundingSphere();
    assert.ok(Number.isFinite(geometry.boundingSphere.radius));
    assert.ok(geometry.boundingSphere.radius > 0);
    if (geometry.index) {
      assert.ok(Array.from(geometry.index.array).every(index => index < geometry.attributes.position.count));
    }
    for (const surface of [object.material].flat()) {
      assert.ok(!Object.values(surface).some(value => value?.isTexture), object.name);
      assert.ok(surface.color.toArray().every(Number.isFinite));
    }
    if (object.isMesh) {
      meshCount += 1;
      assert.ok(object.material.isMeshStandardMaterial);
      assert.ok(object.material.roughness >= .8);
      assert.equal(object.receiveShadow, true);
    }
  });
  assert.ok(meshCount > 15);
});

test('room surfaces align and decor leaves the avatar area clear', () => {
  const { group, grid } = fixture();
  const floor = group.getObjectByName('floor');
  const wall = group.getObjectByName('back-wall');
  assert.equal(floor.position.y, -.006);
  assert.equal(wall.position.z, -2);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(floor.quaternion);
  assert.ok(normal.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-10);
  assert.ok(grid.position.y > floor.position.y);
  const clearance = new THREE.Box3(new THREE.Vector3(-.9, 0, -.9), new THREE.Vector3(.9, 2.5, .9));
  group.traverse(object => {
    if (!object.isMesh || object === floor || object === wall) return;
    const bounds = new THREE.Box3().setFromObject(object);
    assert.equal(bounds.intersectsBox(clearance), false, object.name);
    assert.ok(bounds.min.y >= -.006001, object.name);
  });
});

test('studio key provides bounded shadows and stage-owned targets', () => {
  const { group } = fixture();
  const lights = [];
  group.traverse(object => { if (object.isLight) lights.push(object); });
  assert.ok(lights.some(light => light.isHemisphereLight));
  const casters = lights.filter(light => light.castShadow);
  assert.equal(casters.length, 1);
  const [key] = casters;
  assert.ok(key.isDirectionalLight);
  assert.deepEqual(key.shadow.mapSize.toArray(), [1024, 1024]);
  assert.ok(key.shadow.bias < 0 && key.shadow.bias >= -.001);
  assert.ok(key.shadow.normalBias > 0 && key.shadow.normalBias <= .03);
  const camera = key.shadow.camera;
  assert.ok(camera.near > 0 && camera.far > camera.near && camera.far <= 20);
  assert.ok(camera.left < camera.right && camera.bottom < camera.top);
  for (const light of lights) {
    assert.ok(Number.isFinite(light.intensity) && light.intensity > 0);
    if (light.target) assert.equal(light.target.parent, group);
  }
  assert.equal(group.getObjectByName('plant-pot').castShadow, true);
  assert.equal(group.getObjectByName('console-top').castShadow, true);
});

test('instances do not share mutable stage state', () => {
  const first = fixture();
  const second = fixture();
  first.grid.visible = true;
  first.group.getObjectByName('floor').material.color.set(0);
  assert.equal(second.grid.visible, false);
  assert.notEqual(second.group.getObjectByName('floor').material.color.getHex(), 0);
});
