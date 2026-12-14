import * as THREE from './vendor/three.module.js';
import { resolveFacialCoupling } from './facial-coupling.js';

export const EXPRESSIONS = {
  Neutral: {},
  Friendly: { Smile: .6, BrowRaise: .15 },
  Curious: { BrowRaise: .55, Smile: .12 },
  Concerned: { BrowFrown: .4 },
};

export function createFemalePerformance(model) {
  const meshes = [];
  model.traverse(object => {
    if (object.morphTargetDictionary && object.morphTargetInfluences) meshes.push(object);
  });
  const jaw = model.getObjectByName('jaw');
  if (!jaw || !meshes.length) throw new Error('Female facial rig is incomplete');
  const rest = jaw.quaternion.clone();
  const current = {}, target = {};
  const shapeNames = new Set(meshes.flatMap(mesh => Object.keys(mesh.morphTargetDictionary)));
  let jawValue = 0, speech = 0, enabled = false, autoBlink = false;
  let speechPose = null;
  let blinkPose = null;
  let expressionIntensity = 1;
  function setShape(name, value) {
    if (!Number.isFinite(value)) throw new Error('Facial control must be finite');
    target[name] = THREE.MathUtils.clamp(value, 0, 1);
    enabled = true;
  }
  function reset() {
    enabled = false;
    autoBlink = false;
    jawValue = speech = 0;
    speechPose = null;
    blinkPose = null;
    expressionIntensity = 1;
    for (const name of Object.keys(target)) target[name] = 0;
    for (const name of Object.keys(current)) current[name] = 0;
    for (const mesh of meshes) mesh.morphTargetInfluences.fill(0);
    jaw.quaternion.copy(rest);
  }
  function update(delta, time) {
    if (!Number.isFinite(delta) || delta < 0 || !Number.isFinite(time)) throw new Error('Invalid facial clock');
    if (!enabled) return;
    const blend = 1 - Math.exp(-Math.min(Math.max(delta, 0), .1) / .065);
    const blinkPhase = time % 4.3;
    const blink = autoBlink && blinkPhase < .22 ? Math.sin(blinkPhase / .22 * Math.PI) ** 2 : 0;
    for (const name of shapeNames) {
      if (blinkPose !== null && (name === 'BlinkL' || name === 'BlinkR')) {
        current[name] = blinkPose;
        continue;
      }
      const speechDriven = speechPose && Object.hasOwn(speechPose, name);
      let wanted = name.startsWith('Blink') ? Math.max(target[name] || 0, blink) : speechDriven ? speechPose[name] : target[name] || 0;
      if (['Smile', 'BrowRaise', 'BrowFrown'].includes(name)) wanted *= expressionIntensity;
      if (speechPose && name === 'Smile') wanted *= (1 - .75 * speechPose.LipPucker) * (1 - .55 * speechPose.LipSeal);
      if (!(name in current)) current[name] = 0;
      current[name] += (wanted - current[name]) * (speechDriven ? 1 : blend);
    }
    const wantedJaw = speechPose ? speech : Math.max(speech, target.JawOpen || 0);
    jawValue += (wantedJaw - jawValue) * (speechPose ? 1 : blend);
    const coupled = resolveFacialCoupling({ smile: current.Smile, frown: current.BrowFrown, jaw: jawValue,
      pucker: current.LipPucker, seal: current.LipSeal, blinkL: current.BlinkL, blinkR: current.BlinkR });
    for (const [name, value] of Object.entries(coupled)) if (shapeNames.has(name)) current[name] = value;
    const labiodentalExposure = (current.LowerLipRoll || 0) * (1 - (current.LipPucker || 0));
    if (shapeNames.has('UpperLipRaise')) current.UpperLipRaise = Math.max(current.UpperLipRaise || 0, .9 * labiodentalExposure);
    if (shapeNames.has('UpperInnerLip')) current.UpperInnerLip = Math.max(labiodentalExposure, jawValue * (1 - (current.LipSeal || 0)) * (1 - .5 * (current.LipPucker || 0)));
    if (shapeNames.has('TongueLower')) current.TongueLower = jawValue * (1 - (current.LipSeal || 0)) * (1 - (current.TongueLift || 0));
    if (shapeNames.has('LipFunnel')) current.LipFunnel = (current.LipPucker || 0) * (1 - (current.LipSeal || 0));
    for (const mesh of meshes) for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) mesh.morphTargetInfluences[index] = current[name];
    jaw.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), .20 * jawValue));
  }
  return {
    setShape, reset, update,
    setBlinkPose(value) {
      if (value === null) { blinkPose = null; return; }
      if (!Number.isFinite(value)) throw new Error('Blink pose must be finite');
      blinkPose = THREE.MathUtils.clamp(value, 0, 1);
      enabled = true;
    },
    setExpressionIntensity(value) {
      if (!Number.isFinite(value)) throw new Error('Expression intensity must be finite');
      expressionIntensity = THREE.MathUtils.clamp(value, 0, 1);
    },
    setExpression(name) {
      if (!Object.hasOwn(EXPRESSIONS, name)) throw new Error(`Unknown expression: ${name}`);
      for (const control of ['Smile', 'BrowRaise', 'BrowFrown']) setShape(control, EXPRESSIONS[name][control] || 0);
    },
    setSpeech(value) {
      if (!Number.isFinite(value)) throw new Error('Speech control must be finite');
      speech = THREE.MathUtils.clamp(value, 0, 1);
      if (speech > 0) enabled = true;
    },
    setSpeechPose(pose) {
      if (pose === null) { speechPose = null; speech = 0; return; }
      for (const name of ['jaw', 'seal', 'pucker', 'stretch']) {
        if (!Number.isFinite(pose[name])) throw new Error('Speech pose must be finite');
      }
      for (const name of ['tongueLift', 'tongueRetract', 'lowerLipRoll']) {
        if (pose[name] !== undefined && !Number.isFinite(pose[name])) throw new Error('Tongue pose must be finite');
      }
      const clamp = value => THREE.MathUtils.clamp(value, 0, 1);
      const pucker = clamp(pose.pucker);
      speechPose = { LipSeal: clamp(pose.seal), LipPucker: pucker, LipStretch: clamp(pose.stretch) * (1 - pucker),
        TongueLift: clamp(pose.tongueLift ?? 0), TongueRetract: clamp(pose.tongueRetract ?? 0),
        LowerLipRoll: clamp(pose.lowerLipRoll ?? 0) * (1 - clamp(pose.seal)),
        UpperLipRaise: clamp(pose.jaw) * (1 - clamp(pose.seal)) * (1 - .5 * pucker) };
      speech = clamp(pose.jaw) * (1 - speechPose.LipSeal);
      enabled = true;
    },
    setAutoBlink(value) { autoBlink = Boolean(value); enabled = true; },
    get state() { return { enabled, jaw: jawValue, speech, shapes: { ...current } }; },
  };
}
