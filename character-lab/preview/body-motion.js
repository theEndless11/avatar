import * as THREE from './vendor/three.module.js';
import { createGestureOverlay, planSpeechGestures, sampleGestures } from './body-gestures.js';
import { createSpeechArms } from './speech-arms.js';

const smooth = value => {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded * bounded * (3 - 2 * bounded);
};

export function speechWindows(cues) {
  if (!Array.isArray(cues)) throw new TypeError('Speech cues must be an array');
  const ordered = new Map();
  let previous = -1;
  for (const cue of cues) {
    if (!Number.isFinite(cue.time) || cue.time < previous || cue.time < 0 ||
        !Number.isInteger(cue.viseme) || cue.viseme < 0 || cue.viseme > 21) {
      throw new TypeError('Invalid or unordered speech cue');
    }
    ordered.set(cue.time, cue.viseme);
    previous = cue.time;
  }
  const entries = [...ordered];
  const windows = [];
  for (let index = 0; index < entries.length - 1; index++) {
    const [start, viseme] = entries[index];
    if (!viseme) continue;
    const end = entries[index + 1][0];
    const last = windows.at(-1);
    if (last && start - last.end < .3) last.end = end;
    else windows.push({ start, end });
  }
  return windows;
}

export function sampleBodySpeech(windows, time) {
  if (!Number.isFinite(time) || time < 0) return { Idle: 1, Explain: 0 };
  let amount = 0;
  for (const window of windows) {
    const attack = smooth((time - window.start + .25) / .45);
    const release = smooth((window.end + .45 - time) / .45);
    amount = Math.max(amount, attack * release);
  }
  return { Idle: 1 - amount * .85, Explain: amount * .85 };
}

