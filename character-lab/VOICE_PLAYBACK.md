# Female rig voice playback

Run `node serve.cjs` from character-lab and open [conversation mode](http://127.0.0.1:8873/preview/female-lab.html?chat). When ASTER_PORT is set, use that port instead. The current review server uses [8874](http://127.0.0.1:8874/preview/female-lab.html?chat).

Play reply uses a local Microsoft David sample. Change Speaking style during playback. To try a rendered Chatterbox reply, expand Use a voice recording. Select the optional timing file before the audio. A clip may be up to 180 seconds. Restore sample switches back. The browser decodes the entire file on the device.

## Calling from a local chat client

After the page exposes window.femaleLab.loadVoice, pass a Blob or File. The following function runs in the viewer page. Browser playback may require a user gesture.

```js
async function playReply(blob, timing = null) {
  const audio = document.getElementById('speech');
  audio.pause();
  const installed = await window.femaleLab.loadVoice(blob, timing);
  if (installed) await audio.play();
}
```

Timing accepts an array of ordered objects such as `[{"time":0,"viseme":0},{"time":0.12,"viseme":2},{"time":0.38,"viseme":0}]` or an object containing that array in `cues`. Times are seconds relative to the start of the recording. IDs are the project's Microsoft-style 0–21 mouth shapes in preview/articulation-speech.js. End with silence. If present, audio_sha256 and duration_seconds are checked. Without a hash the caller is responsible for pairing the file. Without timing, energy and high-frequency content approximate articulation. They cannot identify individual consonants reliably.

## What transfers

Voice analysis, expression tracks and gesture timing are separate from the mesh. Audio time drives the sampled poses, including after a seek or speed change. Captured animation keeps priority over automatic arm gestures. Secondary motion is bounded and resets on seeks. The ponytail shader requires the generated HoneyPonytail mesh and its tailStart vertex boundary.

A replacement character needs compatible bones, rest axes and facial targets or a retargeting adapter. The current arm angles assume this rig's relaxed A-pose. The Blender dental check covers only the default style and original sample. Inspect new identities and timing sources separately.

Run `node check_voice_track.mjs`, `node check_expression_dynamics.mjs` and `node check_secondary_motion.mjs` for focused checks. Run `node check_female_lab.cjs --browser --voice-test --chat` for playback, followed by `node check_female_lab.cjs --browser` for the full viewer regression. The browser checks use software rendering.
