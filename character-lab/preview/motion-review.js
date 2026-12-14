import { validateSkeleton } from './motion-review-data.js';

const video = document.querySelector('#video');
const canvas = document.querySelector('#skeleton');
const context = canvas.getContext('2d');
const status = document.querySelector('#status');
const angle = document.querySelector('#angle');
let motion = null;
let videoURL = null;
let generation = 0;

document.querySelector('#video-file').addEventListener('change', event => {
  const file = event.target.files[0];
  if (!file) return;
  video.pause();
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoURL = URL.createObjectURL(file);
  video.src = videoURL;
});

document.querySelector('#skeleton-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  const request = ++generation;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error('Skeleton file exceeds 32 MiB');
    const candidate = validateSkeleton(JSON.parse(await file.text()));
    if (request !== generation) return;
    motion = candidate;
    status.textContent = `${motion.joints.length} frames at ${motion.fps} fps. Verify this video belongs to the same run.`;
  } catch (error) {
    if (request !== generation) return;
    motion = null;
    status.textContent = error.message;
  }
});

function draw() {
  context.clearRect(0, 0, 800, 800);
  context.fillStyle = '#d5eaff';
  context.font = '20px system-ui';
  if (motion) {
    const frame = Math.max(0, Math.min(motion.joints.length - 1, Math.floor(video.currentTime * motion.fps)));
    const yaw = Number(angle.value) * Math.PI / 180;
    const scale = 640 / motion.span;
    const points = motion.joints[frame].map(position => {
      const horizontal = position[0] - motion.center[0];
      const depth = position[2] - motion.center[2];
      return [400 + (horizontal * Math.cos(yaw) + depth * Math.sin(yaw)) * scale,
        400 - (position[1] - motion.center[1]) * scale];
    });
    context.lineWidth = 6;
    for (let index = 0; index < points.length; index++) {
      const point = points[index];
      context.strokeStyle = motion.names[index].startsWith('Left') ? '#65d9cd' : '#f8b875';
      if (motion.parents[index] >= 0) {
        const parent = points[motion.parents[index]];
        context.beginPath(); context.moveTo(...parent); context.lineTo(...point); context.stroke();
      }
      context.beginPath(); context.arc(...point, 6, 0, Math.PI * 2); context.fill();
    }
    context.fillText(`Frame ${frame} · ${video.currentTime.toFixed(2)} s`, 20, 35);
    if (video.currentTime * motion.fps >= motion.joints.length) context.fillText('Video exceeds skeleton duration', 20, 65);
  } else context.fillText('Load skeleton.json to inspect motion', 20, 35);
  requestAnimationFrame(draw);
}
draw();
