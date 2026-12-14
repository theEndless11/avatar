// Check the template contract before enabling rig-specific animation.
// Keep local preview assets in this page's memory, never in persistent storage.
export function readManifest(buffer) {
  const view=new DataView(buffer);
  if(buffer.byteLength<20 || view.getUint32(0,true)!==0x46546c67 ||
     view.getUint32(4,true)!==2 || view.getUint32(8,true)!==buffer.byteLength ||
     view.getUint32(12,true)+20>buffer.byteLength ||
     view.getUint32(16,true)!==0x4e4f534a) throw new Error('Expected a binary glTF 2.0 model.');
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,view.getUint32(12,true))));
}

// Aliases are source name -> template role. Only the JSON header is changed.
// Geometry, animation samplers, skin indices and all other chunks remain intact.
export function remapRig(buffer, supplied) {
  const doc=readManifest(buffer);
  const bindings=supplied ?? doc.asset?.extras?.rigBindings;
  if(bindings===undefined)return buffer;
  const groups=['nodes','materials','clips','targets'];
  const record=x=>x && typeof x==='object' && !Array.isArray(x);
  if(!record(bindings)||Object.keys(bindings).some(k=>!groups.includes(k)))
    throw new Error('Use a binding object with nodes, materials, clips or targets.');
  for (const group of groups) {
    if(!Object.hasOwn(bindings,group))continue;
    const map=bindings[group];
    if(!record(map)||Object.entries(map).some(([a,b])=>!a.trim()||typeof b!=='string'||!b.trim()))
      throw new Error('Invalid name mapping for '+group);
    const used=new Set();
    function rename(names){
      const result=names.map(n=>{
        if(typeof n!=='string'||!Object.hasOwn(map,n))return n;
        used.add(n);
        return map[n];
      });
      for (const dest of new Set(Object.values(map))) {
        if(result.filter(n=>n===dest).length>1)throw new Error('Ambiguous '+group+' binding for '+dest);
      }
      return result;
    }
    if(group==='targets'){
      for(const mesh of doc.meshes??[])if(mesh.extras?.targetNames)
        mesh.extras.targetNames=rename(mesh.extras.targetNames);
    }else{
      const list=doc[group==='clips'?'animations':group]||[];
      const names=rename(list.map(item=>item.name));
      list.forEach((item,i)=>{if(names[i]!==undefined)item.name=names[i];});
    }
    const unknown=Object.keys(map).filter(k=>!used.has(k));
    if(unknown.length)throw new Error('Missing '+group+' in source model — '+unknown.join(', '));
  }
  if(doc.asset?.extras)delete doc.asset.extras.rigBindings;
  const json=new TextEncoder().encode(JSON.stringify(doc));
  const size=4*Math.ceil(json.length/4);
  const rest=new Uint8Array(buffer,20+new DataView(buffer).getUint32(12,true));
  const bytes=new Uint8Array(20+size+rest.length);
  bytes.set(new Uint8Array(buffer,0,20));
  bytes.fill(32,20,20+size);
  bytes.set(json,20);
  bytes.set(rest,20+size);
  const view=new DataView(bytes.buffer);
  view.setUint32(8,bytes.length,true);
  view.setUint32(12,size,true);
  return bytes.buffer;
}
export function inspectRig(gltf) {
  if([...(gltf.images||[]),...(gltf.buffers||[])].some(a=>a.uri && !a.uri.startsWith('data:')))
    throw new Error('Embed textures and buffers in the GLB before importing.');
  const names=new Set((gltf.nodes||[]).map(n=>n.name));
  const morphs=new Set((gltf.meshes||[]).flatMap(m=>m.extras?.targetNames||[]));
  const materials=new Set((gltf.materials||[]).map(m=>m.name));
  const clips=new Set((gltf.animations||[]).map(a=>a.name));
  const bones=new Set((gltf.skins||[]).flatMap(s=>s.joints.map(i=>gltf.nodes[i].name)));
  if(!bones.size)throw new Error('No skeleton found. Transfer skin weights and facial shapes to a rigged template first.');
  const female=names.has('Female_Surface') || bones.has('upperarm01.L');
  const combined=names.has('Aster_Bust') || bones.has('UpperArm_l');
  if(!female&&!combined)throw new Error('Unknown skeleton. This model needs a bone and facial target mapping.');
  const missing=[];
  function need(set,required) { for(const key of required)if(!set.has(key))missing.push(key); }
  if(female){
    need(names,['Female_Surface','Female_Hair','Female_Brows','Female_Eye_L','Female_Eye_R','Female_UpperTeeth','Female_LowerTeeth','Female_Tongue']);
    need(bones,['head','jaw','eye.L','eye.R','spine01','neck01',...['L','R'].flatMap(s=>['upperarm01','lowerarm01','wrist','clavicle'].map(n=>n+'.'+s))]);
    need(materials,['Female skin','Opaque diagnostic suit surface']);
    need(morphs,['BrowRaise','BrowFrown','Smile','BlinkL','BlinkR','LipPucker','LipSeal','LipStretch','TongueLift']);
    if(!clips.size)missing.push('a rest or diagnostic clip');
  } else {
    need(names,['Aster_Bust','Eye_L','Eye_R','Hair_short01','TrainingTop','TrainingShorts','LowerDentalArch','UpperDentalArch','Tongue']);
    need(bones,['Head','Chest','UpperArm_l','UpperArm_r','Forearm_l','Forearm_r']);
    need(morphs,['BrowRaise','BrowLower','BrowInnerUp','Smile','Blink_1','LipSeal_0']);
    need(materials,['TrainingTop_Fabric','TrainingShorts_Fabric','TrainingTop_CoveredBody','TrainingShorts_CoveredBody']);
    need(clips,['Idle','Listening','Explain','Wave','HandOpenClose']);
  }
  if(missing.length)throw new Error('Template requirements missing — '+missing.join(', '));
  const faceNode=gltf.nodes.find(n=>n.name===(female?'Female_Surface':'Aster_Bust'));
  const mesh=gltf.meshes[faceNode.mesh];
  const anchors=female?['BlinkL','BlinkR','Smile']:['Blink_4','Smile'];
  if(!anchors.every(k=>mesh?.extras?.targetNames?.includes(k)) ||
     !mesh?.primitives?.some(p=>anchors.every(k=>p.targets?.[mesh.extras.targetNames.indexOf(k)]?.POSITION!==undefined)))
    throw new Error('Missing eyelid and smile displacements on the same facial surface.');
  return {profile:female?'female':'combined',bones:bones.size,morphs:morphs.size};
}

export async function localRig(expected) {
  if(!new URLSearchParams(location.search).has('localRig'))return null;
  const file=window.parent.actingFile;
  if(!file)throw new Error('Use the performance library to select a local GLB.');
  const bytes=await file.arrayBuffer();
  if(inspectRig(readManifest(bytes)).profile!==expected)throw new Error('Wrong rig profile.');
  // GLTFLoader checks instanceof ArrayBuffer in the viewer's own window.
  return new Uint8Array(bytes).slice().buffer;
}
