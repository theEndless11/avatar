import * as THREE from './vendor/three.module.js';

const ease = value => {
  const bounded = THREE.MathUtils.clamp(value, 0, 1);
  return bounded ** 3 * (bounded * (bounded * 6 - 15) + 10);
};

function rotateToward(bone, child, target, limit, weight) {
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const current = child.getWorldPosition(new THREE.Vector3()).sub(origin);
  const desired = target.clone().sub(origin);
  if (current.lengthSq() < 1e-10 || desired.lengthSq() < 1e-10) return;
  const base = bone.quaternion.clone();
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  world.premultiply(new THREE.Quaternion().setFromUnitVectors(current.normalize(), desired.normalize()));
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  const local = parent.multiply(world);
  const angle = base.angleTo(local);
  bone.quaternion.copy(base).slerp(local, weight * Math.min(1, limit / Math.max(angle, 1e-8)));
  bone.updateWorldMatrix(false, true);
}

export function solveArm(model, side, target, weight = 1) {
  if (!['l', 'r'].includes(side) || !target?.isVector3 || !target.toArray().every(Number.isFinite) ||
      !Number.isFinite(weight) || weight < 0 || weight > 1) throw new Error('Invalid arm target or weight');
  const upper = model.getObjectByName(`UpperArm_${side}`);
  const elbow = model.getObjectByName(`Forearm_${side}`);
  const wrist = model.getObjectByName(`Hand_${side}`);
  if (![upper, elbow, wrist].every(bone => bone?.isBone)) throw new Error(`Missing ${side} arm chain`);
  model.updateMatrixWorld(true);
  const shoulderPoint = upper.getWorldPosition(new THREE.Vector3());
  const elbowPoint = elbow.getWorldPosition(new THREE.Vector3());
  const wristPoint = wrist.getWorldPosition(new THREE.Vector3());
  const upperLength = shoulderPoint.distanceTo(elbowPoint);
  const lowerLength = elbowPoint.distanceTo(wristPoint);
  if (Math.min(upperLength, lowerLength) < 1e-5) throw new Error('Degenerate arm chain');
  const direction = target.clone().sub(shoulderPoint);
  const requestedDistance = direction.length();
  if (requestedDistance < 1e-8) direction.copy(wristPoint).sub(shoulderPoint);
  if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1);
  direction.normalize();
  const distance = THREE.MathUtils.clamp(requestedDistance, Math.abs(upperLength - lowerLength) + .0001, upperLength + lowerLength - .0001);
  const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  const pole = elbowPoint.clone().sub(shoulderPoint);
  pole.addScaledVector(direction, -pole.dot(direction));
  if (pole.lengthSq() < 1e-8) {
    pole.set(0, -1, 0).addScaledVector(direction, direction.y);
    if (pole.lengthSq() < 1e-8) pole.set(1, 0, 0);
  }
  const desiredElbow = shoulderPoint.clone().addScaledVector(direction, along).addScaledVector(pole.normalize(), height);
  const desiredWrist = shoulderPoint.clone().addScaledVector(direction, distance);
  rotateToward(upper, elbow, desiredElbow, .95, weight);
  rotateToward(elbow, wrist, desiredWrist, 1.4, weight);
  const error = wrist.getWorldPosition(new THREE.Vector3()).distanceTo(target);
  return { reached: error < .025, errorMeters: error,
    reason: error < .025 ? 'reached' : requestedDistance > upperLength + lowerLength ? 'out-of-reach' : 'rotation-limited' };
}

