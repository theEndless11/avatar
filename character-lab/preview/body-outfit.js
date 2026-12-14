import { createMaleWardrobe, maleStyles } from './male-wardrobe.js';

import { makeBoot } from './legwear.js';
import { MeshStandardMaterial, Vector3 } from './vendor/three.module.js';

export function createBodyOutfit(model) {
  const body = new Set();
  const garments = [];
  const covered = [];
  const pieces = {};
  for (const name of ['TrainingTop', 'TrainingShorts']) pieces[name] = { garments: [], covered: [] };
  model.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const [name, piece] of Object.entries(pieces)) {
      if (materials.some(material => material.name === name + '_Fabric')) {
        garments.push(object);
        piece.garments.push(object);
      }
    }
    for (const material of materials) {
      if (material.name === 'CombinedBodySkin') body.add(material);
      for (const [name, piece] of Object.entries(pieces)) {
        if (material.name === name + '_CoveredBody' && !piece.covered.includes(material)) {
          covered.push(material);
          piece.covered.push(material);
        }
      }
    }
  });
  if (Object.values(pieces).some(piece => !piece.garments.length || !piece.covered.length)) throw new Error('Incomplete training outfit');
  const wardrobe = body.size ? createMaleWardrobe(body, pieces) : null;
  const boots=[];
  const shell=pieces.TrainingShorts.garments[0];
  if(wardrobe&&shell.isSkinnedMesh&&shell.skeleton){
    const leather=new MeshStandardMaterial({roughness:.37});
    wardrobe.bindLeather(leather);
    const finish=[new MeshStandardMaterial({color:0x17171b}),new MeshStandardMaterial({color:0x634a38}),leather];
    const {bones,boneInverses}=shell.skeleton;
    for(const side of ['l','r']){
      const i=bones.findIndex(b=>b.name==='Foot_'+side);
      if(i<0)continue;
      const ankle=new Vector3().setFromMatrixPosition(boneInverses[i].clone().invert()).applyMatrix4(shell.bindMatrix.clone().invert());
      const boot=makeBoot(i,ankle,shell,finish,[1.17,1.08,1.67]);
      boot.visible=false;shell.add(boot);boots.push(boot);
    }
  }
  const styles = wardrobe ? maleStyles : Object.freeze(['Training']);
  let style = styles[0];
  function setPieceVisible(name, visible) {
    if (!Object.hasOwn(pieces, name)) throw new Error('Unknown garment');
    wardrobe?.toggle(name, visible);
    for (const garment of pieces[name].garments) garment.visible = Boolean(visible);
    for (const material of pieces[name].covered) material.visible = !visible;
  }
  function setVisible(visible) {
    for (const name of Object.keys(pieces)) setPieceVisible(name, visible);
  }
  setVisible(false);
  function setStyle(name) {
    if (!styles.includes(name)) throw new Error('Unknown outfit style');
    wardrobe?.select(name);
    for(const boot of boots)boot.visible=name!=='Training';
    style = name;
    setVisible(true);
  }
  return { garments, covered, pieces, setVisible, setPieceVisible, styles, setStyle, get style() { return style; } };
}

