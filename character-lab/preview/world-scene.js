import * as T from 'three';
import { mergeGeometries } from './utils/BufferGeometryUtils.js';
import { cityLayer, grain, oakFloor, randomStream } from './world-surfaces.js';

const moods = {
  // Sky fill, bounce, key, practical lights, globe color
  day:    [0xe3efff, 0xffdbba, 1.65, 0xfff1d6, 2.1, .4, 0xfff4da],
  sunset: [0xc9cfff, 0xffaf86, 1.18, 0xffae68, 2.6, 3.2, 0xffdb93],
  night:  [0x92baff, 0xbb8893, .8, 0x91baff, 1.05, 6, 0xffcd83],
};

export function createWorldScene(scene) {
  const group = new T.Group();
  group.name = 'Apartment';
  const rand = randomStream(113);
  const wood = grain(true), weave = grain(false), floor = oakFloor();
  const far = cityLayer(false), near = cityLayer(true);
  const batches = new Map();
  const metal = 0x302e2a, brass = 0xb18a53, ivory = 0xeee1cc;
  const walnut = 0x895331, clay = 0xad5034, moss = 0x455947;
  function finish(name, options = {}) {
    const mat = new T.MeshStandardMaterial({ vertexColors:true, roughness:.78, ...options });
    mat.name = name;
    batches.set(mat, []);
    return mat;
  }
  const matte = finish('Plaster and ceramic');
  const timber = finish('Oiled walnut', { map:wood, roughness:.48 });
  const fabric = finish('Linen', { map:weave });
  const hardware = finish('Satin metal', { metalness:.46, roughness:.34 });
  const foliage = finish('Foliage', { side:T.DoubleSide });
  const bulb = new T.MeshBasicMaterial({ vertexColors:true, toneMapped:false });
  batches.set(bulb, []);

  function mesh(geo, mat, x, y, z) {
    const obj = new T.Mesh(geo,mat);
    obj.position.set(x,y,z);
    group.add(obj);
    return obj;
  }

  // Bake rigid transforms and tint into vertices, then submit one mesh per finish.
  function part(geo, color, mat, x,y,z, rotation = [0,0,0]) {
    geo.rotateX(rotation[0]);
    geo.rotateY(rotation[1]);
    geo.rotateZ(rotation[2]);
    geo.translate(x,y,z);
    const pos = geo.attributes.position, c = new T.Color(color);
    const colors = new Float32Array(pos.count*3);
    for (let i=0; i<pos.count; i++) {
      const factor = mat === bulb ? 1 : .65+.35*Math.min(1,Math.max(0,pos.getY(i)*3));
      colors.set([c.r*factor,c.g*factor,c.b*factor],3*i);
    }
    geo.setAttribute('color',new T.BufferAttribute(colors,3));
    batches.get(mat).push(geo);
  }

  function box(x,y,z,w,h,d,color,mat=matte,r=0,rotation) {
    const n = r ? 6 : 1;
    const g = new T.BoxGeometry(w,h,d,n,n,n);
    if (r) {
      const { position, normal } = g.attributes;
      const v = new T.Vector3(), center = new T.Vector3();
      const max = new T.Vector3(w/2-r,h/2-r,d/2-r), min = max.clone().negate();
      for (let i=0; i<position.count; i++) {
        v.fromBufferAttribute(position,i);
        center.copy(v).clamp(min,max);
        v.sub(center).normalize();
        normal.setXYZ(i,v.x,v.y,v.z);
        v.multiplyScalar(r).add(center);
        position.setXYZ(i,v.x,v.y,v.z);
      }
    }
    part(g,color,mat,x,y,z,rotation);
  }
  function drum(x,y,z,top,bottom,h,color,mat=matte,rotation) {
    part(new T.CylinderGeometry(top,bottom,h,top<.025 ? 8 : 32),color,mat,x,y,z,rotation);
  }
  function ball(x,y,z,w,h,d,color,mat=matte,rotation) {
    part(new T.SphereGeometry(1,24,14).scale(w,h,d),color,mat,x,y,z,rotation);
  }

  // A shared soft contact texture for the feet, pots and larger silhouettes.
  const mask = new Uint8Array(64*64*4);
  for (let i=0; i<4096; i++) {
    const s = ((i%64-31.5)**2 + (Math.floor(i/64)-31.5)**2)/1024;
    mask[i*4+3] = 172*Math.max(0,1-s)**2;
  }
  const fade = new T.DataTexture(mask,64,64);
  fade.magFilter = T.LinearFilter;
  fade.needsUpdate = true;
  const shade = new T.MeshBasicMaterial({map:fade,transparent:true,depthWrite:false});
  batches.set(shade,[]);
  function shadow(x,z,w,d,y=0) {
    part(new T.PlaneGeometry(w,d),0xffffff,shade,x,y+.003,z,[-Math.PI/2,0,0]);
  }

  const ground = mesh(new T.PlaneGeometry(8,9),new T.MeshStandardMaterial({
    map:floor.map,roughness:.53
  }),0,0,.95);
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  for (const [layer,z,width] of [[far,-5.25,9.6],[near,-4.18,8.6]]) {
    mesh(new T.PlaneGeometry(width,width/2),new T.MeshBasicMaterial({
      map:layer.map, toneMapped:false, alphaTest:.45, fog:false
    }),-.15,1.98,z);
  }

  // Deep jambs, divided glass, a recessed curtain track and oak skirting.
  const plaster = 0xe4dbca;
  box(0,3.25,.95,8,.1,9,plaster);
  for (const side of [-1,1]) {
    box(side*4.05,1.6,.95,.1,3.2,9,plaster);
    box(side*3.98,.065,.95,.04,.13,9,walnut,timber);
  }
  box(-3.4,1.6,-3.64,1.2,3.2,.2,plaster);
  box(2.9,1.6,-3.64,2.2,3.2,.2,plaster);
  box(-.5,.15,-3.64,4.6,.3,.2,plaster);
  box(-.5,3.04,-3.64,4.6,.32,.2,plaster);
  for (const x of [-2.78,-1.27,.27,1.78]) {
    box(x,1.59,-3.62,.055,2.6,.125,metal,hardware);
    box(x-.02,1.59,-3.55,.008,2.58,.008,0x887b64,hardware);
  }
  for (const y of [.32,2.85]) box(-.5,y,-3.61,4.6,.06,.14,metal,hardware);
  box(-.5,.285,-3.49,4.75,.055,.34,walnut,timber);
  box(-.5,2.99,-3.38,5.16,.2,.34,plaster);
  for (const x of [-2.83,1.78]) {
    for (let j=0;j<8;j++) {
      drum(x+j*.049-.165,1.48,-3.29+.032*Math.cos(j*3),.048,.064,2.86,
        j%2 ? 0xd6c6af : 0xf5ebde,fabric);
    }
  }

  // Low modular sofa with exposed plinth and separate loose cushions.
  shadow(-1.58,-2.73,3.6,1.85);
  for (const x of [-2.68,-.47]) for (const z of [-3.06,-2.4]) {
    drum(x,.09,z,.042,.031,.18,metal,hardware);
    shadow(x,z,.4,.37);
  }
  box(-1.57,.19,-2.75,2.6,.13,.9,walnut,timber,.04);
  box(-1.57,.24,-2.75,2.63,.12,.96,0xbcaa90,fabric,.06);
  for (const x of [-2.79,-.35]) box(x,.405,-2.75,.23,.54,.97,0xe0d1b6,fabric,.095);
  for (const x of [-2.12,-1.02]) {
    box(x,.355,-2.64,1.095,.18,.76,ivory,fabric,.086);
    box(x,.64,-3.04,1.105,.63,.28,0xeadcc3,fabric,.132,[-.14,0,0]);
  }
  for (const [x,color,angle] of [[-2.45,moss,.19],[-.61,clay,-.22]]) {
    box(x,.672,-2.735,.49,.48,.21,color,fabric,.1,[-.22,angle,angle]);
  }
  box(-2.1,.553,-2.58,.59,.245,.21,0xc28c53,fabric,.095,[-.1,0,-.07]);

  // Travertine pedestal table.
  shadow(-2.19,-1.995,1.04,.76);
  drum(-2.19,.162,-1.995,.125,.195,.324,0x8c6043,timber);
  drum(-2.19,.35,-1.995,.356,.335,.054,0xe1c6a1);
  drum(-2.24,.408,-2,.12,.066,.06,metal,hardware);
  drum(-2.24,.439,-2,.109,.109,.003,0x63503a);

  // Gallery wall and sideboard with fluted doors.
  for (let j=0;j<16;j++) {
    box(3.28+j*.046,1.6,-3.49,.034,3.2,.105,walnut,timber);
  }
  box(2.59,1.85,-3.486,1.13,1.46,.085,metal,hardware);
  box(2.59,1.85,-3.437,1.08,1.41,.018,ivory);
  const disc = (x,y,z,r,color) => part(new T.CircleGeometry(r,56),color,matte,x,y,z);
  disc(2.49,2.07,-3.423,.325,clay);
  disc(2.81,1.805,-3.417,.22,0xd3a25f);
  disc(2.455,1.64,-3.41,.27,0x284c49);
  box(2.455,1.515,-3.405,.54,.25,.008,0x284c49);
  for (let i=0;i<9;i++) box(2.82+i*.023,1.61,-3.4,.009,.42,.007,metal);

  shadow(2.48,-2.97,2.93,1.28);
  for (const x of [1.52,3.43]) for (const z of [-3.18,-2.78]) {
    box(x,.11,z,.055,.22,.055,metal,hardware);
  }
  box(2.48,.45,-2.98,2.28,.56,.595,0x5f3827,timber,.025);
  for (let i=0;i<60;i++) {
    box(1.375+i*.0375,.45,-2.666,.027,.498,.039,walnut,timber);
  }
  box(2.48,.748,-2.98,2.32,.05,.64,0xac774f,timber,.018);
  for (let i=0;i<3;i++) {
    box(2.5,.8+.054*i,-2.94,.465-.04*i,.052,.32,[moss,ivory,clay][i],matte,0,[0,.12*i,0]);
  }
  ball(2.51,1.028,-2.94,.09,.09,.09,brass,hardware);
  drum(3.14,.91,-2.97,.065,.14,.274,0x846451);
  drum(3.14,1.095,-2.97,.057,.065,.11,0x846451);

  // Curved leaves with a raised midrib. The blade bends over its own stem.
  function plant(x,y,z,scale,count) {
    const at = v => y+v*scale;
    drum(x,at(.19),z,.22*scale,.158*scale,.38*scale,0xb77758);
    drum(x,at(.375),z,.228*scale,.228*scale,.044*scale,0xc68a66);
    drum(x,at(.399),z,.214*scale,.214*scale,.008*scale,0x382921);
    shadow(x,z,.99*scale,.94*scale,y);
    for (let i=0;i<count;i++) {
      const a = i*2.4, height = .46+rand()*.97;
      const reach = (.68-.29*height)*scale;
      const dx = Math.cos(a), dz = Math.sin(a);
      const blade = new T.PlaneGeometry(1,1,2,9);
      const pos = blade.attributes.position;
      for (let j=0;j<=9;j++) {
        const t = j/9, s = Math.max(0,(t-.39)/.61);
        const width = (.006+.112*Math.sin(Math.PI*s)**.72)*scale;
        for (let k=-1;k<=1;k++) {
          const out = reach*t**1.55;
          pos.setXYZ(j*3+k+1,dx*out-dz*k*width,
            scale*(height*t-.38*s**3)-Math.abs(k)*width*.31,dz*out+dx*k*width);
        }
      }
      blade.computeVertexNormals();
      part(blade,[0x395d38,0x597544,0x254c39,0x74884e][i%4],foliage,x,at(.39),z);
    }
  }
  plant(-3.35,0,-2.49,1.28,32);
  plant(.93,0,-2.83,.87,21);
  plant(3.42,0,-1.47,.8,18);

  // Opaline pendant and mushroom reading lamp.
  drum(-2.32,2.625,-2.68,.008,.008,1.15,metal,hardware);
  drum(-2.32,2.09,-2.68,.052,.052,.115,brass,hardware);
  ball(-2.32,1.902,-2.68,.197,.197,.197,0xffffff,bulb);
  drum(1.69,.81,-2.98,.12,.135,.07,brass,hardware);
  drum(1.69,.955,-2.98,.023,.023,.29,brass,hardware);
  ball(1.69,1.123,-2.98,.21,.114,.21,0xffffff,bulb);

  for (const [mat,geos] of batches) {
    const combined = mergeGeometries(geos);
    const obj = mesh(combined,mat,0,0,0);
    obj.name = mat.name;
    for (const geo of geos) geo.dispose();
  }
  batches.clear();

  const fill = new T.HemisphereLight();
  const key = new T.DirectionalLight();
  key.position.set(-3,4,2);
  const pendant = new T.PointLight(0xffc18a,1,4.6,2);
  pendant.position.set(-2.32,1.85,-2.68);
  const lamp = new T.PointLight(0xffb675,1,3.8,2);
  lamp.position.set(1.69,1.12,-2.98);
  group.add(fill,key,pendant,lamp);
  scene.add(group);

  let current, disposed = false;
  function setTime(mode) {
    if (disposed || current === mode || !Object.hasOwn(moods,mode)) return;
    const [sky,bounce,ambient,sun,brightness,power,globe] = moods[mode];
    fill.color.setHex(sky);
    fill.groundColor.setHex(bounce);
    fill.intensity = ambient;
    key.color.setHex(sun);
    key.intensity = brightness;
    pendant.intensity = power;
    lamp.intensity = power*.62;
    bulb.color.setHex(globe);
    far.paint(mode);
    near.paint(mode);
    floor.paint(mode);
    current = mode;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    group.traverse(obj => {
      if (!obj.isMesh) return;
      obj.geometry.dispose();
      obj.material.dispose();
    });
    for (const map of [wood,weave,fade,far.map,near.map,floor.map]) map.dispose();
    group.clear();
  }
  setTime('day');
  return {group,setTime,dispose};
}
