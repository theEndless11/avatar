export function createSupportDrift() {
  let state;
  let previous;
  let supports;

  function clearHistory() {
    supports = Array.from({ length: 2 }, () => ({ elapsed: 0, anchor: null }));
  }

  function reset({ preserveOffset = false } = {}) {
    state = { x: preserveOffset ? state.x : 0, z: preserveOffset ? state.z : 0, contacts: 0, limited: false };
    previous = null;
    clearHistory();
  }

  function update(delta, feet) {
    if (!Number.isFinite(delta) || delta < 0) throw new TypeError('Invalid support drift delta');
    if (!Array.isArray(feet) || feet.length !== 2) throw new TypeError('Expected exactly two feet');
    const points = Array.from(feet, foot => {
      if (!foot || typeof foot !== 'object') throw new TypeError('Invalid foot');
      const { x, z, height } = foot;
      if (![x, z, height].every(Number.isFinite)) throw new TypeError('Expected finite foot coordinates and ankle height');
      return { x, z, height };
    });
    if (delta === 0) return { ...state };

    const distances = previous && points.map((point, index) => Math.hypot(point.x - previous[index].x, point.z - previous[index].z));
    const discontinuity = delta > .25 || (distances && distances.some(distance => distance > .1));
    if (discontinuity) clearHistory();

    let targetX = 0;
    let targetZ = 0;
    let contacts = 0;
    if (distances && !discontinuity) {
      points.forEach((point, index) => {
        const support = supports[index];
        const speed = distances[index] / delta;
        if (support.anchor && (point.height > .055 || speed > .35)) {
          support.anchor = null;
          support.elapsed = 0;
        }
        if (!support.anchor) {
          support.elapsed = point.height <= .035 && speed <= .12 ? support.elapsed + delta : 0;
          if (support.elapsed >= .12) support.anchor = { x: point.x + state.x, z: point.z + state.z };
        }
        if (support.anchor) {
          targetX += support.anchor.x - point.x;
          targetZ += support.anchor.z - point.z;
          contacts++;
        }
      });
    }
    previous = points;
    let limited = false;
    if (contacts) {
      targetX /= contacts;
      targetZ /= contacts;
      const length = Math.hypot(targetX, targetZ);
      limited = length > .08;
      if (limited) {
        targetX *= .08 / length;
        targetZ *= .08 / length;
      }
    }
    const blend = -Math.expm1(-delta / (contacts ? .06 : .12));
    state = {
      x: state.x + (targetX - state.x) * blend,
      z: state.z + (targetZ - state.z) * blend,
      contacts,
      limited,
    };
    return { ...state };
  }

  reset();
  return { update, reset, get state() { return { ...state }; } };
}
