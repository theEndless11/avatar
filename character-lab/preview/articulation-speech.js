const poseKeys = ['jaw', 'seal', 'pucker', 'stretch', 'tongueLift', 'tongueRetract'];
const poses = [
  [0,1,0,0], [.48,0,0,.15], [.65,0,0,0], [.45,0,.45,0],
  [.35,0,0,.3], [.25,0,.15,0], [.18,0,0,.6], [.14,0,.8,0],
  [.35,0,.65,0], [.5,0,.3,0], [.35,0,.3,.15], [.45,0,0,.35],
  [.28,0,0,0], [.22,0,.3,0], [.22,0,0,.1], [.12,0,0,.3],
  [.18,0,.35,0], [.16,0,0,.15], [.08,.3,0,.15], [.16,0,0,.15],
  [.25,0,0,0], [.1,1,0,0]
];
const tonguePoses = { 13: [.25,.45], 14: [.85,0], 15: [.35,.1], 16: [.4,.25], 19: [.75,0], 20: [0,.65] };
for (const [index, pose] of poses.entries()) pose.push(...(tonguePoses[index] ?? [0,0]));

export function transitionStart(cues, index) {
  const cue = cues[index];
  const gap = cue.time - (cues[index - 1]?.time ?? 0);
  return cue.time - Math.min(.055, gap / 2);
}

export function prepareCues(cues) {
  if (!Array.isArray(cues) || !cues.length) throw new Error('Speech cues are missing.');
  const timeline = [];
  for (const cue of cues) {
    if (!Number.isFinite(cue.time) || cue.time < 0 || !Number.isInteger(cue.viseme) || !poses[cue.viseme]) throw new Error('Invalid speech cue.');
    if (timeline.length && cue.time < timeline.at(-1).time) throw new Error('Speech cues must be ordered.');
    if (timeline.at(-1)?.time === cue.time) timeline.pop();
    timeline.push({ time: cue.time, viseme: cue.viseme });
  }
  return timeline;
}

export function sampleArticulationSpeech(cues, time) {
  let index = -1;
  if (Number.isFinite(time) && time >= 0) for (let cursor = 0; cursor < cues.length && transitionStart(cues, cursor) <= time; cursor++) index = cursor;
  const cue = cues[index];
  const current = poses[cue?.viseme ?? 0];
  const previous = poses[cues[index - 1]?.viseme ?? 0];
  const start = cue ? transitionStart(cues, index) : 0;
  const duration = cue ? cue.time - start : 0;
  const amount = cue && duration > 0 ? Math.max(0, Math.min(1, (time - start) / duration)) : 1;
  const blend = amount * amount * (3 - 2 * amount);
  return Object.fromEntries(poseKeys.map((key, offset) => [key, previous[offset] * (1 - blend) + current[offset] * blend]));
}

export function createArticulationSpeechPlayer(rig, audio, cues, state, onStart = () => {}) {
  const timeline = prepareCues(cues);
  let saved = null;
  function update() {
    if (saved) rig.set({ ...saved, ...sampleArticulationSpeech(timeline, audio.currentTime) });
  }
  function stop() {
    const restore = saved;
    saved = null;
    audio.pause();
    audio.currentTime = 0;
    if (restore) rig.set(restore);
    state.textContent = 'Stopped; manual controls restored.';
  }
  audio.addEventListener('play', () => {
    onStart();
    saved ??= { ...rig.weights };
    update();
    state.textContent = 'Experimental playback; approximate visemes, not approved speech.';
  });
  audio.addEventListener('pause', () => { if (saved) state.textContent = 'Paused; seeking previews the matching pose.'; });
  audio.addEventListener('seeking', update);
  audio.addEventListener('seeked', update);
  audio.addEventListener('ended', stop);
  audio.addEventListener('error', () => { stop(); state.textContent = 'Audio failed to load.'; });
  return { stop, update, get active() { return saved !== null; } };
}
