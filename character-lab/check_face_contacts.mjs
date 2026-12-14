import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const output = new URL('./output/articulation/', import.meta.url);
const report = JSON.parse(fs.readFileSync(new URL('face-contact-inspection.json', output)));
const asset = fs.readFileSync(new URL('articulation.glb', output));
assert.equal(report.asset_sha256, crypto.createHash('sha256').update(asset).digest('hex'), 'Re-run the Blender surface inspection after rebuilding the asset.');
assert.equal(Object.keys(report.poses).length, 67);
for (let step = 0; step <= 8; step++) {
  for (const family of ['open', 'sealed', 'rounded', 'closed_smile', 'tongue_lift', 'tongue_retract', 'tongue_combined']) {
    const pose = report.poses[`${family}_${step}`];
    assert.equal(pose.controls.jaw, step / 8);
    assert.equal(pose.controls.seal ?? 0, ['sealed', 'closed_smile'].includes(family) ? 1 : 0);
    assert.equal(pose.controls.smile ?? 0, family === 'closed_smile' ? 1 : 0);
    assert.equal(pose.controls.tongueLift ?? 0, ['tongue_lift', 'tongue_combined'].includes(family) ? 1 : 0);
    assert.equal(pose.controls.tongueRetract ?? 0, ['tongue_retract', 'tongue_combined'].includes(family) ? 1 : 0);
    assert.equal(pose.controls.pucker ?? 0, family === 'rounded' ? 1 : 0);
  }
}
let enamelCrossings = 0;
for (const pose of Object.values(report.poses)) {
  assert.equal(Object.keys(pose.triangle_intersection_pairs).length, 6);
  for (const pair of ['Aster_Bust/UpperDentalArch', 'Aster_Bust/LowerDentalArch', 'Aster_Bust/Tongue', 'LowerDentalArch/Tongue']) {
    assert.equal(pose.triangle_intersection_pairs[pair], 0, `${pair} surfaces intersect.`);
  }
  for (const [pair, count] of Object.entries(pose.triangle_intersection_pairs)) {
    assert.ok(Number.isInteger(count) && count >= 0);
    const classified = Object.entries(pose.crossings_by_material[pair]);
    assert.equal(classified.reduce((sum, [, amount]) => sum + amount, 0), count);
    enamelCrossings += classified.filter(([names]) => names.split('/').includes('Ivory enamel')).reduce((sum, [, amount]) => sum + amount, 0);
  }
}
assert.equal(enamelCrossings, 0, 'An enamel surface intersects another mouth surface.');
assert.equal(report.no_enamel_crossings, true);
assert.equal(report.no_surface_crossings, Object.values(report.poses).every(pose => Object.values(pose.triangle_intersection_pairs).every(count => count === 0)));
assert.equal(report.no_surface_crossings, true, 'Mouth surfaces intersect in a sampled pose.');
console.log('67-pose mouth-surface crossing checks passed for the current asset; clearance and anatomy are not certified.');
