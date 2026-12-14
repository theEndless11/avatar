import * as T from 'three';

export function randomStream(seed) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

const clamp = x => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgb = hex => [hex >> 16, hex >> 8 & 255, hex & 255];

// Rows run from the top of the image down. Keep the backing store for time changes.
function surface(w, h) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), w, h);
  map.flipY = true;
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 4;
  function put(i, c, gain = 1) {
    pixels[i] = c[0] * gain;
    pixels[i+1] = c[1] * gain;
    pixels[i+2] = c[2] * gain;
    pixels[i+3] = 255;
  }
  function rect(x, y, width, height, c, gain) {
    const end = Math.min(w, Math.round(x + width));
    for (let j = Math.max(0, Math.round(y)); j < Math.min(h, Math.round(y + height)); j++) {
      for (let k = Math.max(0, Math.round(x)); k < end; k++) put((j*w+k)*4, c, gain);
    }
  }
  map.needsUpdate = true;
  return { map, pixels, put, rect };
}

const skies = {
  day: [0x659dcc, 0xfff4de, 0xadbcc4, 0x72899a, 0x43586c],
  sunset: [0x786f9e, 0xffb16e, 0xd38b78, 0x885c69, 0x433952],
  night: [0x07132e, 0x465b86, 0x304366, 0x1c2d4d, 0x0e1930],
};

// Two independent image planes give the nearest roofs parallax as the camera moves.
export function cityLayer(near) {
  const w = 1536, h = 768;
  const { map, pixels, put, rect } = surface(w, h);
  function paint(mode) {
    const rand = randomStream(near ? 216 : 173);
    const [top, haze, distant, middle, front] = skies[mode].map(rgb);
    const night = mode === 'night', dusk = mode === 'sunset';
    if (near) pixels.fill(0);
    else {
      const glow = night ? [40,50,60] : dusk ? [145,93,45] : [66,56,38];
      for (let y = 0; y < h; y++) {
        const sky = mix(top, haze, clamp(y/504));
        for (let x = 0; x < w; x++) {
          const d = (x-561)**2 + (y-(dusk ? 355 : 230))**2;
          const light = Math.exp(-d/35000) + (d < (night ? 95 : 340) ? 6 : 0);
          const i = (y*w+x)*4;
          for (let k = 0; k < 3; k++) pixels[i+k] = sky[k] + glow[k]*light;
          pixels[i+3] = 255;
        }
      }
      // Thin streaks of high cloud or stars.
      for (let i = 0; i < 380; i++) {
        const x = rand()*w, y = rand()*372;
        const length = night ? 1 : 20 + rand()*115;
        for (let j = 0; j < length; j++) {
          const p = (Math.floor(y)*w + Math.floor(x+j))*4;
          const a = night ? rand()*140 : 12*Math.sin(Math.PI*j/length);
          for (let k = 0; k < 3; k++) pixels[p+k] += a;
        }
      }
    }
    for (const layer of near ? [2] : [0,1]) {
      const base = [distant, middle, front][layer];
      const pitch = [3,6,10][layer];
      const lit = rgb(night ? 0xffd79a : 0xffba72);
      for (let x = -10; x < w;) {
        const width = pitch*(5 + Math.floor(rand()*10));
        const tall = rand() < .14 && Math.abs(x-w/2) > 105;
        const y = Math.floor([422,461,565][layer] - rand()*[85,137,145][layer] - (tall ? 86 : 0));
        const face = Math.floor(width*(.62 + .26*rand()));
        const color = mix(base, haze, rand()*.23);
        const glass = mix(color, haze, night ? .14 : .48);
        const bands = rand() > .52;
        rect(x,y,width,h-y,color,.78);
        rect(x,y,face,h-y,color);
        rect(x+width*.16,y-6,width*.56,6,color,.86);
        if (tall) rect(x+width*.43,y-33,1,29,color);
        for (let j = y+pitch; j < h; j += pitch) {
          const level = .67 + rand()*.37;
          if (bands) rect(x,j-1,face,1,color,1.18);
          for (let i = x+2; i < x+width-pitch*.55; i += pitch) {
            const on = rand() < (night ? .34 : dusk ? .12 : 0);
            const v = rand();
            rect(i,j,pitch*(bands ? .86 : .56),pitch*.53,
              on ? lit : glass, on ? (.4+.65*v)*(layer+2)/4 : level*(i>x+face ? .65 : 1));
          }
        }
        x += width + Math.floor(rand()*pitch*3);
      }
    }
    map.needsUpdate = true;
  }
  return { map, paint };
}

export function grain(wood) {
  const size = 256, rand = randomStream(719);
  const { map, put } = surface(size,size);
  const white = [235,235,235];
  for (let y=0; y<size; y++) {
    for (let x=0; x<size; x++) {
      const ring = y + 2*Math.sin(x*Math.PI/128 + Math.sin(y*Math.PI/32));
      const detail = wood ? .055*Math.sin(ring*Math.PI/4) + .035*Math.sin(ring*Math.PI*1.5)
        : .024*Math.cos(x*Math.PI)*Math.sin(y*Math.PI/2);
      put((y*size+x)*4, white, 1+detail+.12*(rand()-.5));
    }
  }
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

// One continuous oak surface. Bake edge occlusion and angled light from the panes
// into the albedo so the room also works with renderer shadow maps disabled.
export function oakFloor() {
  const n = 1024, rand = randomStream(79);
  const { map, pixels, put } = surface(n,n);
  const oak = [187,145,106];
  for (let row=0; row<40; row++) {
    const offset = Math.floor(rand()*245);
    for (let start=-offset; start<n; start+=245) {
      const value = .87+rand()*.21;
      const knot = rand()*245;
      for (let j=Math.round(row*n/40); j<Math.round((row+1)*n/40); j++) {
        const streak = rand()*.06;
        for (let i=Math.max(0,start); i<Math.min(n,start+245); i++) {
          const r = j + 3*Math.exp(-((i-start-knot)**2)/840)*Math.sin(j*.21);
          const seam = i===start || j===Math.round(row*n/40);
          put((j*n+i)*4, oak, value+streak+.04*Math.sin(r*2.7)+rand()*.055-(seam ? .24 : 0));
        }
      }
    }
  }
  const raw = pixels.slice();
  function paint(mode) {
    const dusk = mode === 'sunset', night = mode === 'night';
    for (let j=0; j<n; j++) {
      const z = j*9/n;
      for (let i=0; i<n; i++) {
        const x = i*8/n-4;
        const edge = .62+.38*clamp(Math.min(4-Math.abs(x),z)*1.8);
        const u = x - z*(dusk ? .56 : .25);
        const pane = clamp(Math.min(u+2.8,1.8-u,Math.abs(u+1.27)-.04,Math.abs(u-.27)-.04)*7);
        const beam = night ? 0 : pane*clamp(((dusk ? 6 : 3.8)-z)*2);
        const p = (j*n+i)*4;
        for (let k=0; k<3; k++) {
          pixels[p+k] = raw[p+k]*edge*((night ? .72 : .84)+beam*(dusk ? [ .56,.35,.14 ][k] : .32));
        }
      }
    }
    map.needsUpdate = true;
  }
  return { map, paint };
}
