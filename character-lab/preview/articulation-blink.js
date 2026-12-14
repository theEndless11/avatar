export function blinkEnvelope(time) {
  if (!Number.isFinite(time) || time < 0 || time >= .28) return 0;
  const smooth = value => value * value * (3 - 2 * value);
  if (time < .08) return smooth(time / .08);
  if (time < .12) return 1;
  return 1 - smooth((time - .12) / .16);
}

export function createArticulationBlink(model) {
  const meshes = [];
  model.traverse(object => {
    if (object.morphTargetDictionary?.Blink_1 !== undefined) meshes.push(object);
  });
  if (!meshes.length || meshes.some(mesh => [1,2,3,4].some(step => mesh.morphTargetDictionary['Blink_'+step] === undefined))) throw new Error('Surface-fitted blink shapes are missing.');
  let amount = 0;
  function set(value) {
    amount = Number.isFinite(value) ? Math.max(0,Math.min(1,value)) : 0;
    const position = amount * 4;
    for (const mesh of meshes) for (let step=1;step<=4;step++) {
      mesh.morphTargetInfluences[mesh.morphTargetDictionary['Blink_'+step]] = Math.max(0,1-Math.abs(position-step));
    }
  }
  return {set, meshes, get amount() {return amount;}};
}
