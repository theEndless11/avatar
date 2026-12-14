export function validateSkeleton(data) {
  if (!data || data.fps !== 30 || !Array.isArray(data.names) || data.names.length !== 22 ||
      !data.names.every(name => typeof name === 'string' && name.length < 64) ||
      new Set(data.names).size !== 22 || !Array.isArray(data.parents) || data.parents.length !== 22 ||
      data.parents[0] !== -1 || !data.parents.every((parent, index) => Number.isInteger(parent) &&
        (index === 0 || parent >= 0 && parent < index)) ||
      !Array.isArray(data.joints) || data.joints.length < 2 || data.joints.length > 3600) {
    throw new Error('Expected a 30 fps, 22-joint GVHMR skeleton export');
  }
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  for (const frame of data.joints) {
    if (!Array.isArray(frame) || frame.length !== 22) throw new Error('Invalid skeleton frame');
    for (const point of frame) {
      if (!Array.isArray(point) || point.length !== 3 ||
          !point.every(value => Number.isFinite(value) && Math.abs(value) < 10000)) throw new Error('Invalid joint position');
      point.forEach((value, axis) => {
        minimum[axis] = Math.min(minimum[axis], value);
        maximum[axis] = Math.max(maximum[axis], value);
      });
    }
  }
  const center = minimum.map((value, axis) => (value + maximum[axis]) / 2);
  const span = Math.max(.1, maximum[1] - minimum[1],
    Math.hypot(maximum[0] - minimum[0], maximum[2] - minimum[2]));
  return { ...data, center, span };
}
