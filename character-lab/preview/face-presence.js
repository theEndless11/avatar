import * as THREE from './vendor/three.module.js';
import { blinkEnvelope, createArticulationBlink } from './articulation-blink.js';

export const expressionPresets = {
  neutral: { smile: 0 }, warm: { smile: .25 }, bright: { smile: .5, BrowRaise: .15 },
  curious: { smile: .05, BrowRaise: .65 }, thoughtful: { smile: 0, BrowInnerUp: .7 },
  focused: { smile: 0, BrowLower: .65 }
};
const smooth = value => {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded * bounded * (3 - 2 * bounded);
};

export function createExpressionTimeline() {
  const channels = ['smile', 'BrowRaise', 'BrowInnerUp', 'BrowLower'];
  const timing = { smile: [0, .65], BrowRaise: [0, .32], BrowInnerUp: [.04, .5], BrowLower: [.02, .42] };
  const neutral = Object.fromEntries(channels.map(name => [name, 0]));
  let events = [];
  function sample(time) {
    if (!Number.isFinite(time) || time < 0) return { ...neutral };
    const event = events.findLast(event => event.time <= time);
    if (!event) return { ...neutral };
    return Object.fromEntries(channels.map(name => {
      const [delay, duration] = timing[name];
      const amount = event.duration ? smooth((time - event.time - delay) / duration) : 1;
      return [name, event.from[name] * (1 - amount) + (event.target[name] ?? 0) * amount];
    }));
  }
  function select(name, time, immediate = false) {
    if (!Object.hasOwn(expressionPresets, name) || !Number.isFinite(time) || time < 0) throw new TypeError('Invalid expression selection');
    const from = sample(time);
    events = events.filter(event => event.time < time);
    events.push({ time, from, target: { ...expressionPresets[name] }, duration: immediate ? 0 : .65 });
  }
  return {
    sample, select,
    reset(name = 'neutral') {
      if (!Object.hasOwn(expressionPresets, name)) throw new TypeError('Unknown expression');
      events = [];
      select(name, 0, true);
    }
  };
}

export function samplePresence(time, enabled = true) {
  if (!enabled || !Number.isFinite(time) || time < 0) return { blink: 0, yaw: 0, pitch: 0 };
  const phase = time % 9.7;
  const blink = Math.max(blinkEnvelope(phase - 2.4), blinkEnvelope(phase - 6.8));
  const glance = smooth((phase - 5.9) / .22) * (1 - smooth((phase - 7.1) / .4));
  const direction = Math.floor(time / 9.7) % 2 ? -1 : 1;
  return { blink, yaw: direction * glance * .045, pitch: -glance * .012 };
}

export function createFacePresence(model) {
  const blink = createArticulationBlink(model);
  const eyes = ['Eye_L', 'Eye_R'].map(name => {
    const object = model.getObjectByName(name);
    if (!object) throw new Error(`Missing eye: ${name}`);
    return { object, rest: object.quaternion.clone() };
  });
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const browMeshes = [];
  model.traverse(object => {
    if (object.morphTargetDictionary?.BrowRaise !== undefined) browMeshes.push(object);
  });
  return {
    sample(time, enabled, expression = 'neutral') {
      const pose = samplePresence(time, enabled);
      const preset = typeof expression === 'string' ? expressionPresets[expression] ?? expressionPresets.neutral : expression;
      for (const mesh of browMeshes) for (const name of ['BrowRaise', 'BrowInnerUp', 'BrowLower']) {
        const index = mesh.morphTargetDictionary[name];
        if (index !== undefined) mesh.morphTargetInfluences[index] = Number.isFinite(preset?.[name]) ? Math.max(0, Math.min(1, preset[name])) : 0;
      }
      blink.set(pose.blink);
      rotation.setFromEuler(euler.set(pose.pitch, pose.yaw, 0));
      for (const eye of eyes) eye.object.quaternion.copy(eye.rest).multiply(rotation);
      return pose;
    }
  };
}
