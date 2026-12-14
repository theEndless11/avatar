# Video motion extraction: first experiment

This runs **pretrained GVHMR inference**, not training. It makes a reviewable motion
capture candidate, not a finished conversational animation. No GPU extraction has
been run or visually approved for this project yet.

## What to upload: only one project file

### Prepared from your downloaded files

Upload the **three files inside `../kaggle-upload/`** together as one private Kaggle
dataset, then attach that dataset to the notebook:

```text
kaggle_extract_motion.py
SMPLX_NEUTRAL.npz
SMPL_NEUTRAL.pkl
```

The model files are unchanged copies of:

- `../smplx/SMPLX_NEUTRAL.npz` (108,752,058 bytes).
- `../smplify_public/code/models/basicModel_neutral_lbs_10_207_0_v1.0.0.pkl`
  (39,001,280 bytes), renamed to `SMPL_NEUTRAL.pkl` in the upload folder only.

Do not upload the other male/female models, `SMPLX_NEUTRAL.pkl`, fitting code,
regressors, `gmm_08.pkl`, or both entire downloaded folders. The two models total
about 141 MiB. The NPZ was inspected and contains the expected 10,475-vertex,
55-joint SMPL-X arrays. Your package's `version.txt` says "Version 1.0", not v1.1;
the checked array layout is compatible with the loader, but numerical compatibility
with the pretrained model still needs the first inference/visual check.
The SMPL pickle references legacy Chumpy, which is why the
script retains the upstream Python 3.10 / NumPy 1.23.5 / Chumpy environment.
This inspection is not a completed GPU inference test.

The script now also recognizes the original long SMPLify filename directly, so
manual renaming is optional. Attach only one copy of each model and the script.
Use the notebook cell below unchanged; it finds these files automatically.

Upload **`kaggle_extract_motion.py`** from this project. No GLB, JavaScript, mapping
JSON, requirements file, other Python script, or full project zip is needed on Kaggle.
This one script installs dependencies, downloads the four public checkpoints, uses
the official sample video by default, runs inference and exports the review archive.

There is one remaining external input: attach these **two unzipped body-model files**
as a private Kaggle dataset (they can be in any subfolders):

```text
SMPLX_NEUTRAL.npz
SMPL_NEUTRAL.pkl
```

