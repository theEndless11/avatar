# Offline lip-sync experiments

Historical LatentSync tests for a separate offline video workflow. Start with the [team guide](../TEAM_HANDOFF.md) for the real-time 3D viewer. Replace all historical Kaggle mount paths with your own inputs. Raw video and voice samples are excluded.

## Setup that works (all in `tools/ft_latentsync.py`, a single CLI)
`setup [--inference_only]` | `prep` | `train [--bench] [--steps] [--save_every] [--force]` | `eval --ckpt auto|base|path --base --audio --offsets --guidance --ref_video --name --refvid_only`
- It clones LatentSync, builds a py3.10 uv env at `$FT_ROOT` (default `~/ls_ft`), downloads weights, and **patches the pipeline** with `LS_REF_OFFSET` / `LS_REF_VIDEO` (take the reference frames from another moment, or from a face-aligned 512 px clip) plus fp16 + VAE-slicing patches for the T4.
- Kaggle paths I use: `/kaggle/input/datasets/nameonlu/facess/reftest` (4 test renders), `.../facess/gapfill` (`fillT.mp4`, `fillAll.mp4`), `/kaggle/input/datasets/nameonlu/video-datas/work_.mp4` (a *different* character; never use the old man's face as reference for it), real talking clip `tester.mp4`, audio `audios1.wav`.

## What has been established (all measured)
1. **Under-opened mouth = reference-frame mismatch.** Training takes reference frames >=16 frames away in the same video; inference feeds the same frames it masks. With the idle closed-mouth Veo base + plain reference the mouth never opened; with the **real talking clip as reference** (`--ref_video`) 52/152 frames opened. This config is the best so far; I rated it "very good except the white effects". File: `reftest/idlebase_base1.6_off0_refvid.mp4`.
2. The generated mouth region is pasted back with a **hard binary mask** (`mask.png`, 0/255, ~59% of the frame crop) through an inverse affine (`AlignRestore.restore_img`). Input is re-timed with `ffmpeg -r 25 -crf 18`; longer audio loops the base forward/backward/forward.
3. LatentSync is a general model (trained on VoxCeleb2 + HDTF): it has no "own face". Fine-tuning on my 12-min recording of the person is possible but needs **~55 GB+ GPU (A100-80GB, ~$3.7/hr on Modal, unverified)**; stage1_512 has `use_motion_module:false` so it does not match the 1.6 checkpoint; trainable modules are `motion_modules.` and `attentions.`; `max_train_steps` must equal the checkpoint's `global_step` + new steps. Plan agreed but **never started**: `train --bench` -> 500-step run -> held-out eval.
4. **The remaining problem: a visible white / flashing / "seismic" effect over the lower face (it covers the whole jaw, not only the lips)**, seen on three different base clips.
5. **Hypotheses tested and FALSIFIED** (raw LatentSync output vs real `tester.mp4`):
   | hypothesis | result |
   |---|---|
   | lip tone too pale closed / too dark open | real, quantified, corrected with `lip_fix.py` — **no visible improvement** |
   | micro-silences in the audio (frames 80-82 = 3.2 s closed) | filled with `audio_gapfill.py` — **no change** (`fillT` ~= `fillAll` on every number) |
   | brightness pops of the lower face | only slightly above real (std 0.89-0.92 vs 0.60; 10% of frames >1.5 levels vs 3%; none >3). Removing them with `jaw_deflicker.py` — **still visible** |
   | sub-pixel jitter of lower face vs upper face / jaw-outline flicker | **below** real (jitter x 0.30-0.35 vs 0.41, y 0.38-0.45 vs 0.62; edge flick 1.2 vs 1.78) |
   | periodic pulse (chunk joins) | raw `fillT`/`fillAll`: none at any period (P12 = 1.17-1.18 vs real 1.12). A 12-frame pulse in `fillT_deflicker.mp4` came from **my script's mp4v re-encode** (keyframe every 12 frames) |
   | texture crawling | output is *smoother* than real (jaw texture 1.07 vs 1.52) — i.e. softer, not noisier |
   Conclusion so far: **no pixel statistic explains what I see.** `jaw_deflicker.py` and `lip_fix.py` wrote through `mp4v`, so their outputs carry extra artifacts; the flash predates them.
6. Local checkpoints of the thinking: the effect might be inherent softness/temporal inconsistency of the generated lower face against the sharp untouched upper face. Not proven.

## Sample numbers (so you can recognise a correct run)
```
clip        frames  jaw pop ctrl pop  >1.5  >3 jaw tex ctl tex edge flick jitter x px jitter y px
REAL           192     0.60     0.46     6   0    1.52    0.89       1.78       0.413       0.617
fillAll        149     0.92     0.74    16   0    1.07    0.76       1.19       0.351       0.377
fillT          149     0.89     0.74    15   0    1.07    0.75       1.20       0.303       0.454
```
Rhythm test (`chunk_cell.py`, strongest phase ratio at period 12): `fillT` 1.18, `tester` 1.12, `fillT_deflicker` 1.81 (the mp4v artifact).

