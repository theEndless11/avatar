import fs from 'node:fs';
import crypto from 'node:crypto';
import { extractSpeechEnergy } from './preview/speech-energy.js';

const source = new URL('./output/speech-sample.wav', import.meta.url);
const bytes = fs.readFileSync(source);
if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Expected RIFF WAV');
let format, data;
for (let offset = 12; offset + 8 <= bytes.length;) {
  const size = bytes.readUInt32LE(offset + 4);
  if (offset + 8 + size > bytes.length) throw new Error('Truncated WAV chunk');
  const name = bytes.toString('ascii', offset, offset + 4);
  if (name === 'fmt ') format = bytes.subarray(offset + 8, offset + 8 + size);
  if (name === 'data') data = bytes.subarray(offset + 8, offset + 8 + size);
  offset += 8 + size + size % 2;
}
if (!format || format.length < 16 || !data || format.readUInt16LE(0) !== 1 || format.readUInt16LE(14) !== 16) {
  throw new Error('Expected 16-bit PCM WAV');
}
const count = format.readUInt16LE(2);
const sampleRate = format.readUInt32LE(4);
if (!count || !sampleRate || data.length % (count * 2) || format.readUInt16LE(12) !== count * 2) throw new Error('Invalid PCM layout');
const channels = Array.from({ length: count }, (_, channel) => Float32Array.from(
  { length: data.length / (count * 2) }, (_, index) => data.readInt16LE((index * count + channel) * 2) / 32768));
const report = {
  audio: 'speech-sample.wav', sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  duration: channels[0].length / sampleRate, method: '20ms-rms-local-peaks',
  peaks: extractSpeechEnergy(channels, sampleRate)
};
fs.writeFileSync(new URL('./output/speech-energy.json', import.meta.url), JSON.stringify(report, null, 2));
console.log(`Measured ${report.peaks.length} local loudness peaks in ${report.duration.toFixed(2)} seconds.`);
