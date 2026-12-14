import {readFileSync} from 'node:fs';
import {readManifest} from './preview/rig-profile.js';
export function strippedBody(){
  const src=readFileSync(new URL('./output/female-lab/female-lab.glb',import.meta.url));
  const {meshes,accessors,bufferViews,buffers}=readManifest(src.buffer);
  const primitives=meshes[5].primitives.map(({attributes:{POSITION,NORMAL},indices})=>({attributes:{POSITION,NORMAL},indices}));
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,translation:[1,2,3],name:'head'}],
    meshes:[{primitives}],accessors,bufferViews,buffers};
  const json=Buffer.from(JSON.stringify(doc));
  const size=Math.ceil(json.length/4)*4,tail=src.subarray(20+src.readUInt32LE(12));
  const out=Buffer.alloc(20+size+tail.length,32);
  src.copy(out,0,0,20);out.writeUInt32LE(out.length,8);out.writeUInt32LE(size,12);
  json.copy(out,20);tail.copy(out,20+size);
  return out.buffer;
}

