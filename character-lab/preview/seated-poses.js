// Sofa in metres. The clear approach is aligned with the right cushion.
export const seat={x:-1.12,z:-2.46,front:-2.01,height:.445};
// Trunk pitch, yaw, lateral tilt, knee spread, foot spread, foot shift,
// left/right extension, forward perch, leg crossover, arm openness.
export const seatedPoses={
  'Upright':       [.03,0,0,.04,.115,0,0,0,0,0,0],
  'Listening':     [.21,-.05,.035,-.01,.09,0,-.04,.025,.041,0,-.02],
  'Reclined':      [-.16,.025,-.02,.12,.14,0,.13,.07,-.04,0,.14],
  'Perched':       [.14,.07,-.04,.08,.13,0,.028,-.10,.099,0,.02],
  'Knees together':[.005,-.08,.02,-.055,.063,.012,.01,.025,0,0,-.04],
  'Feet left':     [.045,.13,-.06,-.02,.085,.205,.03,.09,-.01,0,.025],
  'Feet right':    [.045,-.13,.06,-.02,.085,-.205,.09,.03,-.01,0,.025],
  'Left extended': [-.07,.09,.025,.08,.115,0,.21,-.025,0,0,.10],
  'Right extended':[-.055,-.09,-.035,.08,.115,0,-.025,.21,0,0,.10],
  'Cross left':    [-.065,.09,.035,.045,.097,0,.025,.005,0,1,.055],
  'Cross right':   [-.055,-.09,-.035,.045,.097,0,.005,.025,0,-1,.055],
  'Open':          [.07,.035,-.02,.15,.20,0,.065,.065,.028,0,.125]
};

export function createSeatState(){
  const pose=seatedPoses.Upright.slice();
  let target='Upright',progress=0,down=false,time=0,from=pose.slice(),transition=1;
  function select(name){
    if(!Object.hasOwn(seatedPoses,name))throw new Error('Unknown sitting position');
    from=pose.slice();transition=0;target=name;
    down=true;
  }
  function update(dt){
    const previous=progress;
    progress=Math.max(0,Math.min(1,progress+(down?1:-1)*dt/1.23));
    const desired=seatedPoses[target];
    time+=dt;
    transition=Math.min(1,transition+dt/.78);
    const ease=transition*transition*(3-2*transition);
    // Uncross and plant before changing sides or standing up.
    if(!down&&Math.abs(pose[9])>.001)progress=previous;
    for(let i=0;i<pose.length;i++){
      if(i!==9){
        pose[i]=from[i]+ease*(desired[i]-from[i]);
        continue;
      }
      const v=down&&progress===1?desired[i]:0;
      const step=dt*1.12;
      pose[i]+=Math.max(-step,Math.min(step,v-pose[i]));
    }
    return {pose,time,weight:progress*progress*(3-2*progress)};
  }
  return {select,stand(){down=false;},update,get down(){return down;},get active(){return progress>0;},
    get settled(){return down&&progress===1&&pose.every((v,i)=>Math.abs(v-seatedPoses[target][i])<.001);}};
}
