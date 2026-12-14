import * as THREE from './vendor/three.module.js';

export function createFemalePlayback(model) {
  if (!model?.isObject3D) throw new TypeError('model must be a Three Object3D');
  const mixer = new THREE.AnimationMixer(model);
  const properties = new Map();
  const restPose = [];
  const restByObject = new Map();
  model.traverse(object => {
    const pose = { object, position: object.position.clone(), quaternion: object.quaternion.clone(),
      scale: object.scale.clone(), morphs: object.morphTargetInfluences?.slice() };
    restPose.push(pose);
    restByObject.set(object, pose);
  });
  let clip = null, action = null, source = null;
  let playing = false, capture = true, finished = false, time = 0;
  let transition = 0, elapsed = 0;
  let hasOmittedTracks = false;

  function nonnegative(value, name) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be finite and nonnegative`);
  }

  function release() {
    mixer.stopAllAction();
    if (action) mixer.uncacheClip(action.getClip());
    if (source) mixer.uncacheClip(source.getClip());
    action = source = null;
  }

  function constant(track, values) {
    return new track.constructor(track.name, [0], values);
  }

  function readProperty(binding, track) {
    const values = [];
    binding.getValue(values, 0);
    if (values.length !== track.getValueSize() || Array.from(values).some(value =>
      track.ValueTypeName === 'string' ? typeof value !== 'string' :
        track.ValueTypeName === 'bool' ? typeof value !== 'boolean' : !Number.isFinite(value))) {
      throw new TypeError(`Invalid or unresolved animation property: ${track.name}`);
    }
    return values;
  }

  function originalValues(binding, current) {
    const pose = restByObject.get(binding.targetObject);
    const propertyName = binding.parsedPath.propertyName;
    const saved = propertyName === 'morphTargetInfluences' ? pose?.morphs :
      ['position', 'quaternion', 'scale'].includes(propertyName) ? pose?.[propertyName] : undefined;
    if (saved === undefined) return current.slice();
    if (binding.propertyIndex !== undefined) return [saved[binding.propertyIndex]];
    return saved.toArray ? saved.toArray() : saved.slice();
  }

  function sample() {
    if (!action) return;
    action.time = time;
    const weight = transition > 0 ? Math.min(elapsed / transition, 1) : 1;
    action.setEffectiveWeight(weight);
    if (source) source.setEffectiveWeight(1 - weight);
    mixer.update(0);
    if (source && weight === 1) {
      const sourceClip = source.getClip();
      source.stop();
      mixer.uncacheClip(sourceClip);
      source = null;
    }
    if (weight === 1 && hasOmittedTracks) {
      release();
      action = mixer.clipAction(clip.clone());
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.paused = true;
      action.time = time;
      action.play();
      mixer.update(0);
      hasOmittedTracks = false;
    }
    model.updateMatrixWorld(true);
  }

  function play(nextClip, { capture: nextCapture = true, transitionSeconds = .25 } = {}) {
    if (!(nextClip instanceof THREE.AnimationClip)) throw new TypeError('clip must be an AnimationClip');
    nonnegative(nextClip.duration, 'clip duration');
    nonnegative(transitionSeconds, 'transitionSeconds');
    if (typeof nextCapture !== 'boolean') throw new TypeError('capture must be boolean');
    if (nextClip.blendMode !== THREE.NormalAnimationBlendMode) throw new TypeError('clip must use normal blending');
    const names = new Set();
    for (const track of nextClip.tracks) {
      if (names.has(track.name) || !track.validate()) throw new TypeError('clip tracks must be valid and unique');
      names.add(track.name);
      for (const value of track.times) nonnegative(value, 'key time');
      if (track.ValueTypeName !== 'string' && track.ValueTypeName !== 'bool') {
        for (const value of track.values) if (!Number.isFinite(value)) throw new TypeError('key values must be finite');
      }
    }
    const participating = new Set(names);
    for (const active of [action, source]) {
      if (active) for (const track of active.getClip().tracks) participating.add(track.name);
    }
    const pending = new Map(properties);
    for (const track of nextClip.tracks) {
      if (pending.has(track.name)) continue;
      const binding = THREE.PropertyBinding.create(model, track.name);
      const current = readProperty(binding, track);
      pending.set(track.name, { binding, rest: originalValues(binding, current), track });
    }
    const outgoing = new Map();
    for (const [name, { binding, track }] of pending) {
      if (!participating.has(name)) continue;
      outgoing.set(name, readProperty(binding, track));
    }
    const incomingTracks = nextClip.tracks.map(track => track.clone());
    const sourceTracks = [];
    for (const [name, property] of pending) {
      if (!participating.has(name)) continue;
      if (!names.has(name)) incomingTracks.push(constant(property.track, property.rest));
      sourceTracks.push(constant(property.track, outgoing.get(name) || property.rest));
    }
    release();
    for (const [name, property] of pending) {
      properties.set(name, property);
      if (participating.has(name)) property.binding.setValue(property.rest, 0);
    }
    clip = nextClip;
    capture = nextCapture;
    time = elapsed = 0;
    transition = transitionSeconds;
    hasOmittedTracks = incomingTracks.length > nextClip.tracks.length;
    finished = false;
    playing = true;
    action = mixer.clipAction(new THREE.AnimationClip('', clip.duration, incomingTracks));
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.paused = true;
    action.play();
    if (transition > 0) {
      source = mixer.clipAction(new THREE.AnimationClip('', clip.duration, sourceTracks));
      source.paused = true;
      source.play();
    }
    sample();
  }

  return {
    mixer, play,
    pause() { playing = false; },
    resume() { if (clip && !finished) playing = true; },
    seek(seconds) {
      nonnegative(seconds, 'seconds');
      if (!clip || seconds > clip.duration) throw new RangeError('seek requires a clip and a time within its duration');
      time = seconds;
      transition = 0;
      finished = capture && time === clip.duration;
      if (finished) playing = false;
      sample();
    },
    stop() {
      release();
      for (const { binding, rest } of properties.values()) binding.setValue(rest, 0);
      for (const pose of restPose) {
        pose.object.position.copy(pose.position);
        pose.object.quaternion.copy(pose.quaternion);
        pose.object.scale.copy(pose.scale);
        if (pose.morphs) pose.object.morphTargetInfluences.splice(0, pose.morphs.length, ...pose.morphs);
      }
      clip = null;
      playing = finished = false;
      capture = true;
      time = elapsed = transition = 0;
      hasOmittedTracks = false;
      mixer.time = 0;
      model.updateMatrixWorld(true);
    },
    update(delta) {
      nonnegative(delta, 'delta');
      if (!playing || !clip) return;
      elapsed = Math.min(transition, elapsed + delta);
      if (capture) {
        time = Math.min(clip.duration, time + delta);
      } else {
        time = clip.duration > 0 ? (time + delta % clip.duration) % clip.duration : 0;
      }
      sample();
      if (capture && time === clip.duration && elapsed >= transition) {
        finished = true;
        playing = false;
      }
    },
    get state() { return { playing, time, duration: clip?.duration ?? 0, capture, finished, clip }; },
  };
}
