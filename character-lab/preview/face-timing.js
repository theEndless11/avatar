import { prepareCues, sampleArticulationSpeech } from './articulation-speech.js';

export function createFaceTiming(rig, cues) {
  const timeline = prepareCues(cues);
  const neutral = { ...rig.weights };
  return {
    sample(time, active, smile) {
      const pose = active ? { ...neutral, ...sampleArticulationSpeech(timeline, time) } : { ...neutral };
      if (Number.isFinite(smile)) pose.smile = Math.max(0, Math.min(.5, smile)) * (active ? .65 : 1);
      rig.set(pose);
    },
  };
}
