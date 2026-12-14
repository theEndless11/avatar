// Match both exported names (clavicle.L) and GLTFLoader names (clavicleL).
const normalize = name => name.toLowerCase().replace(/[._ -]/g, '');
const aliases = {
  head: ['head'],
  chest: ['spine01', 'chest', 'spine2'],
};
for (const side of ['left', 'right']) {
  const suffix = side[0];
  aliases[side + 'Clavicle'] = ['clavicle' + suffix, side + 'shoulder'];
  aliases[side + 'UpperArm'] = ['upperarm01' + suffix, 'upperarm' + suffix, side + 'arm'];
  aliases[side + 'Forearm'] = ['lowerarm01' + suffix, 'forearm' + suffix, side + 'forearm'];
  aliases[side + 'Wrist'] = ['wrist' + suffix, 'hand' + suffix, side + 'hand'];
}

// Resolve at bind time. A jointMap entry names a specific bone on this model.
export function resolveJoint(model, role) {
  const override = model.userData?.jointMap?.[role];
  const names = typeof override === 'string' && override
    ? [normalize(override)]
    : aliases[role];
  if (!Array.isArray(names)) return null;

  let match = null, priority = names.length;
  model.traverse(node => {
    if (!node.isBone || !node.name) return;
    const index = names.indexOf(normalize(node.name));
    if (index >= 0 && index < priority) {
      match = node;
      priority = index;
    }
    // An exact override wins even when two names normalize identically.
    if (node.name === override) {
      match = node;
      priority = -1;
    }
  });
  return match;
}
