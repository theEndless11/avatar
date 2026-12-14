import { sampleArticulationSpeech as sampleBase, transitionStart } from './articulation-speech.js';
export { prepareCues } from './articulation-speech.js';

export function sampleArticulationSpeech(cues, time) {
  const pose = sampleBase(cues, time);
  let index = -1;
  if (Number.isFinite(time) && time >= 0) {
    for (let cursor = 0; cursor < cues.length && transitionStart(cues, cursor) <= time; cursor++) index = cursor;
  }
  const cue = cues[index];
  const start = cue ? transitionStart(cues, index) : 0;
  const duration = cue ? cue.time - start : 0;
  const amount = cue && duration > 0 ? Math.max(0, Math.min(1, (time - start) / duration)) : 1;
  const blend = amount * amount * (3 - 2 * amount);
  const previous = cues[index - 1]?.viseme === 18 ? 1 : 0;
  const current = cue?.viseme === 18 ? 1 : 0;
  return { ...pose, lowerLipRoll: previous * (1 - blend) + current * blend };
}
