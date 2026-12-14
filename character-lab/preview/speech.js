export const speechKeys = ['jawOpen', 'mouthClose', 'mouthRound', 'mouthWide'];

const poses = [
  [0,0,0,0], [.48,0,0,.15], [.65,0,0,0], [.45,0,.45,0],
  [.35,0,0,.3], [.25,0,.15,0], [.18,0,0,.6], [.14,0,.8,0],
  [.35,0,.65,0], [.5,0,.3,0], [.35,0,.3,.15], [.45,0,0,.35],
  [.28,0,0,0], [.22,0,.3,0], [.22,0,0,.1], [.12,0,0,.3],
  [.18,0,.35,0], [.16,0,0,.15], [.08,.3,0,.15], [.16,0,0,.15],
  [.25,0,0,0], [0,1,0,0]
];

export function sampleSpeech(cues, time) {
  let index = -1;
  for (let cursor = 0; cursor < cues.length && cues[cursor].time <= time; cursor++) index = cursor;
  if (index < 0) return Object.fromEntries(speechKeys.map(key => [key, 0]));
  const cue = cues[index];
  const previous = poses[cues[index - 1]?.viseme ?? 0];
  const current = poses[cue.viseme] ?? poses[0];
  const duration = Math.min(.055, ((cues[index + 1]?.time ?? cue.time + .1) - cue.time) / 2);
  const progress = Math.min(1, Math.max(0, (time - cue.time) / Math.max(.001, duration)));
  const blend = progress * progress * (3 - 2 * progress);
  return Object.fromEntries(speechKeys.map((key, offset) => [key, previous[offset] + (current[offset] - previous[offset]) * blend]));
}

export async function createSpeechPlayer(rig, audio, transcript, state) {
  const response = await fetch('../output/speech-sample.json');
  if (!response.ok) throw new Error('Speech timings could not load.');
  const sample = await response.json();
  const { verifySpeechAudio } = await import('./speech-asset.js');
  await verifySpeechAudio(sample, audio.currentSrc || audio.src);
  transcript.textContent = sample.text;
  let active = false;
  let saved;
  function stop() {
    audio.pause();
    audio.currentTime = 0;
    if (active) Object.assign(rig.weights, saved);
    active = false;
    state.textContent = 'Stopped. Manual face controls are available.';
  }
  audio.addEventListener('play', () => {
    if (!active) saved = Object.fromEntries(speechKeys.map(key => [key, rig.weights[key]]));
    active = true;
    state.textContent = 'Playing synchronized speech sample.';
  });
  audio.addEventListener('pause', () => { if (active) state.textContent = 'Paused. Press play to resume.'; });
  audio.addEventListener('ended', stop);
  audio.addEventListener('error', () => { stop(); state.textContent = 'Audio failed to load. Reload the preview to retry.'; });
  return { stop, update() { if (active) Object.assign(rig.weights, sampleSpeech(sample.cues, audio.currentTime)); } };
}
