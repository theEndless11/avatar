# Face pipeline review

Reviewed 2026-11-18. Scope: supplied handoff, Python tools, Kaggle cell wrappers, character builder/viewer, both GLB metadata chunks, saved browser preview, and upstream source. No inference, training, paid services, or runtime modifications were performed.

## Assessment

The existing LatentSync setup is a plausible offline dubbing experiment. It does not implement the live, interruptible, emotionally controllable character described in the current request. Keep Chatterbox if its voice meets the quality bar, but separately measure first-audio latency and continuity: no Chatterbox implementation or generated speech is included here.

The in-house 3D direction fits that goal better. It supplies explicit control over expression and stable rendered facial appearance. Achieving convincing motion still requires a well-built facial rig, animation driving, and audio synchronization.

## White-flash investigation

### A concrete restoration bug to check first

Current upstream `AlignRestore` shares padding value `[127,127,127]` between forward alignment of 0–255 images and inverse restoration of normalized face tensors. The inverse path then maps from [-1,1] to display pixels and clamps. Padding 127 is outside that normalized range. A ComfyUI fork independently corrects the inverse fill to zero and reports white-edge artifacts.

Candidate correction: give `restore_img` its own normalized fill, such as `torch.zeros_like(self.fill_value)`. Preserve the forward warp's 127 padding. Inspect the actual Kaggle checkout before applying anything; that checkout is absent locally.

This is a verified range mismatch in the inspected upstream code, not a verified explanation for this user's flash. The restoration mask erodes away much of the padded border. If the effect is deep inside the generated mouth, this correction may have little or no visible effect.

Sources: [upstream restoration](https://raw.githubusercontent.com/bytedance/LatentSync/main/latentsync/utils/affine_transform.py), [fork correction](https://raw.githubusercontent.com/lvqunx/ComfyUI-LatentSync/main/latentsync/utils/affine_transform.py).

### Locate the stage before tuning

The only local video is `samples/tester_real_reference.mp4`. Neither `fillT.mp4` nor the matching base/audio is included. The historical metrics in HANDOFF.md were read, not reproduced.

For a short marked flash interval, retain lossless frames at four points: decoded aligned face; face after surrounding-pixel paste-back; restored full frame; final encoded output. Compare these with the matching retimed base at identical frame numbers. Preserve the original output and record the upstream commit, checkpoint hash, seed, reference clip, precision, steps, and guidance.

If retained decoded faces/transforms exist, compare original and corrected restoration using those same inputs, avoiding another diffusion run. Otherwise a new instrumented run is necessary. Encode review videos directly with ffmpeg/libx264, not an intermediate mp4v video.

There are two different boundaries: the inner generated-region paste and the outer restored crop. The outer restore already has erosion/feathering. If the inner boundary is implicated, test a separate feathered compositing alpha only; preserve the model's conditioning mask and keep the generated mouth opaque. Blending back the closed source lips can create ghosting.

If the defect already exists in decoded faces, test guidance and steps independently, with unchanged inputs and seed. The wrapper currently fixes steps at 20 and defaults guidance to 1.5. Upstream documents 20–50 steps and warns that stronger guidance can increase distortion/jitter. More steps also cost latency. These are experiments, not promised fixes. [Official inference guidance](https://github.com/bytedance/LatentSync#-inference)

Avoid treating the previous aggregate statistics as proof that all temporal artifacts were falsified. `shimmer_report.py:86` measures temporal high-frequency differences without motion compensation; lower scores can result from blur. Local chromatic changes and brief defects can also disappear in regional averages. There is no reason to repeat the same broad measurements first.

## Implementation findings

- `tools/ft_latentsync.py:132` injects `cv2.VideoCapture` into the upstream pipeline without injecting `import cv2`. The current upstream pipeline does not import it, so a fresh external-reference execution would fail unless another patch supplies that import. This is a reproducibility issue, not evidence for flashing in an already completed render.
- `patch_pipeline` returns immediately when its reference marker exists, skipping the subsequent precision/slicing checks too. Separate idempotent checks would be more reliable.
- Setup clones an unpinned upstream revision. Preserve the working revision and exact patches before comparing results.
- The reference patch correctly separates model-reference frames from base pixels used for paste-back. External references still need the same identity and correct alignment; looping a reference bank is not guaranteed to preserve temporal appearance.
- `lip_fix.py:116` and `jaw_deflicker.py:55` still use mp4v. Their outputs can confound artifact comparisons, as the handoff already records.
- The wrapper inherits upstream's default seed, currently 1247; omission of a seed argument is not evidence of random runs. Expose and log it for reproducibility. [Upstream inference entry point](https://raw.githubusercontent.com/bytedance/LatentSync/main/scripts/inference.py)

## Live-character direction

The inspected LatentSync pipeline loads audio/video, processes 16-frame groups, restores the full sequence, and writes a video. At 25 fps a group covers 640 ms of media; that is not a measured inference latency. This path has no live expression-control or interruption interface. [Upstream pipeline](https://raw.githubusercontent.com/bytedance/LatentSync/main/latentsync/pipelines/lipsync_pipeline.py)

Both supplied GLBs have only the `Blink` morph, `Breathing`/`Blink` animation clips, and no glTF skins. The viewer implements eye following and those idle movements. There is no speech input, viseme driver, emotion mixer, or audio clock. The builder creates no dedicated teeth/tongue objects. This is an editable visual prototype, not yet a speech-ready character.

Recommended next milestone:

1. Build and visually validate jaw, lip closure, rounding, widening, brows, eyelids, and smile/frown shapes, with a proper mouth interior. Preserve a riggable source mesh: the current builder modifies topology before adding its procedural Blink shape, so imported targets cannot simply be indexed onto the final bust.
2. Feed the actual Chatterbox audio to an audio-to-face driver and retarget its weights onto those shapes. NVIDIA Audio2Face-3D is a concrete candidate: its service supports streaming facial weights and emotion controls. It does not supply head movement or eye-look direction, so those need separate animation. [NVIDIA architecture](https://docs.nvidia.com/ace/audio2face-3d-microservice/2.0/text/architecture/audio2face-ms.html), [runtime controls](https://docs.nvidia.com/ace/audio2face-3d-microservice/2.0/text/changelog.html).
3. Schedule audio and interpolated face weights against the same playback clock, with a measured initial buffer. Mix emotion smoothly without overriding speech-critical lip closures. Clear pending audio and motion together on interruption.
4. Validate one short line in neutral, happy, and concerned states, followed by a mid-sentence interruption. Measure response onset, audio underruns, face/audio offset, frame time, and stop latency on the intended hardware before promising seamless performance.

Audio2Face requires suitable NVIDIA hardware and retargeting work; the native SDK and hosted/container service are different deployment choices. The SDK documents CUDA/TensorRT dependencies. No hardware suitability or achievable latency was established in this review. [SDK requirements](https://github.com/NVIDIA/Audio2Face-3D-SDK)

The next missing evidence is the raw affected render, its matching base, and an approximate flash timestamp. Fine-tuning should wait until the artifact's stage is identified; it cannot correct a compositing bug or turn the current file-based pipeline into a live character system.
