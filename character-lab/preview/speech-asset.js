import { prepareCues } from './articulation-speech.js';

export function inspectSpeechWav(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const label = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length < 12 || label(0) !== 'RIFF' || label(8) !== 'WAVE' || view.getUint32(4, true) + 8 !== bytes.length) throw new Error('Invalid speech WAV');
  let sampleRate = 0, byteRate = 0, dataSize = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.length) throw new Error('Truncated speech WAV');
    if (label(offset) === 'fmt ') {
      if (size < 16 || view.getUint16(offset + 8, true) !== 1) throw new Error('Expected PCM speech WAV');
      const channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      byteRate = view.getUint32(offset + 16, true);
      const alignment = view.getUint16(offset + 20, true);
      if (!channels || !sampleRate || view.getUint16(offset + 22, true) !== 16 || alignment !== channels * 2 || byteRate !== sampleRate * alignment) throw new Error('Invalid speech PCM layout');
    }
    if (label(offset) === 'data') dataSize = size;
    offset += 8 + size + size % 2;
  }
  if (!sampleRate || !byteRate || !dataSize) throw new Error('Missing speech WAV data');
  return { duration: dataSize / byteRate, sampleRate };
}

export function validateSpeechAsset(sample, bytes, hash) {
  const audio = inspectSpeechWav(bytes);
  const cues = prepareCues(sample.cues);
  if (sample.audio !== 'speech-sample.wav' || !/^[a-f0-9]{64}$/.test(sample.audio_sha256) || sample.audio_sha256 !== hash) throw new Error('Speech cues do not match audio hash');
  if (!Number.isFinite(sample.duration_seconds) || Math.abs(sample.duration_seconds - audio.duration) > .001 || sample.sample_rate !== audio.sampleRate) throw new Error('Speech audio metadata mismatch');
  if (cues.at(-1).time > audio.duration + .05 || cues.at(-1).viseme !== 0) throw new Error('Speech cue timeline exceeds audio or lacks final silence');
  return audio;
}

export async function verifySpeechAudio(sample, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Speech audio unavailable: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  validateSpeechAsset(sample, bytes, hash);
  return hash;
}
