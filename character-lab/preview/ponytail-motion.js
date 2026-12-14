import {MathUtils, Matrix3, Matrix4, Quaternion, Vector3, Vector4} from './vendor/three.module.js';
import {createStrandPhysics} from './strand-physics.js';
import {resolveJoint} from './joint-profile.js';

// Move only the free end of the ponytail. The scalp and tie remain skinned.
export function createPonytailMotion(model) {
  const mesh=model.getObjectByName('HoneyPonytail');
  const data=mesh?.geometry.userData;
  const head=mesh?.skeleton?.bones[data.headIndex] ?? resolveJoint(model,'head');
  if (!head || !Number.isInteger(data?.tailStart)) return null;
  const bind=mesh.bindMatrix || new Matrix4();
  const height=mesh.geometry.attributes.position;
  const axis=data.tailFrame ? new Vector3().fromArray(data.tailFrame).multiplyScalar(1000) : new Vector3(1,0,0);
  const lateral={value:axis.clone()};
  const up=new Vector4(0,1,0,0).applyMatrix4(bind.clone().transpose());
  const point=new Vector3();
  let bottom=Infinity, top=-Infinity;
  for (let i=mesh.geometry.userData.tailStart;i<height.count;i++) {
    const y=point.fromBufferAttribute(height,i).applyMatrix4(bind).y;
    bottom=Math.min(bottom,y);
    top=Math.max(top,y);
  }
  if (!(top > bottom)) return null;
  const strands=createStrandPhysics(mesh.geometry);
  const bend={value:0};
  const material=mesh.material;
  const original=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer) {
    original.call(this,shader,renderer);
    shader.uniforms.tailBend=bend;
    shader.uniforms.tailAxis=lateral;
    shader.uniforms.tailUp={value:up};
    if (strands) {
      shader.vertexShader='attribute vec3 strandOffset;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        if (gl_VertexID >= ${data.tailStart}) transformed += strandOffset;`);
      return;
    }
    shader.vertexShader='uniform float tailBend; uniform vec3 tailAxis; uniform vec4 tailUp;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      if (gl_VertexID >= ${mesh.geometry.userData.tailStart}) {
        float freeEnd=1.0-smoothstep(${bottom.toFixed(6)},${(top-.15*(top-bottom)).toFixed(6)},dot(tailUp,vec4(position,1.0)));
        transformed += tailAxis*freeEnd*tailBend;
      }`);
  };
  material.customProgramCacheKey=()=>`tail-${mesh.geometry.uuid}`;
  material.needsUpdate=true;
  const current=new Quaternion(),previous=new Quaternion(),diff=new Quaternion();
  const lastPosition=new Vector3(), translation=new Vector3(), angular=new Vector3();
  const skin=new Matrix4(), rotation=new Quaternion(), toBind=new Matrix3();
  const inverseBind=mesh.skeleton?.boneInverses[data.headIndex] ?? new Matrix4();
  let speed=0,ready=false;
  function reset(){bend.value=speed=0;ready=false;strands?.reset();}
  function update(dt) {
    lateral.value.copy(axis).multiplyScalar(data.rigidTail ? 0 : 1);
    if (dt>.25) return reset();
    if (!(dt>0)) return;
    head.getWorldQuaternion(current);
    diff.copy(current).multiply(previous.invert());
    const yaw=ready ? 2*Math.sign(diff.w)*diff.y/dt : 0;
    if (strands) {
      point.setFromMatrixPosition(head.matrixWorld);
      if (ready && !data.rigidTail) {
        // Undo the posed head transform so input and curves share bind axes.
        skin.multiplyMatrices(head.matrixWorld,inverseBind);
        toBind.setFromMatrix4(skin).invert();
        rotation.setFromRotationMatrix(skin.extractRotation(skin)).invert();
        angular.set(diff.x,diff.y,diff.z).multiplyScalar(2*Math.sign(diff.w)/dt).applyQuaternion(rotation);
        translation.subVectors(point,lastPosition).applyMatrix3(toBind).multiplyScalar(1000/dt);
        strands.update(dt,angular,translation);
      }
      lastPosition.copy(point);
    }
    previous.copy(current);
    ready=true;
    const target=MathUtils.clamp(-.018*yaw,-.012,.012);
    const n=Math.ceil(dt*120), h=dt/n;
    for (let i=0;i<n;i++) {
      speed+=(125*(target-bend.value)-13*speed)*h;
      bend.value=MathUtils.clamp(bend.value+speed*h,-.014,.014);
    }
  }
  return {update,reset,get offset(){return bend.value;}};
}
