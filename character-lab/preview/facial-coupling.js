export function resolveFacialCoupling({ smile = 0, frown = 0, jaw = 0, pucker = 0, seal = 0, blinkL = 0, blinkR = 0 } = {}) {
  const values = [smile, frown, jaw, pucker, seal, blinkL, blinkR];
  if (!values.every(Number.isFinite)) throw new Error('Facial coupling requires finite controls');
  const clamp = value => Math.max(0, Math.min(1, value));
  const cheek = clamp(.75 * clamp(smile) + .12 * clamp(jaw) * (1 - clamp(seal)));
  const lid = clamp(.28 * clamp(smile) + .16 * clamp(frown));
  return {
    CheekRaiseL: cheek, CheekRaiseR: cheek,
    LidTightenL: lid * (1 - clamp(blinkL)), LidTightenR: lid * (1 - clamp(blinkR)),
    JawCheekCorrective: clamp(jaw) ** 2 * (1 - .6 * clamp(pucker)),
  };
}
