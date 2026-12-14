import { calibration } from './face-calibration.js';
import { deformTemplate } from './fit-mesh.js';

const unpack = rows => rows.map(([x, y, z]) => ({ x, y, z }));
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
const smooth = (value, start, end) => {
  const fraction = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
};

export function profileFromLandmarks(points, width, height) {
  if (![width, height].every(value => Number.isFinite(value) && value > 0) ||
      !Array.isArray(points) || points.length !== 478 ||
      !points.every(point => point && [point.x, point.y, point.z].every(Number.isFinite))) {
    throw new Error('Expected 478 finite facial landmarks and valid image dimensions');
  }
  const profile = { version: 1, width, height, points: points.map(({x, y, z}) => ({x, y, z})) };
  align(profile);
  return profile;
}

function align({points, width, height}) {
  const left = points[468], right = points[473];
  const horizontal = (right.x - left.x) * width;
  const vertical = (right.y - left.y) * height;
  const span = Math.hypot(horizontal, vertical);
  if (span < 24 || horizontal < span * .85) throw new Error('Use a larger, upright frontal face');
  const factor = 60 / (span * span);
  const aligned = points.map(point => {
    const across = (point.x - (left.x + right.x) / 2) * width;
    const down = (point.y - (left.y + right.y) / 2) * height;
    return [(across * horizontal + down * vertical) * factor, (down * horizontal - across * vertical) * factor];
  });
  if (Math.abs(aligned[1][0]) > 14 || aligned[152][1] < 65 || aligned[152][1] > 145 ||
      [10, 152, 234, 454].some(index => [points[index].x, points[index].y].some(value => value < 0 || value > 1))) {
    throw new Error('Use a front view with the forehead, cheeks and chin visible');
  }
  return aligned;
}

export const referenceProfile = profileFromLandmarks(unpack(calibration.reference), 1440, 1440);
const source = align(profileFromLandmarks(unpack(calibration.base), 768, 768));
const contour = [[127,356],[234,454],[93,323],[132,361],[58,288],[172,397],[136,365],[150,379],[149,378],[148,377],[152,152]];
const pairs = [...contour, [70,300],[105,334],[107,336],[33,263],[133,362],[98,327],[2,2],[1,1],[61,291]];

function paired(points, left, right) {
  return [(points[right][0] - points[left][0]) / 2, (points[right][1] + points[left][1]) / 2];
}

export function fitError(points, target) {
  const actual = align(points), desired = align(target);
  const distance = ([left, right]) => {
    const [width, height] = paired(actual, left, right);
    const goal = paired(desired, left, right);
    return Math.hypot(width - goal[0], height - goal[1]) / 60;
  };
  return pairs.reduce((sum, pair) => sum + distance(pair), 0) / pairs.length;
}

function createField(target) {
  const gap = clamp((target[14][1] - target[13][1]) - (source[14][1] - source[13][1]), 14);
  const mouthShift = clamp(source[0][1] - target[0][1], 1.8);
  const anchors = pairs.map(([left, right], index) => {
    const [width, down] = paired(source, left, right);
    const [desiredWidth, desiredDown] = paired(target, left, right);
    const outline = index < contour.length;
    const radius = outline ? 18 : 10;
    const scale = outline ? 1.12 : 1;
    const correction = outline ? gap * .48 * smooth(down, 55, 99) : 0;
    return { width: width * scale, height: 1559 - down * scale,
      across: clamp((desiredWidth - width) * scale, outline ? 7 : 2.2),
      up: left === 61 ? mouthShift : clamp(down - desiredDown + correction, outline ? 3 : 2),
      radius };
  });
  return (lateral, height, depth, name) => {
    if (name !== 'Female_Surface' && name !== 'Female_Brows') return [0, mouthShift];
    const width = Math.abs(lateral);
    const mask = smooth(height,1420,1450) * (1 - smooth(height,1575,1640)) *
      smooth(depth,0,45) * (1 - smooth(width,84,95));
    let total = .035, across = 0, up = 0;
    for (const anchor of anchors) {
      const vertical = anchor.width > 60 && height > 1559 ? Math.min(1559, height) : height;
      const weight = Math.exp(-((width - anchor.width) ** 2 + (vertical - anchor.height) ** 2) / anchor.radius ** 2);
      total += weight;
      across += weight * anchor.across;
      up += weight * anchor.up;
    }
    const socket = 1 - Math.exp(-(((width - 30) / 11) ** 2 + ((height - 1559) / 8) ** 2));
    const oral = (1 - smooth(width, 21, 35)) * smooth(height,1460,1485) * (1 - smooth(height,1509,1524));
    return [Math.sign(lateral) * mask * smooth(width,0,10) * socket * across / total * (1 - oral),
      mask * (socket * up / total * (1 - oral) + oral * mouthShift)];
  };
}

export function fitGLB(input, profile) {
  if (profile?.version !== 1) throw new Error('Unsupported portrait profile');
  const validated = profileFromLandmarks(profile.points, profile.width, profile.height);
  return deformTemplate(input, createField(align(validated)));
}
