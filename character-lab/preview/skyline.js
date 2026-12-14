import { CanvasTexture, LinearFilter, SRGBColorSpace } from './vendor/three.module.js';

let skyline;

function releaseSkyline(event) {
  if (event.target === skyline) skyline = undefined;
}

export function createSkyline() {
  if (skyline) return skyline;

  const width = 1024, height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const sky = canvas.getContext('2d', { alpha: false });
  const layer = canvas.cloneNode().getContext('2d');
  let seed = 1729;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function haze(ctx, x, y, rx, ry, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const dusk = sky.createLinearGradient(0, 0, 0, height);
  dusk.addColorStop(0, '#081527');
  dusk.addColorStop(.32, '#315675');
  dusk.addColorStop(.62, '#719bb1');
  dusk.addColorStop(1, '#162e45');
  sky.fillStyle = dusk;
  sky.fillRect(0, 0, width, height);
  haze(sky, 470, 240, 470, 300, '#89c6db80');
  for (let i = 0; i < 25; i++) {
    haze(sky, rand() * width, rand() * 290, 120 + rand() * 320, 12 + rand() * 58, '#09173228');
  }

  function composite(blur) {
    sky.filter = 'blur(' + blur + 'px)';
    sky.drawImage(layer.canvas, 0, 0);
    sky.filter = 'none';
    layer.clearRect(0, 0, width, height);
  }

  function tower(x, y, w, color, pitch) {
    layer.fillStyle = color;
    layer.fillRect(x, y, w, height - y);
    layer.fillRect(x + w * .16, y - w * .22, w * .62, w * .25);
    layer.fillStyle = '#030d2070';
    layer.fillRect(x + w * .73, y, w * .27, height - y);
    if (rand() < .45 || w > 75) {
      const tip = y - w * (.5 + rand() * .65);
      layer.fillStyle = color;
      layer.fillRect(x + w * .32, tip, pitch * .32, y - tip);
      layer.fillStyle = '#ff8052';
      layer.fillRect(x + w * .32 - 2, tip, 5, 5);
      haze(layer, x + w * .32, tip, 14, 14, '#ff592799');
    }
    if (w > 45) {
      layer.fillStyle = rand() < .6 ? '#80d8ea99' : '#ffb360aa';
      layer.fillRect(x + w * .78, y + 4, pitch * .38, w * 1.6);
      layer.fillRect(x, y + pitch, w * .72, pitch * .35);
    }
    for (let row = y + pitch * 2; row < height; row += pitch) {
      if (rand() < .42) continue;
      layer.fillStyle = rand() < .22 ? '#a1e6fc' : rand() < .5 ? '#ff993f' : '#ffe1a0';
      for (let col = x + pitch * .5; col < x + w * .68; col += pitch) {
        if (rand() < .42) layer.fillRect(col, row, pitch * .57, pitch * .48);
      }
    }
  }

  for (let depth = 0; depth < 3; depth++) {
    for (let x = -30; x < width;) {
      const w = (14 + rand() * 28) * (1 + depth * .6);
      const edge = Math.abs((x + w / 2) / width - .5) * 2;
      const y = 300 + depth * 94 + rand() * 130 - edge * 155;
      tower(x, y, w, ['#395972', '#1a364f', '#0b2035'][depth], 4 + depth * 3);
      x += w + rand() * 8;
    }
    if (depth === 1) {
      tower(128, 159, 83, '#122b42', 9);
      tower(819, 199, 94, '#10283e', 10);
    }
    composite([5, 3, 4][depth]);
    haze(sky, 510, 345 + depth * 91, 890, 205, ['#79a8c4de', '#599ac5ad', '#35749a80'][depth]);
  }

  tower(-42, 266, 121, '#061426', 15);
  tower(950, 318, 114, '#081729', 15);
  composite(7);
  for (let i = 0; i < 42; i++) {
    const x = rand() * width, y = 440 + rand() * 200;
    const r = 2 + rand() * 7;
    haze(sky, x, y, r * 4, r * 4, '#ff841c50');
    haze(sky, x, y, r, r, '#ffdb91ee');
  }
  const shade = sky.createRadialGradient(512, 285, 130, 512, 285, 610);
  shade.addColorStop(0, 'transparent');
  shade.addColorStop(1, '#020a1ac9');
  sky.fillStyle = shade;
  sky.fillRect(0, 0, width, height);

  skyline = new CanvasTexture(canvas);
  skyline.colorSpace = SRGBColorSpace;
  skyline.generateMipmaps = false;
  skyline.minFilter = LinearFilter;
  skyline.addEventListener('dispose', releaseSkyline);
  return skyline;
}
