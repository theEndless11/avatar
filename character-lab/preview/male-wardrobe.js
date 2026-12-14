import { Color } from './vendor/three.module.js';

import { makeCollar } from './male-collar.js';
// Jacket, trousers, shirt, accent and shoes. Index zero keeps the exported kit.
const looks = {
  'Training': null,
  'Mayfair navy': [0x243754, 0x243754, 0xf6f5ef, 0x8b3042, 0x46291f],
  'Graphite double-breasted': [0x42434b, 0x42434b, 0xddeaf4, 0x233657, 0x241d22],
  'Midnight tuxedo': [0x191e2b, 0x191e2b, 0xfffaf1, 0x10121a, 0x141419],
  'Riviera polo': [0x23635b, 0xc3ad8c, 0xf4ebd7, 0x183f39, 0x624130],
  'Tobacco bomber': [0x925035, 0x2e4059, 0xf4e6cf, 0x472e28, 0xe4dccc],
  'Breton knit': [0xeae1cd, 0x263349, 0x253855, 0x9c372c, 0xf1ede4]
};
export const maleStyles = Object.freeze(Object.keys(looks));

const declarations = `
  varying vec3 mwPoint;
  uniform float mwStyle, mwTop, mwBottom;
`;

// Use undeformed millimetres from the combined rig. The forearm runs from
// (355,1208,19) to (488,1082,207). Leave the hands and the neck alone.
const fit = `
  mwPoint = position * 1000.0;
  if (mwStyle > .5) {
    float mx = abs(mwPoint.x), my = mwPoint.y;
    if (mwBottom > .5 && my < 570.0) {
      vec2 axis = vec2(sign(position.x)*(203.0-.10*my), 15.0 + .03*my);
      vec2 radial = mwPoint.xz-axis;
      float radius = mix(mwStyle == 5.0 ? 55.0 : 48.0, 64.0, smoothstep(105.,370.,my));
      float weight = smoothstep(70.,110.,my)*(1.-smoothstep(335.,565.,my));
      transformed.xz += .001*radial*weight*max(0.,radius/max(length(radial),1.)-1.);
      transformed += .007*objectNormal*(1.-smoothstep(48.,88.,my));
      transformed.y = max(0.,transformed.y);
    }
    if (mwTop > .5 && my > 990.) {
      float cuff = dot(vec3(488.-mx,my-1082.,207.-mwPoint.z), vec3(.507,.480,.717));
      float sleeve = smoothstep(208.,300.,mx)*smoothstep(10.,36.,cuff);
      if (mwStyle == 4.) sleeve *= 1.-smoothstep(118.,154.,dot(vec2(mx-188.,1400.-my),vec2(.656,.755)));
      float ease = mwStyle <= 3. ? 10. : (mwStyle == 5. ? 13. : 5.);
      transformed += .001*objectNormal*ease*max(sleeve,1.-smoothstep(180.,230.,mx))*
        smoothstep(993.,1050.,my)*(1.-smoothstep(1420.,1470.,my));
    }
  }
`;