Obtain the neutral models through [SMPL](https://smpl.is.tue.mpg.de/) and
[SMPL-X](https://smpl-x.is.tue.mpg.de/). The
[official GVHMR setup](https://github.com/zju3dv/GVHMR/blob/main/docs/INSTALL.md)
requires these account-based downloads separately from the public checkpoints.
Use those filenames or the supported original
`basicModel_neutral_lbs_10_207_0_v1.0.0.pkl` filename (not a male/female model).
No lengthy rights review is part of this workflow; these are required technical inputs
that the public checkpoint folder does not supply. The script does not automate logins.
Use trusted files because upstream model loaders deserialize pickle formats.

## Fastest first run

1. Create a Kaggle notebook with an NVIDIA GPU and Internet enabled.
2. Attach your script dataset and the two body-model files above.
3. Paste this cell. It finds the script automatically; keep only one copy attached:

```python
import subprocess
import sys
from pathlib import Path

scripts = list(Path("/kaggle/input").rglob("kaggle_extract_motion.py"))
assert len(scripts) == 1, "Attach exactly one copy of kaggle_extract_motion.py"
command = [
    sys.executable, str(scripts[0]),
    "--demo",
    "--seconds", "10",
    "--work", "/kaggle/working/motion-extract-01",
]
subprocess.run(command + ["--preflight-only"], check=True)
subprocess.run(command, check=True)
```

The script installs a separate Python 3.10 environment to match upstream's PyTorch
2.3/CUDA 12.1/PyTorch3D wheel requirements, rather than replacing Kaggle's notebook
packages. It downloads code/dependencies and the GVHMR, HMR2, ViTPose and YOLO weights
from the [official public checkpoint folder](https://drive.google.com/drive/folders/1eebJ13FUEXrKBawHpJroW0sNSxLjh9xD).
It does not download optional DPVO weights or training datasets. Expect multi-GB
downloads and installation time. The full Kaggle environment is not yet tested; dependency or GPU-memory
failures should be reported with their traceback, not treated as successful extraction.
Only one GPU is used. A shorter clip reduces sequence memory but may not cure model
or preprocessing batch out-of-memory errors.

Completed public checkpoints are cached in `/kaggle/working/gvhmr-checkpoints` with
SHA-256 receipts. A retry in the same Kaggle session reuses validated files. These
receipts detect local corruption; they are not publisher-signed authenticity checks.
If Drive throttles downloads, attach the public files manually and use `--assets` to
point at their parent directory (also containing the two body models). Files are found
recursively by their exact filenames; duplicate matches produce an actionable error.
The four public filenames are `gvhmr_siga24_release.ckpt`, `epoch=10-step=25000.ckpt`,
`vitpose-h-multi-coco.pth`, and `yolov8x.pt`. Fully attached assets skip downloads.
The script checks body-model availability before lengthy installation/downloads.

`--start 5` selects a later segment. Add `--moving-camera` only for moving footage;
the default assumes a stationary camera. Videos are explicitly resampled to 30 fps
before inference, resized to at most 720 pixels high and stripped of audio for analysis.
Original audio is not part of the returned clip. `--revision COMMIT_SHA` pins upstream;
the default resolves `main` and records the actual commit and package versions.
Use a new work directory on another run; existing runs are never deleted/overwritten.

## Which video?

**First, use the bundled public sample:** GVHMR provides
[`tennis.mp4`](https://github.com/zju3dv/GVHMR/blob/main/docs/example_video/tennis.mp4)
and uses it in its own [demo command](https://github.com/zju3dv/GVHMR#demo).
Our `--demo` option uses that file from the cloned repository. No video upload or
separate download step is required. It is a pipeline smoke test, **not a speaking
gesture reference** and not a claim that every public video has unrestricted reuse.

**Then test conversation:** record or obtain a continuous 5–10 second shot of one
standing person explaining something naturally. Recommended capture:

- Fixed camera, front or mild three-quarter view, with the whole body including feet.
- Roughly 720p/1080p, 30 fps, good light and little motion blur.
- Elbows and wrists visible; no desk hiding the arms, cropped hands or tight headshots.
- Natural asymmetrical arm gestures, small torso turns and relaxed weight shifts.
- No cuts, zooms, people crossing, or long periods with crossed/occluded arms.

For a tiny useful set, make separate clips of explaining, listening, pointing and
returning to rest. A self-recorded phone clip is a fast way to get these exact actions;
the actor does not need to resemble our avatar. Audio is not required for this body
extraction test. Keep the original audio separately for later speech-motion alignment.

To use your footage, replace `"--demo"` in the cell with:

```python
"--video", "/kaggle/input/YOUR-VIDEO-DATASET/explaining.mp4",
```

Do not supply `--demo` and `--video` together. This stage reconstructs one clip;
it does not learn a reusable conversation model from that clip.

## Download and inspect

Download `/kaggle/working/motion-extract-01/motion-review.zip`. It includes:

- Normalized source video, reconstructed mesh overlay and global mesh render.
- Upstream side-by-side camera/global render and tracked 2D skeleton overlay.
- `motion.bvh`: 22-joint body rotations and root translation, without an added T-pose frame.
- `motion.npz`: numeric motion, joint positions, rest skeleton and shape parameters.
- `skeleton.json`: unretargeted global joint trajectories for the local diagnostic viewer.
- `manifest.json` and `environment.txt`: hashes, source offset, commit and dependencies.

Raw `.pt` predictions remain in the Kaggle work directory under
`results/capture/hmr4d_results.pt`; they are intentionally excluded from the portable zip.
The NPZ/BVH use unmodified GVHMR global coordinates in metres. Upstream's global
render recentres/reorients the body for display, so its screen axes are not the raw axes.
BVH uses the average predicted body shape for fixed bone offsets; NPZ retains each
frame's shape and reconstructed joints. Hands/fingers and facial motion are not exported.

## Bring it into our avatar

Extract the archive to a new local folder, then run from the workspace root:

```powershell
node character-lab/retarget_bvh.mjs "C:/path/to/extracted/motion.bvh" character-lab/source/motion/gvhmr-upper-body.json character-lab/output/motion/video-study-01.glb
```

Open `http://127.0.0.1:8873/preview/body-lab.html?combined=1`, import the generated GLB
using the existing local-motion input, and select that experimental clip. Start the
server with `node character-lab/serve.cjs` if it is not already running.

For synchronized source-video versus unretargeted skeleton inspection, open
`http://127.0.0.1:8873/preview/motion-review.html` and load `0_input_video.mp4` and
`skeleton.json`. Seek the video to inspect matching frames. The avatar preview remains
separate; this is not an automated three-way synchronized player.

Review the same moments in the video, reconstruction and avatar:

1. Wrong in the reconstruction: tracking/occlusion/depth inference problem. Improve
   footage or extraction before modifying the avatar.
2. Good reconstruction but wrong avatar: rest-axis, shoulder, twist or retargeting problem.
3. Good individual poses but rigid transitions: blending, timing and body-controller problem.

This mapping deliberately starts without temporal smoothing, so it does not hide
extraction errors. Its 1440 degrees/second emergency cap can still alter extreme frames;
inspect the generated GLB JSON report. It uses model zero-rotation rest, **not frame 0**
as calibration. Wrist orientation remains ambiguous without detailed hand capture.
The current avatar importer transfers upper-body rotations only: pelvis travel and
leg motion survive in the download but are **not applied to the avatar**. Do not assess
full-body contacts from this upper-body integration. No procedural finger fixes are added.

Once multiple clips pass visual review, we can build a motion library and improve
whole-body retargeting/contact handling. Speech-conditioned learning comes after that;
random speaking videos alone do not provide aligned high-quality motion supervision.
