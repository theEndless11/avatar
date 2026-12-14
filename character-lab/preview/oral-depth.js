import {portraitFrame} from './portrait-shape.js';
import {PlaneGeometry,Mesh,MeshBasicMaterial,DoubleSide,Vector3} from './vendor/three.module.js';

// Local cavity occlusion follows the head even under bright frontal lighting.
// Use the undeformed surface to keep the falloff attached to teeth and gums.
export function bindOralDepth(model){
  const frame=portraitFrame(model);
  if(!frame)return;
  const seen=new Set();
  model.traverse(mesh=>{
    const lower=/LowerTeeth/.test(mesh.parent?.name)||/LowerTeeth/.test(mesh.name);
    if(lower&&mesh.material?.name==='Female enamel')mesh.material=mesh.material.clone();
    const m=mesh.material;
    if(!m||seen.has(m))return;
    const mode={'Female enamel':'enamel','Dental texture':'gum','Tongue texture':'tongue','Female skin':'skin'}[m.name];
    if(!mode)return;
    seen.add(m);
    const old=m.onBeforeCompile,key=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>key+'-oral-depth-'+mode+lower;
    m.onBeforeCompile=function(shader,renderer){
      old.call(this,shader,renderer);
      shader.uniforms.oralOrigin={value:frame.origin};
      shader.uniforms.oralUnit={value:frame.unit};
      shader.vertexShader='varying vec3 oralPoint; uniform vec3 oralOrigin; uniform float oralUnit;\n'+
        shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        oralPoint=(position-oralOrigin)/oralUnit;`);
      const shade={
        enamel:`float exposure=smoothstep(110.,136.,oralPoint.z)*(1.-.88*smoothstep(8.,24.,ox));
          outgoingLight*=vec3(1.,.925,.83)*(.025+${lower?'.47':'.78'}*exposure*exposure);`,
        gum:'outgoingLight*=vec3(.18,.073,.061)*(.18+.82*smoothstep(109.,138.,oralPoint.z));',
        tongue:'outgoingLight*=vec3(.29,.145,.14)*(.18+.82*smoothstep(93.,126.,oralPoint.z));',
        skin:`float inside=(1.-smoothstep(136.,146.,oralPoint.z+.018*ox*ox))*smoothstep(85.,119.,oralPoint.z)
            *(1.-smoothstep(18.,27.,ox))*(1.-smoothstep(6.,13.,abs(oralPoint.y+4.)));
          outgoingLight*=mix(vec3(1.),vec3(.16,.044,.04),inside);`
      }[mode];
      shader.fragmentShader='varying vec3 oralPoint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
        'float ox=abs(oralPoint.x);\n'+shade+'\n#include <opaque_fragment>');
    };
    m.needsUpdate=true;
  });
  // Close the rear and lateral sight lines through the dental arch. Convert
  // from the neutral mesh frame to head space once, before animation starts.
  const head=model.getObjectByName('head'),teeth=model.getObjectByName('Female_UpperTeeth');
  if(!head||!teeth||head.getObjectByName('Oral lining'))return;
  const g=new PlaneGeometry(1,1,32,6),p=g.attributes.position,v=new Vector3();
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*2,y=p.getY(i)*2;
    v.set(x*27,-8+19*y,86+43*x*x-4*y*y).multiplyScalar(frame.unit).add(frame.origin);
    head.worldToLocal(teeth.localToWorld(v));
    p.setXYZ(i,v.x,v.y,v.z);
  }
  const lining=new Mesh(g,new MeshBasicMaterial({color:0x2c0e14,side:DoubleSide,toneMapped:false}));
  lining.name='Oral lining';
  head.add(lining);
  const surface=[];
  model.traverse(mesh=>{
    const d=mesh.morphTargetDictionary;
    if(d?.LowerLipRoll!==undefined&&d.UpperInnerLip!==undefined)surface.push(mesh);
  });
  // Reuse the authored front-lip roll as the jaw drops. Do this after
  // articulation so it never feeds back into the F/V exposure controller.
  return jaw=>{
    for(const mesh of surface){
      const d=mesh.morphTargetDictionary,w=mesh.morphTargetInfluences;
      const free=(1-w[d.LipSeal])*(1-w[d.LowerLipRoll]);
      const round=w[d.LipPucker];
      const cover=Math.min(1,jaw*1.65+round*.37)*free;
      w[d.LowerLipRoll]+=cover;
      w[d.UpperInnerLip]+=Math.min(.23,jaw*.53)*(1-round)*free*(1-w[d.UpperInnerLip]);
    }
  };
}
