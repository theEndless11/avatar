# Aster · Interactive 3D avatars

Run two animated characters in a browser. Walk across a deck, sit on a bench, play a voiced reply or switch to a portrait view to inspect the mouth, eyes and skin. The demo includes both models, the Three.js runtime, scenery, motion clips and speech recordings.

| Meridian Quay | Larch Lake | Kepler Station |
| --- | --- | --- |
| ![Suited avatar on the waterfront](docs/harbor.png) | ![Avatar on an alpine pier](docs/summit.png) | ![Avatar on the orbital observation deck](docs/orbit.png) |

## Run locally

Joining the project? See the [team handoff](TEAM_HANDOFF.md) for Blender setup, editable scenes, motion sources and archived experiments.

Use **Node.js 22.11 or newer** and a desktop browser with WebGL 2. Chrome is the tested browser. No npm install, API keys, Blender or Python are required to run the preview.

```sh
git clone https://github.com/theEndless11/avatar.git
cd avatar
node character-lab/serve.cjs
```

Open **[the environment gallery](http://127.0.0.1:8873/preview/explore.html)**. Choose a location and a character. Keep the terminal open and press Ctrl+C to stop. These links work on the computer running the server. Opening HTML files directly from disk can block modules and model loading.

| Try | Local link |
| --- | --- |
| Female character, city waterfront | [Open Meridian Quay](http://127.0.0.1:8873/preview/female-lab.html?chat&world&location=harbor) |
| Male character, fitted suit and tie | [Open portrait](http://127.0.0.1:8873/preview/body-lab.html?combined=1&world&location=harbor&portrait&smooth) |
| Seated conversation | [Open apartment](http://127.0.0.1:8873/preview/female-lab.html?chat&world&seated) |
| Male character, alpine pier | [Open Larch Lake](http://127.0.0.1:8873/preview/body-lab.html?combined=1&world&location=summit) |
| Female character, orbital deck | [Open Kepler Station](http://127.0.0.1:8873/preview/female-lab.html?chat&world&location=orbit) |

If port 8873 is occupied, set the port before starting. In PowerShell use `$env:ASTER_PORT = "8874"` and run the server command again. On macOS or Linux run `ASTER_PORT=8874 node character-lab/serve.cjs`. Change the port in the links above to match the terminal.

## First minute

1. Click **Describe view** to hear a location-specific line. **Tell me more** plays a follow-up outdoors. A click may be required for audio playback.
2. Drag to orbit, scroll to zoom, click the floor or hold **WASD** to walk. **Explore deck** demonstrates a walk, an explanation and a seated follow-up.
3. Choose a seat position or click **Sit and talk**. Try typing `walk to the bench, sit, cross left, then say hello`. Use **Stop** to interrupt playback and cancel the queue.
4. Choose **Conversation** or **Portrait** for a closer view. Scroll the controls to change clothes, hair and expressions. **Full resolution** reloads the page, enables antialiasing and adds outdoor shadows. Leave it off on slower devices.

The demo uses a local command parser and **27 recorded replies per character** with speech timing cues. There is no live microphone, LLM or Chatterbox server in this checkout. The female viewer also accepts local audio and timing data. The deck, bench and moving props are 3D. The distant scenery uses panoramic artwork and movement stays inside the designated area.

## Verify a checkout

Run these commands from the repository root.

```sh
node character-lab/check_preview.cjs
```

This checks the exported rig and runs the portable Node tests, including gesture timing, walking, seated poses, clothing and speech assets. For visual regression checks, stop any server using port 8873 first. The following commands launch their own server and headless Chrome. Use the default port and set `CHROME_PATH` to your Chrome executable if it is outside the default Windows installation.

```sh
node character-lab/check_female_lab.cjs --viewer-only --browser --locations
node character-lab/check_female_lab.cjs --viewer-only --browser --collar
node character-lab/check_female_lab.cjs --viewer-only --browser --sitting
```

Screenshots go to `character-lab/output/female-lab/` for both characters. The `--viewer-only` option skips local Blender audit inputs while retaining the exported GLB checks. The original build audits require the matching Blender working files and reports.

## Continue development

The application lives under [character-lab](character-lab/). Edit the ES modules directly, save, then refresh the browser. The server binds to loopback and serves only `preview/` and `output/`. There is no frontend build step.

| Area | Start here |
| --- | --- |
| Entry points and animation order | [Female](character-lab/preview/female-lab.js), [male](character-lab/preview/body-lab.js) |
| Scene controls and navigation | [Command queue and cameras](character-lab/preview/world-controls.js), [outdoor scenes](character-lab/preview/locations.js), [apartment](character-lab/preview/world-scene.js) |
| Character motion | [Walking and seated IK](character-lab/preview/world-walk.js), [12 seated poses](character-lab/preview/seated-poses.js), [36 gesture paths](character-lab/preview/gesture-library.js) |
| Dialogue and lip sync | [Reply selection and phrase gestures](character-lab/preview/room-dialogue.js), [articulation sampling](character-lab/preview/speech-motion.js), [voice input guide](character-lab/VOICE_PLAYBACK.md) |
| Character appearance | [Skin](character-lab/preview/skin-detail.js), [hair](character-lab/preview/hair-detail.js), [male wardrobe](character-lab/preview/male-wardrobe.js), [skinned collar](character-lab/preview/male-collar.js), [female wardrobe](character-lab/preview/outfit-presets.js) |
| New rigs and captured motion | [Rig profiles](character-lab/RIG_PROFILES.md), [motion extraction](character-lab/KAGGLE_MOTION.md), [motion roadmap](character-lab/MOTION_ROADMAP.md) |

From the browser console on an Explore character page, try a scripted interaction.

```js
const world = (window.femaleLab ?? window.bodyLab).world;
world.command("walk right, face me, wave, then say hello");
// Check world.busy before queuing another independent action.
```

For new dialogue, update the phrases in `generate_room_lines.ps1` and the parser in `preview/room-dialogue.js`. The optional Windows generator uses the Zira and David desktop voices and System.Speech. Keep WAV files and both JSON cue banks together in `output/room-lines/`. For live speech integration, synchronize motion to the playback clock and preserve stop/cancel behavior.

The GLBs in `output/female-lab/` and `output/combined-lab/` are the base rigs. Clothes, collar, hair detail and several facial effects are added by the viewer at runtime. Opening a GLB alone will look different. For the latest collar work, inspect both profiles and the back while nodding, speaking and changing outfits. The collar follows the existing skeleton and has no cloth collision simulation.

## Source assets and optional experiments

[Apartment guide](character-lab/APARTMENT.md) · [Detailed build notes and credits](character-lab/README.md) · [MakeHuman asset terms](character-lab/source/LICENSE.ASSETS.md) · [Three.js license](character-lab/preview/vendor/LICENSE) · [Motion provenance](character-lab/source/motion/provenance.json)

The repository includes [12 editable Blender scenes](character-lab/editable), selected review outputs and development tools. Raw capture videos, external training datasets, account-restricted body models, checkpoints and installed software are excluded. Some older experiments require these additional inputs. Check the relevant asset terms before redistributing derived work.
