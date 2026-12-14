import { prepareCues, sampleArticulationSpeech } from './female-articulation-speech.js';
import { transitionStart } from './articulation-speech.js';

const clamp = x => Math.max(0, Math.min(1, x));
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const step = .01;

export function createVoiceTrack(pcm, rate, timing = null) {
  if (!Number.isFinite(rate) || rate < 8000 || !pcm?.length || pcm.length > 180 * rate)
    throw new Error('Choose a voice clip up to three minutes at 8 kHz or higher.');
  const duration = pcm.length / rate;
  const exact = timing ? prepareCues(timing) : null;
  if (exact && exact.at(-1).time > duration + .001) throw new Error('Timing exceeds this recording.');
  const count = Math.ceil(duration / step);
  const energy = new Float32Array(count), bright = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const start = Math.max(0, Math.round((i - 1) * rate * step));
    const end = Math.min(pcm.length, Math.round((i + 2) * rate * step));
    let sum = 0, diff = 0;
    for (let j = start; j < end; j++) {
      const s = pcm[j];
      sum += s*s;
      diff += (s - pcm[Math.max(0,j-1)]) ** 2;
    }
    energy[i] = Math.sqrt(sum / (end-start));
    bright[i] = clamp((Math.sqrt(diff / (sum + 1e-8)) * rate / 24000 - .13) * 2);
  }
  const sorted = energy.slice().sort();
  const top = Math.max(.015, sorted[Math.floor(.96 * count)]);
  const floor = Math.max(.002, Math.min(.12*top, 1.5*sorted[Math.floor(.1 * count)]));
  const activity = [{time:0, viseme:0}];
  let last = -1;
  const beats = [];
  for (let i = 0; i < count; i++) {
    energy[i] = Math.sqrt(clamp((energy[i]-floor) / (top-floor)));
    if (energy[i] > .17) {
      if (last < 0 || i-last > 10) activity.push({time:i*step, viseme:1});
      last = i;
    } else if (last >= 0 && i-last === 10) activity.push({time:(last+3)*step, viseme:0});
  }
  for (let i = 0; i < count; i++) {
    const strength = energy[i] - .53*(energy[i-14] || 0);
    if (strength < .49 || energy[i] < (energy[i+1] || 0)) continue;
    const previous = beats.at(-1);
    if (previous && i*step - previous.time < .57) {
      if (previous.strength < strength && i*step - previous.time < .18)
        Object.assign(previous, {time:i*step, strength});
    } else beats.push({time:i*step, strength});
  }
  function at(data, time) {
    const frame = Math.min(count-1, Math.max(0, time/step));
    const i = Math.floor(frame);
    return data[i] + ((data[i+1] ?? data[i])-data[i])*(frame-i);
  }
  function sample(time) {
    const t = Math.min(duration,Math.max(0,time));
    const level = at(energy,t);
    const edge = at(bright,t+.025);
    const open = .24*at(energy,t-.01) + .46*at(energy,t+.025) + .30*at(energy,t+.05);
    // Use an acoustic approximation only when no timed mouth shapes are supplied.
    let pose;
    if (exact) {
      let lo=0, hi=exact.length;
      while (lo<hi) {
        const mid=(lo+hi)>>1;
        if (transitionStart(exact,mid) <= t) lo=mid+1; else hi=mid;
      }
      pose=sampleArticulationSpeech(exact.slice(Math.max(0,lo-2),lo),t);
    } else {
      pose={jaw:.52*open*(1-.68*edge), seal:1-smooth(open/.21), pucker:.15*open*(1-edge),
        stretch:.34*open*edge, tongueLift:0,tongueRetract:0,lowerLipRoll:0};
    }
    let accent=0, left=0, right=0;
    for (let i=0; i<beats.length; i++) {
      const dt=t-beats[i].time;
      if (dt<-.62) break;
      if (dt>.85) continue;
      const strength=beats[i].strength;
      accent=Math.max(accent,strength*smooth(1+dt/.14)*smooth(1-dt/.23));
      // Start before the syllable and let the elbow settle across short gaps.
      // The acoustic accent stays sharp for the face and head.
      const gap=(beats[i+1]?.time??duration)-beats[i].time;
      const attack=.52-.06*strength;
      const release=Math.max(.57,Math.min(.79,gap*.86));
      const lift=.82*strength*smooth(1+(dt+.025)/attack)*smooth(1-(dt+.025)/release)
        *smooth(t/.44)*smooth((duration-t)/.52);
      if (i%5===1 || i%5===4) left=Math.max(left,lift);
      else right=Math.max(right,lift);
    }
    return {pose,energy:level,accent,left,right};
  }
  return {duration, cues:exact || prepareCues(activity), beats, sample, timed:Boolean(exact)};
}
