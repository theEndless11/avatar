import { prepareCues } from './articulation-speech.js';
import { preparePerformanceTrack } from './character-performance-track.js';

// A positive brow accent lifts, a negative one knits. The female rig couples
// Smile to cheek lift and Smile/BrowFrown to lid tension after articulation.
const styles = {
  friendly:  { smile: .50, brows: [.26, .40, -.16, .18, .32], pitch: .008 },
  neutral:   { smile: .15, brows: [.14, -.12, .09, .21, -.08], pitch: 0 },
  curious:   { smile: .26, brows: [.42, .24, -.12, .36, .40], pitch: -.024 },
  concerned: { smile: .09, brows: [-.32, -.20, .16, -.38, -.25], pitch: .032 },
};
export const conversationalMoods = Object.freeze(Object.keys(styles));

function addPhraseDynamics(segment, index, style, expressions, gaze) {
  const { start, end, vowels } = segment;
  const length = end - start;
  const count = Math.max(1, Math.round(length / .95));
  const span = length / count;
  const strength = Math.min(1, span / .5);
  expressions.push({ time: start, value: {}, label: 'Cue-timed phrase onset' });
  gaze.push({ time: start, value: [0, 0] });
  let cursor = 0;
  for (let beat = 0; beat < count; beat++) {
    const base = start + beat * span;
    // Prefer a nearby vowel center, leaving room for anticipation and release.
    // Sparse or sustained speech falls back to the phrase rhythm.
    const target = base + .36 * span;
    let peak = target;
    let distance = .13 * span;
    while (cursor < vowels.length && vowels[cursor] < base + span) {
      const time = vowels[cursor++];
      if (Math.abs(time - target) < distance) {
        peak = time;
        distance = Math.abs(time - target);
      }
    }
    const phase = index + beat;
    const brow = strength * style.brows[phase % style.brows.length];
    const smile = strength * style.smile * (brow < 0 ? .32 : [1, .64, .84][phase % 3]);
    const pose = (lift, warmth) => ({
      BrowRaise: Math.max(0, brow * lift),
      BrowFrown: Math.max(0, -brow * lift),
      Smile: smile * warmth,
    });
    // Let the brow lead the cheek, then soften between accents without
    // dropping the smile to rest on every syllable.
    expressions.push(
      { time: peak - .06 * strength, value: pose(1, .52) },
      { time: peak + .13 * strength, value: pose(.46, 1) },
      { time: base + .81 * span, value: pose(0, .58) },
    );
    if (span >= .6 && beat % 2 === 0) {
      const side = (index + beat / 2) % 2 ? -1 : 1;
      const glance = [side * (brow < 0 ? .038 : .062), style.pitch - .04 * brow];
      const arrival = peak - .07;
      const release = Math.min(peak + .27, base + span - .12);
      gaze.push({ time: Math.max(base, arrival - .10), value: [0, 0] },
        { time: arrival, value: glance }, { time: release, value: glance },
        { time: Math.min(end, release + .12), value: [0, 0] });
    }
  }
  expressions.push({ time: end, value: {} });
  gaze.push({ time: end, value: [0, 0] });
}

export function createConversationalPerformanceTrack({ duration, cues, mood = 'friendly' }) {
  if (typeof mood !== 'string' || !conversationalMoods.includes(mood.toLowerCase())) {
    throw new RangeError(`Conversation mood must be one of ${conversationalMoods.join(', ')}`);
  }
  const style = styles[mood.toLowerCase()];
  if (!Number.isFinite(duration) || duration < 0 || duration > 3600) throw new Error('Conversation duration must be within 0..3600 seconds');
  if (!Array.isArray(cues)) throw new Error('Conversation cues must be an array');
  const timeline = cues.length ? prepareCues(cues) : [];
  if (timeline.some(cue => cue.time > duration)) throw new Error('Conversation cues exceed audio duration');
  const segments = [];
  for (let index = 0; index < timeline.length; index++) {
    const cue = timeline[index];
    const end = timeline[index + 1]?.time ?? duration;
    if (cue.viseme === 0 || end <= cue.time) continue;
    const previous = segments.at(-1);
    if (previous && cue.time - previous.end < .18) previous.end = end;
    else segments.push({ start: cue.time, end, vowels: [] });
    if (cue.viseme <= 11) segments.at(-1).vowels.push((cue.time + end) / 2);
  }
  const expressions = [{ time: 0, value: {} }];
  const gaze = [{ time: 0, value: [0, 0] }];
  const head = [{ time: 0, value: [0, 0, 0] }];
  const blinks = [{ time: 0, value: 0 }];
  const blinkStarts = [];
  function addBlink(start) {
    if (start < 1 || start + .24 > duration || blinkStarts.some(previous => Math.abs(start - previous) < 2)) return;
    blinkStarts.push(start);
    for (const [offset, value] of [[0, 0], [.08, 1], [.10, 1], [.24, 0]]) blinks.push({ time: start + offset, value });
  }
  for (const [index, segment] of segments.entries()) {
    const length = segment.end - segment.start;
    const accent = segment.start + length * .42;
    const side = index % 2 === 0 ? 1 : -1;
    addPhraseDynamics(segment, index, style, expressions, gaze);
    if (length >= .9) {
      head.push({ time: segment.start, value: [0, 0, 0] },
        { time: accent - .14, value: [-.012, side * .025, side * .015] },
        { time: accent + .12, value: [.065, side * .025, side * .015], label: 'Authored phrase emphasis, not inferred semantic stress' },
        { time: Math.min(segment.end, accent + .40), value: [-.012, 0, 0] },
        { time: segment.end, value: [0, 0, 0] });
    }
    const pauseEnd = segments[index + 1]?.start ?? duration;
    if (pauseEnd - segment.end >= .28) addBlink(segment.end + .02);
  }
  if (segments.length) for (let start = 3; start + .24 <= duration; start += 4.5) {
    if (!blinkStarts.some(previous => Math.abs(start - previous) < 2.5)) addBlink(start);
  }
  expressions.push({ time: duration, value: {} });
  gaze.push({ time: duration, value: [0, 0] });
  head.push({ time: duration, value: [0, 0, 0] });
  blinks.push({ time: duration, value: 0 });
  return {
    track: preparePerformanceTrack({ duration, expressions, gaze, head, blinks }),
    segments: segments.map(({ start, end }) => Object.freeze({ start, end })),
    method: `Viseme-pause segmentation with authored ${mood.toLowerCase()} gestures; no audio energy, semantic emotion or learned motion inference`,
  };
}
