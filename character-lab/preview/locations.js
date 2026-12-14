import * as T from 'three';
import {randomStream,grain} from './world-surfaces.js';
import {seat} from './seated-poses.js';

export const locations={home:'Apartment',harbor:'Meridian Quay',summit:'Larch Lake',orbit:'Kepler Station'};

// Distant scenery remains at optical infinity. The deck, rail, bench and passing
// objects are in metres, so moving around them produces real parallax.
export function createLocation(scene,id,shadows=false){
  if(!Object.hasOwn(locations,id)||id==='home')throw Error('Unknown outdoor location');
  const lake=id==='summit',space=id==='orbit',rand=randomStream(420);
  const group=new T.Group();
  group.name=locations[id];
  const vista=new T.TextureLoader().load(new URL('./vista-'+id+'.png',import.meta.url).href);
  vista.colorSpace=T.SRGBColorSpace;
  vista.wrapS=T.MirroredRepeatWrapping;
  const tint=new T.Color(),clock={value:0};
  const sky=new T.Mesh(new T.SphereGeometry(30,48,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{vista:{value:vista},tint:{value:tint},space:{value:space},seconds:clock},
    vertexShader:`varying vec3 d;
      void main(){d=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
    fragmentShader:`varying vec3 d;uniform sampler2D vista;uniform vec3 tint; uniform bool space; uniform float seconds;
      void main(){
        vec3 v=normalize(d);
        float elevation=.65+asin(clamp(v.y,-1.,1.))*1.69;
        // Compress the last part of the sky into the remaining texture
        // instead of dragging the last row of pixels across the zenith.
        float top=max(0.,elevation-.82);
        float bottom=max(0.,.18-elevation);
        float height=clamp(elevation,.18,.82)+.18*(exp(-bottom/.18)-exp(-top/.18));
        vec2 uv=vec2(.5+atan(v.x,-v.z)*.95493,height);
        if(space) uv.x+=.016*sin(seconds*.041);
        vec3 rgb=texture2D(vista,uv).rgb;
        rgb=mix(rgb,vec3(.007,.015,.032),smoothstep(1.,1.56,elevation));
        rgb*=1.-.85*smoothstep(.0,.27,-elevation);
        gl_FragColor=vec4(rgb*tint,1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;sky.renderOrder=-100;
  group.add(sky);
  const metal=space?0x536078:lake?0x49372b:0x213143,accent=lake?0xffcd83:space?0xcdefff:0x6ef4ff;
  const wood=grain(true);
  wood.wrapS=wood.wrapT=T.RepeatWrapping;
  wood.repeat.set(6,1);
  const structure=new T.MeshStandardMaterial({roughness:.49,metalness:.23});
  const planks=new T.MeshStandardMaterial({map:wood,roughness:.67});
  const lit=new T.MeshBasicMaterial({toneMapped:false});
  const cube=new T.BoxGeometry();
  const batches=new Map();
  function box(x,y,z,w,h,d,color,mat=structure,tilt=0){
    if(!batches.has(mat))batches.set(mat,[]);
    batches.get(mat).push({x,y,z,w,h,d,color,tilt});
  }
  function flush(parent){
    const o=new T.Object3D();
    for(const [mat,items] of batches){
      const mesh=new T.InstancedMesh(cube,mat,items.length);
      items.forEach(({x,y,z,w,h,d,color,tilt},i)=>{
        o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.z=tilt;o.updateMatrix();
        mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,new T.Color(color));
      });
      parent.add(mesh);
    }
    batches.clear();
  }

  box(0,-.13,1,16,.16,10,0x101920);
  if(lake){
    for(let i=0;i<50;i++)box(0,-.03,-3.9+i*.2,16,.06,.195,new T.Color(0xad8261).multiplyScalar(.78+.27*rand()),planks);
  }else{
    const tile=new T.MeshStandardMaterial({color:space?0x414a60:0x38485b,roughness:.4});
    tile.onBeforeCompile=s=>{
      s.uniforms.reflection={value:vista};
      s.fragmentShader='uniform sampler2D reflection;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 r=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec2 uv=vec2(.5+atan(r.x,-r.z)*.955,.51+r.y*.68);
        outgoingLight+=texture2D(reflection,uv).rgb*.13*pow(1.-abs(r.y),2.);
        #include <opaque_fragment>`);
    };
    for(let i=-8;i<8;i++)for(let j=-4;j<6;j++)
      box(i+.5,-.03,j+.5,.996,.06,.996,new T.Color().multiplyScalar(.85+.18*rand()),tile);
    for(const z of [-1.79,2.82]){
      box(0,.002,z,16,.003,.072,metal);
      for(let i=-8;i<8;i++)box(i+.5,.004,z,.91,.002,.014,accent,lit);
    }
  }
  // Shared seat anchors keep the same IK solution across every location.
  for(const side of [-1,1]){
    box(seat.x+.86*side,.185,seat.z,.09,.37,.41,metal);
    box(seat.x+.86*side,.597,seat.z-.27,.048,.54,.045,metal);
  }
  for(let i=0;i<5;i++)box(seat.x,seat.height-.04,seat.z-.23+i*.115,2.18,.08,.109,lake?0xb27c50:0x495568,lake?planks:structure);
  for(let i=0;i<3;i++)box(seat.x,.59+i*.104,seat.z-.29,2.18,.09,.06,lake?0x946342:metal,lake?planks:structure);
  box(seat.x,.342,seat.z+.19,1.88,.013,.02,accent,lit);
  for(let i=-4;i<=4;i++){
    const x=i*1.94;
    box(x,.39,-3.73,.064,.78,.072,metal);
    box(x,.78,-3.73,.079,.022,.081,accent,lit);
    if(space){
      box(x,2.65,-3.86,.095,5.3,.15,metal);
      box(x+.055,2.25,-3.81,.011,4.5,.02,accent,lit);
    }
  }
  box(0,.8,-3.73,16,.038,.064,metal);
  for(let i=1;i<=3;i++)box(0,i*.21,-3.73,16,.008,.009,metal);
  if(!lake)box(0,.771,-3.695,16,.009,.01,accent,lit);
  for(const x of [-6,-3,3,6]){
    if(space){
      box(x,3.2,-3.62,.19,2.5,.25,metal,structure,x<0?-.65:.65);
      box(x,3.1,-3.48,.038,2.13,.02,accent,lit,x<0?-.65:.65);
    }else{
      const h=lake?.98:2.92;
      box(x,h/2,-3.33,.093,h,.093,metal);
      box(x,h,-3.33,.132,.27,.132,accent,lit);
      box(x,h+.145,-3.33,.175,.04,.175,metal);
    }
  }
  flush(group);
  if(shadows){
    // Draw the shadow only on the deck so the close-up face stays clean.
    const receiver=new T.Mesh(new T.PlaneGeometry(16,10),new T.ShadowMaterial({opacity:.36,color:0x111523}));
    receiver.rotation.x=-Math.PI/2;receiver.position.set(0,.006,1);
    receiver.receiveShadow=true;
    group.add(receiver);
    for(const mesh of group.children)if(mesh.isInstancedMesh&&mesh.material===structure)mesh.castShadow=true;
  }
  const moving=new T.Group();
  if(space){
    box(0,0,0,.78,.78,1.32,0xa7bad0);
    for(const sign of [-1,1]){
      box(1.8*sign,0,0,3,.05,.06,metal);
      for(let i=0;i<5;i++)box(sign*(.92+i*.53),0,0,.5,1.12,.035,0x335489);
      box(3.24*sign,0,0,.042,.064,.08,accent,lit);
    }
  }else{
    // Electric ferry on the river, small sailing boat on the lake.
    box(0,0,0,2.7,.18,.59,lake?0x632d17:metal);
    if(lake){
      box(0,.87,0,.022,1.74,.022,metal);
      const sail=new T.BufferGeometry();
      sail.setAttribute('position',new T.Float32BufferAttribute([.03,.17,0,1.16,.17,0,.03,1.75,0,-.035,.17,0,-.82,.17,0,-.035,1.5,0],3));
      moving.add(new T.Mesh(sail,new T.MeshBasicMaterial({color:0xfff0d2,side:T.DoubleSide})));
    }else{
      box(0,.21,0,2.34,.29,.5,0x263345);
      for(let i=-5;i<=5;i++)box(.19*i,.23,.26,.165,.129,.012,0xffd9a0,lit);
      box(0,.38,0,2.41,.026,.57,accent,lit);
      box(.32,.48,0,.49,.19,.38,metal);
    }
  }
  flush(moving);group.add(moving);
  const count=space?170:lake?120:1100;
  const drops=new T.BufferGeometry(),coords=new Float32Array(count*(lake||space?3:6));
  for(let i=0;i<coords.length;i+=lake||space?3:6){
    coords.set([rand()*22-11,rand()*7,-rand()*11-1],i);
    if(!lake&&!space)coords.set(coords.subarray(i,i+3),i+3);
  }
  drops.setAttribute('position',new T.BufferAttribute(coords,3));
  const dust=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{seconds:clock,fall:{value:space?0:lake?.28:4.8},tint:{value:new T.Color(lake?0xffc178:accent)}},
    vertexShader:`uniform float seconds,fall;
      void main(){vec3 p=position;
        p.y=mod(p.y-seconds*fall,7.);
        if(fall>1.)p.y+=.069*float(gl_VertexID%2);
        p.x+=fall>1.?p.y*.12:sin(seconds*.7+p.z)*.63;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp(31./gl_Position.w,1.,5.);}`,
    fragmentShader:`uniform vec3 tint;uniform float fall;
      void main(){gl_FragColor=vec4(tint,fall>1.?.17:.67);
        #include <colorspace_fragment>
      }`
  });
  group.add(space||lake?new T.Points(drops,dust):new T.LineSegments(drops,dust));
  const fill=new T.HemisphereLight(lake?0xffeddc:0xc9dfff,0xffd2bc,1.28);
  const key=new T.DirectionalLight(),rim=new T.DirectionalLight(lake?0xffbd74:0x74cbff,2.1);
  key.position.set(-3,3,4);rim.position.set(3,2,-4);
  if(shadows){
    key.castShadow=true;key.shadow.mapSize.set(1024,1024);
    Object.assign(key.shadow.camera,{left:-4,right:4,bottom:-4,top:4,near:.15,far:13});
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias=.008;key.shadow.bias=-.0003;
    group.add(key.target);
  }
  group.add(fill,key,rim);
  scene.add(group);
  function setTime(mode){
    const night=mode==='night',warm=mode==='sunset';
    tint.setHex(night?0x879ad3:warm?0xffc6ac:0xffffff);
    fill.intensity=night?.74:1.42;
    key.color.setHex(night?0xc1d7ff:warm?0xffb67d:0xfff3ec);
    key.intensity=night?1.55:2.03;
  }
  function update(dt,actor){
    if(shadows&&actor){
      key.target.position.copy(actor);
      key.position.set(actor.x-3,actor.y+3,actor.z+4);
    }
    const t=clock.value+=dt;
    moving.position.set((t*(space?.51:lake?.42:1.26)+16)%42-21,space?2.88+.45*Math.sin(t*.42):-.43+.032*Math.sin(t*2),-16);
    if(space)moving.rotation.set(.28,t*.09,.35);
    moving.rotation.z=space?.35+.07*Math.sin(t*.6):.035*Math.sin(t);
  }
  update(0);setTime('day');
  return {group,setTime,update,dispose(){
    key.shadow.dispose();
    group.removeFromParent();
    const resources=new Set([vista,wood]);
    group.traverse(o=>{if(o.geometry)resources.add(o.geometry);if(o.material)resources.add(o.material);if(o.isInstancedMesh)o.dispose();});
    resources.forEach(r=>r.dispose());
  }};
}
