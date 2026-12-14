import { FaceLandmarker, FilesetResolver } from './vendor/face/vision_bundle.js';

const assets = new URL('./vendor/face/', import.meta.url);
let detectorPromise;

async function createDetector() {
  const vision = await FilesetResolver.forVisionTasks(new URL('wasm', assets).href);
  return FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: new URL('face_landmarker.task', assets).href },
    runningMode: 'IMAGE',
    numFaces: 2,
  });
}

export async function detectFace(image) {
  await image.decode();
  detectorPromise ??= createDetector().catch(error => {
    detectorPromise = undefined;
    throw error;
  });
  const detector = await detectorPromise;
  const { faceLandmarks } = detector.detect(image);
  if (faceLandmarks.length !== 1) {
    throw new Error(faceLandmarks.length ? 'Multiple faces detected. Expected exactly one face.' : 'No face detected.');
  }
  return faceLandmarks[0].map(({ x, y, z }) => ({ x, y, z }));
}
