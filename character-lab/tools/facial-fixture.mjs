import {readFileSync} from 'node:fs';
import * as T from '../preview/vendor/three.module.js';

// Extract position and sparse displacement streams without a browser or GPU.
export function facialFixture(id){
  const bytes=readFileSync(new URL('../output/'+id+'/'+(id==='combined-lab'?id:'female-lab')+'.glb',import.meta.url));
  const length=bytes.readUInt32LE(12),base=length+28;
  const doc=JSON.parse(bytes.toString('utf8',20,20+length));
  function offset(a){return base+(doc.bufferViews[a.bufferView].byteOffset||0)+(a.byteOffset||0);}
  function read(index){
    const a=doc.accessors[index];
    const array=new Float32Array(3*a.count);
    if(a.bufferView!==undefined)for(let j=0;j<array.length;j++)array[j]=bytes.readFloatLE(offset(a)+4*j);
    if(a.sparse){
      const {indices,values,count}=a.sparse;
      const size=({5121:1,5123:2,5125:4})[indices.componentType];
      for(let i=0;i<count;i++){
        const n=bytes.readUIntLE(offset(indices)+size*i,size);
        for(let j=0;j<3;j++)array[n*3+j]=bytes.readFloatLE(offset(values)+12*i+4*j);
      }
    }
    return new T.BufferAttribute(array,3);
  }
  const root=new T.Group();
  for(const mesh of doc.meshes)for(const p of mesh.primitives){
    if(!p.targets)continue;
    const g=new T.BufferGeometry();
    g.setAttribute('position',read(p.attributes.POSITION));
    g.morphTargetsRelative=true;
    g.morphAttributes.position=p.targets.map((t,i)=>Object.assign(read(t.POSITION),{name:mesh.extras.targetNames[i]}));
    const object=new T.Mesh(g);
    object.name=mesh.name;
    root.add(object);
  }
  return root;
}
