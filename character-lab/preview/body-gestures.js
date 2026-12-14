import * as THREE from './vendor/three.module.js';

const smooth = value => {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded ** 3 * (bounded * (bounded * 6 - 15) + 10);
};

export function planSpeechGestures(windows, accents = null) {
  if (accents !== null && (!Array.isArray(accents) || accents.some(accent =>
    !Number.isFinite(accent.time) || accent.time < 0 || !Number.isFinite(accent.strength) || accent.strength < 0 || accent.strength > 1))) {
    throw new TypeError('Invalid speech accents');
  }
  if (!Array.isArray(windows)) throw new TypeError('Invalid gesture speech windows');
  const candidates = [];
  const nods = [];
  let previousEnd = 0;
  for (const window of windows) {
    if (!window || !Number.isFinite(window.start) || !Number.isFinite(window.end) || window.start < previousEnd || window.end <= window.start) {
      throw new TypeError('Invalid gesture speech window');
    }
    previousEnd = window.end;
    if (accents !== null) {
      candidates.push(...accents.filter(accent => accent.time >= window.start + .15 && accent.time < window.end - .1));
    } else {
      for (let peak = window.start + .45; peak < window.end - .15; peak += 2.3) candidates.push({ time: peak, strength: 1 });
    }
    const peak = window.end - .12;
    if (window.end - window.start > .6 && (!nods.length || peak - nods[nods.length - 1].peak >= 1.5)) {
      nods.push({ kind: 'nod', peak });
    }
  }
  const selected = [];
  for (const accent of candidates.sort((first, second) => second.strength - first.strength || first.time - second.time)) {
    if (selected.every(previous => Math.abs(previous.time - accent.time) >= 1.5)) selected.push(accent);
  }
  selected.sort((first, second) => first.time - second.time);
  const events = selected.map((accent, sequence) => ({
    kind: ['beat', 'present', 'beat', 'offer'][sequence % 4],
    side: ['r', 'l', 'l', 'r'][sequence % 4],
    peak: accent.time, amplitude: .4 + accent.strength * .6
  }));
  return [...events, ...nods].sort((first, second) => first.peak - second.peak);
}

export function sampleGestures(events, time, strength = 1) {
  const pose = {};
  if (!Number.isFinite(time) || time < 0 || !Number.isFinite(strength)) return pose;
  const scale = Math.max(0, Math.min(1, strength));
  const add = (name, axis, value) => {
    pose[name] ??= [0, 0, 0];
    pose[name][axis] = Math.max(-.25, Math.min(.25, pose[name][axis] + value * scale));
  };
  for (const event of events) {
    const recovery = event.kind === 'offer' ? 1.2 : event.kind === 'present' ? .9 : .55;
    const amount = smooth((time - event.peak + .4) / .4) * smooth((event.peak + recovery - time) / recovery) * (event.amplitude ?? 1);
    if (amount === 0) continue;
    if (event.kind === 'nod') {
      add('Neck', 0, amount * .045);
    } else {
      const sign = event.side === 'l' ? 1 : -1;
      add(`Forearm_${event.side}`, 0, -amount * (event.kind === 'present' ? .12 : .2));
      add(`UpperArm_${event.side}`, 2, sign * amount * .055);
      if (event.kind === 'present') add(`Forearm_${event.side}`, 2, sign * amount * .12);
      add('Chest', 1, sign * amount * .018);
    }
  }
  return pose;
}

export function createGestureOverlay(model) {
  const saved = new Map();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  function restore() {
    for (const [bone, quaternion] of saved) bone.quaternion.copy(quaternion);
    saved.clear();
  }
  return {
    restore,
    apply(pose) {
      restore();
      for (const [name, angles] of Object.entries(pose)) {
        const bone = model.getObjectByName(name);
        if (!bone?.isBone) continue;
        saved.set(bone, bone.quaternion.clone());
        bone.quaternion.multiply(rotation.setFromEuler(euler.set(...angles)));
      }
    }
  };
}