export function createBodyMotion(model, clips, beforeRender = () => {}) {
  const mixer = new THREE.AnimationMixer(model);
  const gestures = createGestureOverlay(model);
  const speechArms = createSpeechArms(model, clips);
  let gestureStrength = 1;
  let gestureWindows = null;
  let gesturePlan = [];
  let speechAccents = null;
  const actions = new Map();
  const imported = new Map();
  const speechFillers = new Map();
  let speechClip = null;
  for (const clip of clips) {
    if (actions.has(clip.name) || !Number.isFinite(clip.duration) || clip.duration <= 0) {
      throw new Error('Motion clips need unique names and positive duration');
    }
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    actions.set(clip.name, action);
  }
  if (!actions.has('Idle') || !actions.has('Explain')) throw new Error('Idle and Explain clips required');
  let weights = Object.fromEntries([...actions.keys()].map(name => [name, name === 'Idle' ? 1 : 0]));
  let transition = null;
  let time = 0;
  let selected = 'Idle';

  function render(nextWeights, sampleTime, capturedSpeech = false) {
    beforeRender();
    gestures.restore();
    speechArms.restore();
    const total = Object.values(nextWeights).reduce((sum, value) => sum + value, 0);
    if (!(total > 0) || !Number.isFinite(sampleTime) || Object.entries(nextWeights).some(([name, value]) =>
      !actions.has(name) || !Number.isFinite(value) || value < 0)) throw new Error('Invalid motion sample');
    weights = {};
    for (const [name, action] of actions) {
      weights[name] = (nextWeights[name] ?? 0) / total;
      action.enabled = true;
      action.setEffectiveWeight(weights[name]);
      action.time = imported.has(name) ? Math.max(0, Math.min(sampleTime - (capturedSpeech ? 0 : imported.get(name)), action.getClip().duration))
        : ((sampleTime % action.getClip().duration) + action.getClip().duration) % action.getClip().duration;
    }
    for (const [name, action] of speechFillers) {
      action.enabled = capturedSpeech && name === speechClip;
      action.setEffectiveWeight(action.enabled ? weights[name] ?? 0 : 0);
      action.time = sampleTime % action.getClip().duration;
    }
    mixer.update(0);
    model.updateMatrixWorld(true);
  }

  function select(name, immediate = false) {
    if (!actions.has(name)) throw new Error(`Unknown motion: ${name}`);
    selected = name;
    if (imported.has(name)) imported.set(name, time);
    transition = { from: { ...weights }, elapsed: 0, name };
    if (immediate) {
      transition = null;
      render({ [name]: 1 }, time);
    }
  }

  function update(delta) {
    if (!Number.isFinite(delta) || delta < 0) return;
    time += delta;
    if (transition) {
      transition.elapsed += delta;
      const amount = smooth(transition.elapsed / .35);
      const next = {};
      for (const name of actions.keys()) next[name] = transition.from[name] * (1 - amount) + (name === transition.name ? amount : 0);
      render(next, time);
      if (amount === 1) transition = null;
    } else render(weights, time);
  }

  render(weights, time);
  return {
    mixer, select, update,
    addClip(clip) {
      if (!clip.isAnimationClip && !(clip instanceof THREE.AnimationClip)) throw new TypeError('Expected an animation clip');
      if (!clip.name || actions.has(clip.name) || !Number.isFinite(clip.duration) || clip.duration <= 0 || !clip.validate()) {
        throw new Error('Invalid or duplicate motion clip');
      }
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      action.setEffectiveWeight(0);
      actions.set(clip.name, action);
      imported.set(clip.name, time);
      weights[clip.name] = 0;
      if (transition) transition.from[clip.name] = 0;
    },
    get weights() { return { ...weights }; },
    get selected() { return selected; },
    get speechClip() { return speechClip; },
    setSpeechClip(name) {
      if (name !== null && !imported.has(name)) throw new Error('Speech motion must be an imported clip or null');
      if (name !== null && !speechFillers.has(name)) {
        const driven = new Set(actions.get(name).getClip().tracks.map(track => track.name));
        const idle = actions.get('Idle').getClip();
        const missing = idle.tracks.filter(track => !driven.has(track.name));
        if (missing.length) {
          const filler = mixer.clipAction(new THREE.AnimationClip(`Speech support: ${name}`, idle.duration, missing)).play();
          filler.paused = true;
          filler.enabled = false;
          speechFillers.set(name, filler);
        }
      }
      speechClip = name;
    },
    get speechGestures() { return gesturePlan.map(event => ({ ...event })); },
    setSpeechAccents(accents) {
      planSpeechGestures([], accents);
      speechAccents = accents === null ? null : accents.map(accent => ({ ...accent }));
      gestureWindows = null;
    },
    setGestureStrength(value) {
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Gesture strength must be 0–1');
      gestureStrength = value;
    },
    sampleSpeech(windows, audioTime) {
      if (speechClip) {
        const clock = Number.isFinite(audioTime) ? Math.max(0, audioTime) : 0;
        const duration = actions.get(speechClip).getClip().duration;
        const start = windows[0]?.start ?? Infinity;
        const end = Math.min(windows.at(-1)?.end ?? 0, duration);
        let amount = smooth((clock - start + .25) / .65) * smooth((end - clock) / .65) * gestureStrength;
        for (let index = 1; index < windows.length; index++) {
          const previousEnd = windows[index - 1].end;
          const nextStart = windows[index].start;
          if (nextStart - previousEnd > 1.1) {
            amount *= 1 - smooth((clock - previousEnd - .25) / .55) * smooth((nextStart - clock - .15) / .4);
          }
        }
        transition = null;
        gesturePlan = [];
        gestureWindows = null;
        render({ Idle: 1 - amount, [speechClip]: amount }, clock, true);
        return;
      }
      if (gestureWindows !== windows) {
        gesturePlan = planSpeechGestures(windows, speechAccents);
        gestureWindows = windows;
      }
      transition = null;
      render(sampleBodySpeech(windows, audioTime), Number.isFinite(audioTime) ? Math.max(0, audioTime) : 0);
      speechArms.apply(gesturePlan, audioTime, gestureStrength);
      gestures.apply(sampleGestures(gesturePlan, audioTime, gestureStrength));
      model.updateMatrixWorld(true);
    },
    restart() { time = 0; select(selected, true); },
  };
}
