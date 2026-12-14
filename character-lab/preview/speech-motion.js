// Centered samples avoid a frame-rate dependent jaw lag. The jaw moves
// across nearby sounds, but the authored lips still meet on the cue.
export function speakingFrame(voice,time){
  const frame=voice.sample(time),pose={...frame.pose};
  const contact=Math.max(pose.seal||0,pose.lowerLipRoll||0);
  if(contact>=.999)return frame;
  const adjacent=[-.056,-.028,.028,.056].map(t=>voice.sample(time+t).pose);
  for(const key of ['jaw','stretch','pucker']){
    const amount=(key==='jaw'?.76:.54)*(1-contact);
    const average=(adjacent[0][key]+2*adjacent[1][key]+2*adjacent[2][key]+adjacent[3][key])/6;
    pose[key]+=amount*(average-pose[key]);
  }
  return {...frame,pose};
}
