# Avatar team handoff

## First run

Start in the repository root with Node.js 22.11 or newer.

```sh
node character-lab/check_preview.cjs
node character-lab/serve.cjs
```

Visit the [gallery](http://127.0.0.1:8873/preview/explore.html) in Chrome. Try walking, sitting, a voiced reply and stopping mid-reply on each character. See the [README](README.md) for exact links, controls, browser checks and a map of the runtime code. The replies use recorded audio. Live dialogue and speech generation still need integration.

## Edit a character

Install Blender 4.5.9 LTS separately and put its executable on PATH, or substitute the full executable path. Run these commands from the repository root on a fresh checkout.

```sh
node character-lab/tools/prepare_workspace.cjs
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python character-lab/tools/check_scenes.py -- --prepare-brushes
node character-lab/check_female_lab.cjs --archived-audit
```

The first command verifies [scene hashes](character-lab/editable/scenes.json) and copies missing files into `character-lab/output/`. It preserves existing work. The Blender command restores a stock Grease Pencil brush at the two relative paths used by older scenes, then opens all 12 portable originals and checks external paths without saving the scenes.

The archived audit checks the portable female scene against its recorded hash and associates it with the original scene hash in the saved reports. It does **not** recompute those measurements. After edits, regenerate reports using the [build notes](character-lab/README.md) and use the default check without the archive flag. For runtime-only changes, run `node character-lab/check_female_lab.cjs --viewer-only`.

Open working copies under `character-lab/output/` in Blender.

| Task | Working file or folder |
| --- | --- |
| Main female rig | `female-lab/female-lab.blend` |
| Assembled male rig | `combined-lab/combined-lab.blend` |
| Male inputs | `body-lab/body-lab.blend`, `head-v2/aster-head-v2.blend`, `articulation/articulation.blend` |
| Hair variants | `appearance/short01.blend` through `short04.blend` |
| Earlier studies | `aster-master.blend`, `identity-variant/`, `upper-lip-baseline/` |

Working Blender files are ignored by Git. Keep backups of edits. Use a separate checkout for rebuilds because scripts can overwrite local scenes and tracked exports. For example, to rebuild the combined character after setup, run the following from the repository root.

```sh
cd character-lab
blender --background --factory-startup --python-exit-code 1 --python build_combined_lab.py
cd ..
node character-lab/check_preview.cjs
```

Review the browser result. The viewer adds clothes, collar, hair and skin detail to the base GLBs. For wardrobe changes check both profiles, the back of the neck and seated speech. For dialogue changes test interruptions and lip timing at normal playback speed.

## Motion, voice and research

- [Conversation motion](more/) contains seven BVH clips. [Motion review](motion-review/) contains the tennis extraction example. See [Kaggle extraction](character-lab/KAGGLE_MOTION.md) for running new clips with your own body models.
- [Voice playback](character-lab/VOICE_PLAYBACK.md) describes the speech inputs. The root scripts `measure_sync.py`, `whisper_words.py` and `upper_lip_probe.py` support timing and lip analysis. The GENEA scripts and derived statistics are included. Full reproduction requires the external dataset.
- [Pipeline notes](handoff_bundle/PIPELINE_NOTES.md) and [face review](handoff_bundle/FACE_PIPELINE_REVIEW.md) cover the earlier video pipeline. The associated Kaggle cells and offline tools are under `handoff_bundle/`.
- With the server running, compare [portrait playback](http://127.0.0.1:8873/output/female-lab/portrait-player.html), [coordinated playback](http://127.0.0.1:8873/output/female-lab/coordinated-player.html), [candidate review](http://127.0.0.1:8873/output/candidate-review/824559fa313d/) and [sculpt reconstruction](http://127.0.0.1:8873/output/sculpt-rebuild/). These are archived experiments. The imported mesh is stored once at `character-lab/output/auto-rig/hy3d-source.glb`.
