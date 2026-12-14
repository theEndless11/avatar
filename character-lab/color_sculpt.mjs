// Material-only pass on the sparse fitted mesh, preserving the original GLB.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = new URL('./output/candidate-review/824559fa313d/front-fit/', import.meta.url)
const source = readFileSync(new URL('sculpt-fit.glb',root))
const end = 20 + source.readUInt32LE(12)
const gltf = JSON.parse(source.subarray(20,end))
const binary = Buffer.from(source.subarray(end))
const tint = {
  'Frontal portrait':[.96,.90,.86],
  'Temple cheeks and ears':[.96,.90,.86],
  'Midnight blue':[.52,.56,.77],
  'Swept hair':[1,.95,1],
}
for(const material of gltf.materials){
  const pbr = material.pbrMetallicRoughness
  if(tint[material.name]) pbr.baseColorFactor=[...tint[material.name],1]
  if(material.name==='Ice blue') material.emissiveFactor=[.015,.19,.44]
  if(material.name==='Individual hairs') pbr.roughnessFactor=.55
}
function array(index,chunk=binary){
  const a=gltf.accessors[index], v=gltf.bufferViews[a.bufferView]
  assert(a.type==='VEC3' && a.componentType===5126 && !v.byteStride)
  return new Float32Array(chunk.buffer,chunk.byteOffset+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*3)
}
const changed=new Set()
for(const mesh of gltf.meshes) for(const p of mesh.primitives){
  const mat=gltf.materials[p.material].name
  if(!['Individual hairs','Warm skin'].includes(mat))continue
  const index=p.attributes.COLOR_0
  assert(!changed.has(index))
  changed.add(index)
  const c=array(index),pos=array(p.attributes.POSITION)
  for(let i=0;i<c.length;i+=3){
    if(mat==='Warm skin'){
      const neck=mesh.name==='Neck'
      const light=neck?1.17:1.06
      c[i]*=light
      c[i+1]*=light*1.05
      c[i+2]*=light*1.16
    }else{
      const key=Math.min(1,Math.max(0,(pos[i]+.54)*.94))
      const highlight=Math.min(1,Math.max(0,c[i]*2.25))
      const gain=.90+key*.47+highlight*.11
      c[i]*=gain
      c[i+1]*=gain*1.03
      c[i+2]*=gain*1.24
    }
    for(let k=i;k<i+3;k++)c[k]=Math.min(1,c[k])
  }
}
for(const mesh of gltf.meshes)for(const p of mesh.primitives){
  assert.deepEqual(array(p.attributes.POSITION),array(p.attributes.POSITION,source.subarray(end)))
}
const json=Buffer.from(JSON.stringify(gltf))
const padded=Buffer.alloc((json.length+3)&~3,32)
json.copy(padded)
const header=Buffer.from(source.subarray(0,20))
header.writeUInt32LE(padded.length,12)
header.writeUInt32LE(20+padded.length+binary.length,8)
writeFileSync(new URL('sculpt-color.glb',root),Buffer.concat([header,padded,binary]))
