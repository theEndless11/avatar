import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseBVH, retargetUpperBody, encodeMotionGLB, createMotionSkeleton } from './preview/bvh-retarget.js';
import { captureMotionRig, importMotionGLB } from './preview/motion-import.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const [sourceArg, mappingArg, outputArg] = process.argv.slice(2);
if (!sourceArg || !mappingArg || !outputArg) throw new Error('Usage: node retarget_bvh.mjs source.bvh mapping.json output.glb');
const sourcePath = path.resolve(sourceArg);
const mappingPath = path.resolve(mappingArg);
const outputPath = path.resolve(outputArg);
const targetPath = path.join(root, 'output/combined-lab/combined-lab.glb');
if ([sourcePath, mappingPath, targetPath].includes(outputPath) || fs.existsSync(outputPath) || fs.existsSync(`${outputPath}.json`)) throw new Error('Output must be a new file, not a source asset');
const source = fs.readFileSync(sourcePath);
const mappingBytes = fs.readFileSync(mappingPath);
const mapping = JSON.parse(mappingBytes);
const target = fs.readFileSync(targetPath);
const gltf = JSON.parse(target.subarray(20, 20 + target.readUInt32LE(12)));
const started = performance.now();
const motion = retargetUpperBody(parseBVH(source.toString('utf8')), gltf, mapping);
const encoded = encodeMotionGLB(gltf, motion, `Experimental ${mapping.fullBody ? 'in-place whole-body' : 'upper-body'}: ${path.basename(sourcePath, '.bvh')}`);
importMotionGLB(encoded, captureMotionRig(createMotionSkeleton(gltf).root), 'Validation');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const report = {
  source: path.basename(sourcePath), sourceSha256: hash(source), targetSha256: hash(target), mappingSha256: hash(mappingBytes),
  outputSha256: hash(new Uint8Array(encoded)), sourceFrames: motion.sourceFrames,
  outputFrames: motion.times.length, durationSeconds: motion.times.at(-1), bytes: encoded.byteLength,
  processingMilliseconds: performance.now() - started, translationPolicy: motion.translationPolicy,
  directionAlignment: motion.directionAlignment,
  fullBody: Boolean(mapping.fullBody), inheritedRestAlignment: mapping.inheritRestAlignment ?? {},
  sourceRestFrame: motion.sourceRestFrame, firstMotionFrame: motion.firstMotionFrame, lastMotionFrame: motion.lastMotionFrame,
  filter: { smoothingSeconds: mapping.smoothingSeconds ?? 0, maximumAngularSpeedDegrees: mapping.maximumAngularSpeedDegrees ?? 720 },
  reviewStatus: 'Experimental; visual review required before use in conversation',
  severeCorrections: motion.tracks.filter(track => track.maximumCorrectionRadians > Math.PI / 6 ||
    track.limitedFrames > motion.times.length * .25).map(track => track.target),
  tracks: motion.tracks.map(track => ({ target: track.target, maximumStepDegrees: track.maximumStepRadians * 180 / Math.PI,
    maximumRawStepDegrees: track.maximumRawStepRadians * 180 / Math.PI,
    maximumRawSpeedDegreesPerSecond: track.maximumRawSpeedRadians * 180 / Math.PI,
    maximumRawSpeedFrame: track.maximumRawSpeedFrame,
    limitedFrames: track.limitedFrames, maximumCorrectionDegrees: track.maximumCorrectionRadians * 180 / Math.PI })),
  limitations: ['Experimental world-rotation delta transfer; no anatomical or collision correction',
    'Optional rest-direction alignment does not solve twist, anatomical limits or contacts',
    mapping.fullBody ? 'Pelvis and leg rotations included; root travel discarded; not contact-correct locomotion' : 'Not a complete dance, locomotion or conversational clip; source pelvis and legs discarded',
    'No fingers, facial expression, root motion, foot-contact solver or trained model'],
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, new Uint8Array(encoded), { flag: 'wx' });
fs.writeFileSync(`${outputPath}.json`, JSON.stringify(report, null, 2), { flag: 'wx' });
console.log(JSON.stringify(report, null, 2));
