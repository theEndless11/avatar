import {createVoiceTrack} from './voice-track.js';
import {planGestures} from './gesture-library.js';

export async function decodeVoice(blob, timing) {
  const bytes = await blob.arrayBuffer();
  if (timing?.audio_sha256) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('');
    if (hex !== timing.audio_sha256) throw new Error('Timing hash does not match this audio.');
  }
  const audio = await new OfflineAudioContext(1,1,24000).decodeAudioData(bytes);
  if (timing?.duration_seconds !== undefined && Math.abs(timing.duration_seconds-audio.duration) > .05)
    throw new Error('Timing duration does not match this audio.');
  const cues = timing ? (Array.isArray(timing) ? timing : timing.cues) : null;
  if (timing && !Array.isArray(cues) && !(cues===undefined&&Array.isArray(timing.gestures))) throw new Error('Expected timed visemes or gestures.');
  const track=createVoiceTrack(audio.getChannelData(0),audio.sampleRate,cues);
  track.audioHash=timing?.audio_sha256;
  track.gestures=planGestures(track.beats,track.duration,timing?.gestures);
  return track;
}

export function connectVoiceInput(audio, install) {
  const file = document.getElementById('voice-file');
  const timing = document.getElementById('voice-timing');
  const info = document.getElementById('voice-info');
  const restore = document.getElementById('restore-sample');
  const original = audio.src;
  let sample, url, generation=0;
  function swap(src, track, label) {
    audio.pause();
    audio.src=src;
    audio.load();
    if (url) URL.revokeObjectURL(url);
    url=src===original ? null : src;
    install(track, !url);
    info.textContent=label;
  }
  async function loadVoice(blob, data=null) {
    const request=++generation;
    info.textContent='Reading voice…';
    try {
      const track=await decodeVoice(blob,data);
      if (request!==generation) return false;
      swap(URL.createObjectURL(blob),track,track.timed ? 'Using supplied mouth timing.' : 'Estimated mouth shapes from audio. No phoneme alignment.');
      return true;
    } catch (e) {
      if (request===generation) info.textContent=e.message;
      throw e;
    }
  }
  file.onchange=async () => {
    const clip=file.files[0], sidecar=timing.files[0];
    if (!clip) return;
    file.value=timing.value='';
    file.disabled=true;
    try { await loadVoice(clip,sidecar ? JSON.parse(await sidecar.text()) : null); }
    catch (e) { info.textContent=e.message; }
    finally { file.disabled=false; }
  };
  restore.onclick=()=>{
    generation++;
    timing.value='';
    swap(original,sample,'Using the verified sample.');
  };
  return {loadVoice, ready(track){
    file.disabled=false;
    if (track) {
      sample=track;
      restore.disabled=false;
      install(track,true);
    }
  }};
}