const cloth = `
  uniform vec3 mwCoat, mwPants, mwShirt, mwAccent, mwShoe;
  float mwLine(float d, float width) {
    float aa = max(.35,.55*fwidth(d));
    return 1.-smoothstep(width-aa,width+aa,abs(d));
  }
  float mwRepeat(float x, float spacing, float width) {
    float d = abs(mod(x+.5*spacing,spacing)-.5*spacing);
    float aa = max(.35,.55*fwidth(x));
    return (1.-smoothstep(width-aa,width+aa,d))*(1.-smoothstep(.18,.48,aa/spacing));
  }
  vec3 mwJacket(vec3 p, float cuff) {
    float x = abs(p.x), h = 1469.-p.y;
    float front = smoothstep(8.,55.,p.z)*(1.-smoothstep(165.,205.,x));
    float arm = smoothstep(205.,245.,x);
    float stripe = mwRepeat(p.x+.31*p.z,14.,.55);
    vec3 coat = mwCoat;
    if (mwStyle <= 3.) {
      bool doubleRow = mwStyle == 2.;
      bool dinner = mwStyle == 3.;
      float opening = (doubleRow ? 77.-.28*h : 72.-.235*h);
      float edge = x-opening;
      float notch = smoothstep(86.,107.,h)*(1.-smoothstep(107.,115.,h));
      float width = dinner ? 37.+15.*sin(.011*h) : (doubleRow ? 66. : 51.)-21.*notch;
      float lapel = mwLine(edge-.5*width,.5*width)*(1.-smoothstep(280.,340.,h));
      if (doubleRow) coat *= 1.+.42*stripe;
      vec3 panel = mix(coat,dinner ? mwAccent : mwCoat*1.26,lapel);
      panel *= 1.-.42*mwLine(edge-width,1.4)*step(h,315.);
      panel += mwCoat*.28*mwLine(edge-width+3.,.85)*step(h,315.);
      vec3 shirt = mwShirt*(1.-.13*mwLine(x,3.));
      float tie = dinner ? 0. : mwLine(x,9.+.055*(h-45.))*step(33.,h);
      shirt = mix(shirt,mwAccent*(1.+.16*mwRepeat(h-.48*p.x,19.,1.)),tie);
      shirt *= .76+.24*smoothstep(0.,dinner?59.:83.,h);
      panel = mix(panel,shirt,1.-smoothstep(-1.,1.,edge));
      float closure = doubleRow ? 44. : 0.;
      panel *= 1.-.5*mwLine(p.x-closure-6.,1.4)*smoothstep(278.,300.,h);
      float button = mwLine(length(vec2(x-closure,min(abs(h-316.),abs(h-398.)))),6.);
      panel = mix(panel,doubleRow ? vec3(.55,.34,.13) : vec3(.011,.012,.016),button);
      float welt = h-151.+.14*(p.x-113.);
      float pocket = mwLine(p.x-113.,34.);
      panel = mix(panel,mwShirt,pocket*mwLine(welt+6.,5.)*step(0.,p.x));
      panel *= 1.-.46*pocket*mwLine(welt,2.);
      panel *= 1.-.36*mwLine(x-113.,36.)*mwLine(h-374.-.11*x,2.);
      coat = mix(coat,panel,front);
      coat = mix(coat,mwShirt,arm*(1.-smoothstep(24.,26.,cuff)));
      coat *= 1.-.34*arm*mwLine(cuff-28.,1.5);
    } else if (mwStyle == 4.) {
      float placket = mwLine(x,13.)*step(h,147.);
      coat = mix(coat,mwAccent,front*placket);
      coat = mix(coat,mwShirt,front*placket*mwLine(x,3.)*mwRepeat(h-60.,34.,3.));
      float hem = dot(vec2(x-188.,1400.-p.y),vec2(.656,.755));
      coat = mix(coat,mwShirt,arm*mwLine(hem-145.,2.));
    } else if (mwStyle == 5.) {
      float rib = max(smoothstep(416.,420.,h)*(1.-arm),arm*(1.-smoothstep(58.,61.,cuff)));
      coat = mix(coat,mwAccent*(1.+.22*mwRepeat(p.x+.4*p.z,5.,1.)),rib);
      float zip = x-max(0.,67.-.47*h);
      coat = mix(coat,mwShirt,front*(1.-smoothstep(-1.,1.,zip)));
      coat = mix(coat,vec3(.54,.40,.23),front*mwLine(zip,2.));
      coat = mix(coat,mwAccent,front*mwLine(x-112.+.44*(h-332.),5.)*mwLine(h-332.,49.));
    } else {
      coat = mix(coat,mwShirt,mwRepeat(h,38.,6.)*smoothstep(85.,91.,h));
      coat = mix(coat,mwAccent,mwLine(h-77.,2.));
      coat = mix(coat,mwShirt,max(arm*(1.-smoothstep(42.,45.,cuff)),mwLine(h,14.)));
    }
    return coat;
  }
  vec3 mwTrousers(vec3 p) {
    float x = abs(p.x), y = p.y;
    float crease = x-(203.-.10*y);
    float leg = 1.-smoothstep(695.,830.,y);
    float front = smoothstep(33.,72.,p.z);
    float shade = 1.+leg*front*(.22*mwLine(crease-2.,2.)-.26*mwLine(crease+2.,2.));
    shade -= .31*mwLine(p.z-15.,1.6)*smoothstep(34.,55.,crease);
    shade -= .4*mwLine(x-112.-.5*(960.-y),2.)*front*smoothstep(836.,870.,y);
    shade -= .28*mwLine(y-116.,1.6);
    if (mwStyle == 2.) shade += .42*mwRepeat(crease,14.,.55)*leg;
    vec3 pants = mwPants*shade;
    if (y > 964.) pants = mix(mwShoe*.62,vec3(.37,.30,.19),front*mwLine(x,19.)*mwLine(y-981.,10.));
    vec3 shoe = mwShoe*(.55+.45*smoothstep(10.,14.,y));
    return mix(shoe,pants,smoothstep(92.,95.,y));
  }
`;