export function createBodyActions(model, notify = () => {}) {
  const targets = new Map();
  const queue = [];
  const saved = new Map();
  let active = null;
  let sequence = 0;
  let last = null;
  const remember = bone => { if (bone && !saved.has(bone)) saved.set(bone, bone.quaternion.clone()); };
  function restore() {
    for (const [bone, rotation] of saved) bone.quaternion.copy(rotation);
    saved.clear();
  }
  function snapshot() {
    return { active: active ? { id: active.id, type: active.type, target: active.target, phase: active.cancelled ? 'returning' : 'running', trackedTarget: active.trackedTarget?.toArray() ?? null, result: active.result ? { ...active.result } : null } : null,
      queued: queue.length, last: last ? { ...last } : null };
  }
  return {
    restore,
    get state() { return snapshot(); },
    getTarget(name) {
      if (!targets.has(name)) throw new Error('Unknown scene target');
      return targets.get(name).toArray();
    },
    setTarget(name, coordinates) {
      if (typeof name !== 'string' || !name.trim() || !Array.isArray(coordinates) || coordinates.length !== 3 ||
          !coordinates.every(value => Number.isFinite(value) && Math.abs(value) <= 100)) throw new Error('Invalid scene target');
      if (!targets.has(name) && targets.size >= 32) throw new Error('Scene target limit reached');
      targets.set(name, new THREE.Vector3(...coordinates));
    },
    enqueue(commands) {
      if (!Array.isArray(commands) || !commands.length || commands.length + queue.length + Number(Boolean(active)) > 16) throw new Error('Action queue accepts 1–16 actions');
      const validated = commands.map(command => {
        if (!command || !['look_at', 'reach', 'look_reach'].includes(command.type) || !targets.has(command.target)) throw new Error('Unsupported action or unknown target');
        const duration = command.duration ?? 2;
        if (!Number.isFinite(duration) || duration < .5 || duration > 10) throw new Error('Action hold must be 0.5–10 seconds');
        const reaches = command.type !== 'look_at';
        const looks = command.type !== 'reach';
        if (reaches && !['l', 'r'].includes(command.side)) throw new Error('Reach needs side l or r');
        const required = [...(reaches ? [`UpperArm_${command.side}`, `Forearm_${command.side}`, `Hand_${command.side}`] : []), ...(looks ? ['Chest', 'Neck'] : [])];
        if (!required.every(name => model.getObjectByName(name)?.isBone)) throw new Error('Action requires missing rig bones');
        return { type: command.type, target: command.target, side: command.side, duration };
      });
      const added = validated.map(command => ({ ...command, id: ++sequence, elapsed: 0, result: null }));
      queue.push(...added);
      notify(snapshot());
      return added.map(command => command.id);
    },
    interrupt() {
      queue.length = 0;
      if (active && !active.cancelled) {
        active.cancelled = true;
        active.releaseWeight = active.weight ?? 0;
        active.releaseLookWeight = active.lookWeight ?? 0;
        active.releaseTime = 0;
      }
      notify(snapshot());
    },
    update(delta) {
      if (!Number.isFinite(delta) || delta < 0) throw new Error('Invalid action delta');
      restore();
      if (!active && delta > 0) {
        active = queue.shift() ?? null;
        if (active) {
          active.trackedTarget = targets.get(active.target).clone();
          active.requestedTarget = active.trackedTarget.clone();
          notify(snapshot());
        }
      }
      if (!active) return;
      const advance = Math.min(delta, .1);
      active.elapsed += advance;
      if (active.cancelled) active.releaseTime += advance;
      const armDelay = active.type === 'look_reach' ? .25 : 0;
      const holdStart = .6 + armDelay;
      const recovery = 1 - ease((active.elapsed - holdStart - active.duration) / .6);
      const weight = active.cancelled ? active.releaseWeight * (1 - ease(active.releaseTime / .5))
        : ease((active.elapsed - armDelay) / .6) * recovery;
      const lookWeight = active.cancelled ? active.releaseLookWeight * (1 - ease(active.releaseTime / .5))
        : ease(active.elapsed / .6) * recovery;
      active.weight = weight;
      active.lookWeight = lookWeight;
      let targetChanged = false;
      if (!active.cancelled && advance > 0) {
        targetChanged = active.requestedTarget.distanceToSquared(targets.get(active.target)) > 1e-12;
        active.requestedTarget.copy(targets.get(active.target));
        const distance = active.trackedTarget.distanceTo(active.requestedTarget);
        const amount = Math.min(1 - Math.exp(-10 * advance), .8 * advance / Math.max(distance, 1e-8));
        active.trackedTarget.lerp(active.requestedTarget, amount);
      }
      const target = active.trackedTarget;
      model.updateMatrixWorld(true);
      if (active.type !== 'reach') {
        const neck = model.getObjectByName('Neck');
        const chest = model.getObjectByName('Chest');
        if (!neck?.isBone || !chest?.isBone) throw new Error('Missing gaze chain');
        const direction = target.clone().sub(neck.getWorldPosition(new THREE.Vector3()));
        direction.applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()).invert());
        const yaw = THREE.MathUtils.clamp(Math.atan2(direction.x, direction.z), -.55, .55);
        const pitch = THREE.MathUtils.clamp(-Math.atan2(direction.y, Math.hypot(direction.x, direction.z)), -.25, .25);
        for (const [bone, share] of [[chest, .25], [neck, .75]]) {
          remember(bone);
          bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * lookWeight * share, yaw * lookWeight * share, 0)));
        }
      }
      if (active.type !== 'look_at') {
        remember(model.getObjectByName(`UpperArm_${active.side}`));
        remember(model.getObjectByName(`Forearm_${active.side}`));
        const result = solveArm(model, active.side, target, weight);
        if (targetChanged && active.elapsed > holdStart + active.duration) {
          active.result = { reached: false, reason: 'target-changed-during-recovery',
            errorMeters: model.getObjectByName(`Hand_${active.side}`).getWorldPosition(new THREE.Vector3()).distanceTo(active.requestedTarget) };
        }
        if (weight > .999 && !active.cancelled && active.elapsed <= holdStart + active.duration) {
          const trackingError = target.distanceTo(active.requestedTarget);
          const actualError = model.getObjectByName(`Hand_${active.side}`).getWorldPosition(new THREE.Vector3()).distanceTo(active.requestedTarget);
          active.result = { ...result, reached: actualError < .025, errorMeters: actualError, trackingErrorMeters: trackingError,
            reason: actualError < .025 ? 'reached' : trackingError > .025 || result.reached ? 'target-moving' : result.reason };
        }
      }
      model.updateMatrixWorld(true);
      if ((active.cancelled && active.releaseTime >= .5) || (!active.cancelled && active.elapsed >= active.duration + holdStart + .6)) {
        last = { id: active.id, type: active.type, status: active.cancelled ? 'interrupted' : 'completed', ...active.result };
        active = null;
        restore();
        notify(snapshot());
      }
    },
  };
}
