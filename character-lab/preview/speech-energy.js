export function extractSpeechEnergy(channels, sampleRate) {
  if (!channels.length || !Number.isFinite(sampleRate) || sampleRate <= 0 ||
      !channels[0].length || channels.some(channel => channel.length !== channels[0].length)) {
    throw new TypeError('Equal-length audio channels and a positive sample rate are required');
  }
  const hop = Math.max(1, Math.round(sampleRate * .02));
  const frames = [];
  for (let start = 0; start < channels[0].length; start += hop) {
    const end = Math.min(start + hop, channels[0].length);
    let sum = 0;
    for (const channel of channels) for (let index = start; index < end; index++) {
      if (!Number.isFinite(channel[index])) throw new TypeError('Nonfinite audio sample');
      sum += channel[index] ** 2;
    }
    frames.push({ time: (start + end) / (2 * sampleRate), rms: Math.sqrt(sum / ((end - start) * channels.length)) });
  }
  const levels = frames.map(frame => frame.rms).sort((first, second) => first - second);
  const reference = levels[Math.floor((levels.length - 1) * .95)];
  if (reference < .003) return [];
  const smoothed = frames.map((frame, index) => {
    const neighbors = frames.slice(Math.max(0, index - 2), index + 3);
    return neighbors.reduce((sum, neighbor) => sum + neighbor.rms, 0) / neighbors.length;
  });
  const candidates = [];
  for (let index = 1; index < frames.length - 1; index++) {
    const value = smoothed[index];
    const local = smoothed.slice(Math.max(0, index - 12), index + 13);
    if (value > .003 && value >= reference * .3 && value > smoothed[index - 1] &&
        value >= smoothed[index + 1] && value - Math.min(...local) > reference * .12) {
      candidates.push({ time: frames[index].time, strength: Math.min(1, value / reference) });
    }
  }
  const peaks = [];
  for (const candidate of candidates.sort((first, second) => second.strength - first.strength)) {
    if (peaks.every(peak => Math.abs(peak.time - candidate.time) >= .3)) peaks.push(candidate);
  }
  return peaks.sort((first, second) => first.time - second.time);
}
