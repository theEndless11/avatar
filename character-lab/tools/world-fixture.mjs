
import { readFileSync } from 'node:fs';
import { Bone, Group, Matrix4, PropertyBinding } from '../preview/vendor/three.module.js';


// Read the actual scene graph without decoding textures or requiring a DOM.
export function hierarchy(id) {
  const data = readFileSync(new URL('../output/' + id + '/' + id + '.glb', import.meta.url));
  const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
  const joints = new Set(gltf.skins.flatMap(skin => skin.joints));
  const nodes = gltf.nodes.map((n, i) => {
    const o = joints.has(i) ? new Bone() : new Group();
    o.name = PropertyBinding.sanitizeNodeName(n.name ?? '');
    if (n.matrix) o.applyMatrix4(new Matrix4().fromArray(n.matrix));
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  gltf.nodes.forEach((n, i) => n.children?.forEach(j => nodes[i].add(nodes[j])));
  const model = new Group();
  for (const i of gltf.scenes[gltf.scene ?? 0].nodes) model.add(nodes[i]);
  return model;
}


