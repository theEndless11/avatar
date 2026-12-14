import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from './preview/vendor/three.module.js';
import { createArticulationRig } from './preview/articulation-rig.js';

const output = new URL('./output/articulation/', import.meta.url);
const bytes = fs.readFileSync(new URL('articulation.glb', output));
const length = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.subarray(20, 20 + length));
const binary = 28 + length;
assert.ok(gltf.skins?.length);
assert.ok(gltf.nodes.some(node => node.name === 'Jaw'));
assert.ok(gltf.nodes.some(node => node.name === 'UpperDentalArch' && node.skin !== undefined));
assert.ok(gltf.nodes.some(node => node.name === 'LowerDentalArch' && node.skin !== undefined));
assert.ok(gltf.nodes.some(node => node.name === 'Tongue' && node.skin !== undefined));
assert.equal(gltf.animations?.length ?? 0, 0);
const definitions = { 5121: ['readUInt8', 1, 255], 5123: ['readUInt16LE', 2, 65535], 5126: ['readFloatLE', 4, 1] };
function values(accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  const view = gltf.bufferViews[accessor.bufferView];
  const [reader, size, maximum] = definitions[accessor.componentType];
  assert.ok(['VEC3', 'VEC4'].includes(accessor.type));
  const components = Number(accessor.type.slice(-1));
  return Array.from({ length: accessor.count }, (_, index) => Array.from({ length: components }, (_, axis) => {
    const offset = binary + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + index * (view.byteStride ?? size * components) + axis * size;
    return bytes[reader](offset) / (accessor.normalized ? maximum : 1);
  }));
}
for (const node of gltf.nodes.filter(node => node.skin !== undefined)) {
  let hasOcclusion = false;
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    assert.notEqual(primitive.attributes.COLOR_0, undefined, 'Skinned mouth surfaces must retain baked cavity occlusion.');
    const colors = values(primitive.attributes.COLOR_0);
    assert.ok(colors.every(row => row.every(value => Number.isFinite(value) && value >= 0 && value <= 1)));
    hasOcclusion ||= colors.some(row => row[0] < .5);
    const weights = values(primitive.attributes.WEIGHTS_0);
    const joints = values(primitive.attributes.JOINTS_0);
    assert.equal(weights.length, joints.length);
    for (const [index, row] of weights.entries()) {
      assert.ok(row.every(weight => Number.isFinite(weight) && weight >= 0 && weight <= 1));
      assert.ok(Math.abs(row.reduce((sum, value) => sum + value, 0) - 1) < .0001);
      assert.ok(joints[index].every(joint => Number.isInteger(joint) && joint < gltf.skins[node.skin].joints.length));
    }
  }
  assert.ok(hasOcclusion, 'The exporter must not replace baked occlusion with white vertex colors.');
}
const fabric = gltf.materials.find(material => material.name === 'Graphite technical fabric');
assert.ok(fabric.pbrMetallicRoughness.baseColorFactor[0] < .1);
const names = ['LipSeal_0', 'LipSeal_1', 'LipSeal_2', 'LipPucker', 'LipPucker_1', 'LipPucker_2', 'LipStretch', 'UpperLipRaise', 'LowerLipDepress', 'Smile', 'LipSealSmile_0', 'LipSealSmile_1', 'LipSealSmile_2'];
assert.ok(gltf.meshes.some(mesh => names.every(name => mesh.extras?.targetNames?.includes(name))));
assert.ok(!gltf.meshes.some(mesh => mesh.extras?.targetNames?.includes('jawOpen')));
const model = new THREE.Group();
const jaw = new THREE.Bone(); jaw.name = 'Jaw'; model.add(jaw);
const mesh = new THREE.Mesh();
mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]));
mesh.morphTargetInfluences = names.map(() => 0); model.add(mesh);
const tongue = new THREE.Mesh();
tongue.morphTargetDictionary = { TongueTipLift: 0, TongueRetract: 1 };
tongue.morphTargetInfluences = [0, 0]; model.add(tongue);
assert.ok(gltf.meshes.some(mesh => ['TongueTipLift', 'TongueRetract'].every(name => mesh.extras?.targetNames?.includes(name))));
const rig = createArticulationRig(model);
rig.set({ jaw: .5 });
const tongueTestJaw = jaw.quaternion.clone();
rig.set({ jaw: .5, tongueLift: 1, tongueRetract: .5 });
assert.deepEqual(tongue.morphTargetInfluences, [1, .5]);
assert.ok(jaw.quaternion.angleTo(tongueTestJaw) < 1e-7);
rig.set({ tongueLift: Infinity, tongueRetract: -1 });
assert.deepEqual(tongue.morphTargetInfluences, [0, 0]);
for (const amount of [0, .25, .5, .75, 1]) {
  rig.set({ jaw: amount });
  const rotation = jaw.quaternion.clone();
  rig.set({ jaw: amount, seal: 1 });
  assert.ok(rotation.angleTo(jaw.quaternion) < 1e-7);
  assert.ok(Math.abs(mesh.morphTargetInfluences.slice(0, 3).reduce((sum, value) => sum + value, 0) - 1) < 1e-7);
}
rig.set({ jaw: NaN, seal: 2, pucker: -1 });
assert.equal(rig.weights.jaw, 0); assert.equal(rig.weights.seal, 1); assert.equal(rig.weights.pucker, 0);
rig.set({}); assert.ok(mesh.morphTargetInfluences.every(value => value === 0));
for (const amount of [0, .125, .25, .5, .75, .875, 1]) {
  rig.set({ jaw: amount, pucker: 1 });
  assert.ok(Math.abs(mesh.morphTargetInfluences.slice(3, 6).reduce((sum, value) => sum + value, 0) - 1) < 1e-7);
}
rig.set({ jaw: .5, seal: 1, pucker: 1, stretch: 1, upper: 1, lower: 1, smile: 1 });
assert.ok(mesh.morphTargetInfluences.slice(3, 10).every(value => value === 0));
for (const amount of [0, .125, .25, .5, .75, .875, 1]) {
  rig.set({ jaw: amount, seal: 1, smile: .7 });
  assert.ok(Math.abs(mesh.morphTargetInfluences.slice(10).reduce((sum, value) => sum + value, 0) - .7) < 1e-7);
  assert.equal(mesh.morphTargetInfluences[9], 0);
}
rig.set({ smile: .7 });
assert.equal(mesh.morphTargetInfluences[9], .7);
assert.ok(mesh.morphTargetInfluences.slice(10).every(value => value === 0));
const reference = fs.readFileSync(new URL('../hy3d-model.glb', import.meta.url));
assert.equal(crypto.createHash('sha256').update(reference).digest('hex'), 'ac2086e0c33d66916a4654c5860ee552f04172f57c0372dcc771230ed29ff9e4');
const report = JSON.parse(fs.readFileSync(new URL('rig.json', output)));
assert.equal(report.status, 'diagnostic-not-approved');
assert.ok(report.contact_checks.every(check => Number.isFinite(check.maximum_sampled_gap_mm)));
assert.equal(new Set([...report.lip_rim_arcs.upper, ...report.lip_rim_arcs.lower]).size, 76);
assert.equal(report.contact_checks.length, 9);
assert.equal(report.closed_smile_contact_checks.length, 9);
assert.ok(report.closed_smile_contact_checks.every(check => check.samples === 200 && check.maximum_edge_gap_mm < .1));
assert.equal(report.sampled_contact_gate_passed, true);
assert.ok(Number.isFinite(report.dental_fit.neutral_front_incisor_vertical_overlap_mm));
assert.equal(report.dental_fit.lower_arch_vertical_offset_mm, -1.5);
assert.ok(report.corner_binding.jaw_weights_after.every(weight => Math.abs(weight - .3) < 1e-7));
assert.ok(report.tongue_fit.enamel_crossings_before > 0);
assert.equal(report.tongue_fit.enamel_crossings_after, 0);
assert.ok(report.tongue_fit.maximum_vertex_displacement_mm <= 3);
assert.equal(report.tongue_gum_fit.lower_arch_crossings_after, 0);
assert.ok(report.tongue_gum_fit.maximum_additional_displacement_mm <= 4);
assert.equal(report.posterior_gum_fit.enamel_vertices_moved, 0);
assert.equal(report.posterior_gum_fit.intersection_pairs_after, 0);
assert.ok(report.posterior_gum_fit.posterior_lift_mm <= 8);
assert.ok(report.gum_attachment_constraints.vertices > 0);
assert.ok(report.gum_attachment_constraints.maximum_corrective_displacement_mm < .0001);
assert.equal(report.cavity_occlusion.samples_per_vertex, 48);
assert.ok(report.rounding_profile.upper_central_projection_mm > 0 && report.rounding_profile.upper_central_projection_mm < 6);
assert.equal(report.rounding_profile.width_ratio, .52);
assert.equal(report.rounding_profile.full_jaw_width_ratio, .70);
assert.ok(report.rounding_profile.maximum_rim_projection_mm < 8);
assert.ok(Object.values(report.cavity_occlusion.meshes).every(mesh => mesh.minimum > 0 && mesh.minimum < .5));
assert.ok(Object.values(report.dental_materials).every(mesh => mesh.enamel_faces > 0 && mesh.gingiva_faces > 0));
assert.ok(report.contact_checks.every(check => check.samples === 200 && check.maximum_edge_gap_mm < .1));
console.log('Articulation structure/control checks passed; this does not certify anatomical or visual quality.');