function patch(material, part, uniforms) {
  const trousers = part === 'body' ? 'mwBottom > .5 && mp.y < 1000. && mx < 260.' : String(part === 'bottom');
  const sleeves = part === 'body'
    ? 'mwTop > .5 && ((mp.y > 1000. && mx > 190. && cuff > 12. && mwStyle != 4.) || (mp.y > 1440. && mp.y < collarLine))'
    : String(part === 'top');
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-male-wardrobe-v1-' + part;
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    // Tuck the training mesh boundary inside the shoulder instead of raising
    // the open edge above it. The folded collar covers the front opening.
    const neckline = part==='top' ? `
      if(mwStyle>.5 && mwTop>.5){
        float seam=smoothstep(1460.,1470.,mwPoint.y);
        transformed.x*=1.-.047*seam;
        transformed.z=mix(transformed.z,.021,.10*seam);
        transformed.y-=.002*seam;
      }` : '';
    shader.vertexShader = declarations + shader.vertexShader.replace('#include <begin_vertex>', '$&\n' + fit+neckline);
    shader.fragmentShader = declarations + cloth + shader.fragmentShader.replace('#include <lights_physical_fragment>', `
      {
        vec3 mp = mwPoint;
        float mx = abs(mp.x);
        // The rear yoke continues to the neck seam. Only scoop the front
        // opening, where the button stand sits lower than the back collar.
        float collarLine = 1494.-34.*smoothstep(23.,69.,mp.z)*(1.-smoothstep(38.,87.,mx));
        float cuff = dot(vec3(488.-mx,mp.y-1082.,207.-mp.z),vec3(.507,.480,.717));
        if (mwStyle > .5) {
          bool pants = ${trousers};
          bool jacket = ${sleeves};
          // Carry the suit skirt onto the hip shell with rounded front quarters.
          float hem = 873. + max(0.,42.-mx)*smoothstep(68.,118.,mp.z);
          if (pants && mwTop > .5 && mwStyle <= 3. && mp.y > hem) jacket = true;
          if (pants || jacket) {
            diffuseColor.rgb = jacket ? mwJacket(mp,cuff) : mwTrousers(mp);
            roughnessFactor = pants && mp.y < 94. ? .38 : (mwStyle == 3. ? .56 : .81);
            metalnessFactor = 0.;
          }
        } else if (mwBottom > .5 && ${part === 'body' ? 'mp.y > 575. && mp.y < 999. && mx < 225.' : 'false'}) {
          diffuseColor.rgb = mwPants;
        }
      }
      #include <lights_physical_fragment>
    `);
  };
  material.needsUpdate = true;
}

export function createMaleWardrobe(body, pieces) {
  const top=pieces.TrainingTop.garments[0],collars=new Map();
  let collar;
  const uniforms = { mwStyle: {value: 0}, mwTop: {value: 0}, mwBottom: {value: 0} };
  const palette = ['mwCoat','mwPants','mwShirt','mwAccent','mwShoe'];
  for (const key of palette) uniforms[key] = {value: new Color()};
  for (const material of body) patch(material, 'body', uniforms);
  const originals = new Map();
  for (const [name, piece] of Object.entries(pieces)) {
    const materials = new Set();
    for (const mesh of piece.garments) {
      originals.set(mesh, mesh.material);
      for (const m of [mesh.material].flat()) if (m.name === name + '_Fabric') materials.add(m);
    }
    for (const m of materials) patch(m, name === 'TrainingTop' ? 'top' : 'bottom', uniforms);
  }
  return {
    bindLeather(material){uniforms.mwShoe.value=material.color;},
    select(name) {
      const index = maleStyles.indexOf(name);
      collar?.removeFromParent();
      if(!collars.has(name))collars.set(name,makeCollar(top,index,looks[name]));
      collar=collars.get(name);
      if(collar)top.add(collar);
      uniforms.mwStyle.value = index;
      for (const [mesh, material] of originals) mesh.material = material;
      if (index) palette.forEach((key,i) => uniforms[key].value.setHex(looks[name][i]));
    },
    toggle(name, visible) {
      uniforms[name === 'TrainingTop' ? 'mwTop' : 'mwBottom'].value = Number(Boolean(visible));
      if (!uniforms.mwStyle.value) {
        const shorts = pieces.TrainingShorts.garments[0].material;
        const fabric = [shorts].flat().find(m => m.name === 'TrainingShorts_Fabric') ?? shorts;
        if (fabric.color) uniforms.mwPants.value.copy(fabric.color);
      }
    }
  };
}

