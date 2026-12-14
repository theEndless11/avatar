const expressionNames = ['Smile', 'BrowRaise', 'BrowFrown'];
const gazeLimits = [.12, .10];
const headLimits = [.15, .20, .10];
const preparedTracks = new WeakSet();
const blinkStart = 2;
const blinkPeriod = 3.6;
const blinkClose = .10;
const blinkLength = .28;

function record(value, keys, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError(`${name} must be a plain object`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (!keys.includes(key)) throw new TypeError(`${name} has an unknown field: ${String(key)}`);
    if (!Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')) {
      throw new TypeError(`${name} must contain data properties`);
    }
  }
}

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return value;
}

function bounded(value, minimum, maximum, name) {
  finite(value, name);
  if (value < minimum || value > maximum) {
    throw new RangeError(`${name} must be within [${minimum}, ${maximum}]`);
  }
  return value;
}

function expression(value) {
  record(value, expressionNames, 'expression');
  return Object.freeze(Object.fromEntries(expressionNames.map(name => [
    name, Object.hasOwn(value, name) ? bounded(value[name], 0, 1, name) : 0,
  ])));
}

function angles(value, limits, name) {
  if (!Array.isArray(value) || value.length !== limits.length) {
    throw new TypeError(`${name} must contain ${limits.length} angles in radians`);
  }
  return Object.freeze(limits.map((limit, index) => bounded(value[index], -limit, limit, `${name}[${index}]`)));
}

function keyframes(input, duration, convert, name) {
  if (input === undefined) return Object.freeze([]);
  if (!Array.isArray(input)) throw new TypeError(`${name} must be an array`);
  const byTime = new Map();
  for (const frame of input) {
    record(frame, ['time', 'value', 'label'], `${name} keyframe`);
    const time = bounded(frame.time, 0, duration, `${name} time`);
    const value = convert(frame.value);
    if (Object.hasOwn(frame, 'label') && (typeof frame.label !== 'string' || !frame.label.trim())) {
      throw new TypeError('Keyframe label must be a nonempty string');
    }
    byTime.set(time, Object.freeze({ time, value, ...(Object.hasOwn(frame, 'label') ? { label: frame.label } : {}) }));
  }
  return Object.freeze([...byTime.values()].sort((left, right) => left.time - right.time));
}

export function preparePerformanceTrack(options) {
  record(options, ['duration', 'expressions', 'gaze', 'head', 'blinks'], 'track');
  const duration = bounded(options.duration, 0, Number.MAX_VALUE, 'duration');
  const expressions = keyframes(options.expressions, duration, expression, 'expressions');
  const gaze = keyframes(options.gaze, duration, value => angles(value, gazeLimits, 'gaze'), 'gaze');
  const head = keyframes(options.head, duration, value => angles(value, headLimits, 'head'), 'head');
  const blinks = options.blinks === undefined ? undefined
    : keyframes(options.blinks, duration, value => bounded(value, 0, 1, 'blink'), 'blinks');
  const metadata = Object.freeze({
    source: 'authored-keyframes',
    audioInferred: false,
    labels: Object.freeze(['expressions', 'gaze', 'head', 'blinks'].flatMap(channel => ({ expressions, gaze, head, blinks: blinks ?? [] })[channel]
      .filter(frame => frame.label !== undefined)
      .map(frame => Object.freeze({ channel, time: frame.time, label: frame.label })))),
  });
  const track = Object.freeze({ duration, expressions, gaze, head, ...(blinks === undefined ? {} : { blinks }), metadata });
  preparedTracks.add(track);
  return track;
}

function smoothstep(amount) {
  return amount * amount * (3 - 2 * amount);
}

function sampleFrames(frames, time, neutral, names) {
  if (!frames.length) return neutral;
  let left = frames[0];
  let right = left;
  if (time >= frames[frames.length - 1].time) {
    left = right = frames[frames.length - 1];
  } else if (time > left.time) {
    let low = 1;
    let high = frames.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (frames[middle].time < time) low = middle + 1;
      else high = middle;
    }
    left = frames[low - 1];
    right = frames[low];
  }
  const amount = left === right ? 0 : smoothstep((time - left.time) / (right.time - left.time));
  if (names === undefined) return left.value * (1 - amount) + right.value * amount;
  for (const name of names) neutral[name] = left.value[name] * (1 - amount) + right.value[name] * amount;
  return neutral;
}

function sampleBlink(duration, time) {
  if (time < blinkStart) return 0;
  const start = blinkStart + Math.floor((time - blinkStart) / blinkPeriod) * blinkPeriod;
  if (start + blinkLength > duration) return 0;
  const elapsed = time - start;
  if (elapsed < 0 || elapsed >= blinkLength) return 0;
  return elapsed <= blinkClose
    ? smoothstep(elapsed / blinkClose)
    : 1 - smoothstep((elapsed - blinkClose) / (blinkLength - blinkClose));
}

export function samplePerformanceTrack(track, time) {
  if (!preparedTracks.has(track)) throw new TypeError('track must be returned by preparePerformanceTrack');
  finite(time, 'time');
  const clampedTime = Math.max(0, Math.min(track.duration, time));
  return {
    expression: sampleFrames(track.expressions, clampedTime, { Smile: 0, BrowRaise: 0, BrowFrown: 0 }, expressionNames),
    blink: track.blinks === undefined ? sampleBlink(track.duration, clampedTime)
      : sampleFrames(track.blinks, clampedTime, 0),
    gaze: sampleFrames(track.gaze, clampedTime, [0, 0], [0, 1]),
    head: sampleFrames(track.head, clampedTime, [0, 0, 0], [0, 1, 2]),
  };
}

export function createDemoPerformanceTrack(duration) {
  bounded(duration, 0, Number.MAX_VALUE, 'duration');
  const beats = [
    { fraction: 0, label: 'Authored neutral opening', value: {}, gaze: [0, 0], head: [0, 0, 0] },
    { fraction: .22, label: 'Authored friendly emphasis', value: { Smile: .35, BrowRaise: .08 }, gaze: [.04, .01], head: [-.025, .035, .015] },
    { fraction: .48, label: 'Authored curious emphasis', value: { Smile: .12, BrowRaise: .32 }, gaze: [-.07, .035], head: [.04, -.06, -.045] },
    { fraction: .72, label: 'Authored friendly return', value: { Smile: .28, BrowRaise: .12 }, gaze: [.025, -.02], head: [-.035, .025, .02] },
    { fraction: 1, label: 'Authored neutral ending', value: {}, gaze: [0, 0], head: [0, 0, 0] },
  ];
  return preparePerformanceTrack({
    duration,
    expressions: beats.map(beat => ({ time: duration * beat.fraction, value: beat.value, label: beat.label })),
    gaze: beats.map(beat => ({ time: duration * beat.fraction, value: beat.gaze })),
    head: beats.map(beat => ({ time: duration * beat.fraction, value: beat.head })),
  });
}
