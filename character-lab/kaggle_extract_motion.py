"""Offline GVHMR extraction; run this script as a Kaggle notebook subprocess."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


JOINTS = [
    "Pelvis", "LeftHip", "RightHip", "Spine1", "LeftKnee", "RightKnee",
    "Spine2", "LeftAnkle", "RightAnkle", "Spine3", "LeftFoot", "RightFoot",
    "Neck", "LeftCollar", "RightCollar", "Head", "LeftShoulder", "RightShoulder",
    "LeftElbow", "RightElbow", "LeftWrist", "RightWrist",
]
ASSETS = [
    "body_models/smplx/SMPLX_NEUTRAL.npz",
    "body_models/smpl/SMPL_NEUTRAL.pkl",
    "gvhmr/gvhmr_siga24_release.ckpt",
    "hmr2/epoch=10-step=25000.ckpt",
    "vitpose/vitpose-h-multi-coco.pth",
    "yolo/yolov8x.pt",
]
BODY_ASSETS = ASSETS[:2]
ASSET_ALIASES = {
    "body_models/smpl/SMPL_NEUTRAL.pkl": ["basicModel_neutral_lbs_10_207_0_v1.0.0.pkl"],
}
PUBLIC_ASSETS = ASSETS[2:]
CHECKPOINT_FOLDER = "https://drive.google.com/drive/folders/1eebJ13FUEXrKBawHpJroW0sNSxLjh9xD"


def run(command, cwd=None, capture=False):
    print("+", " ".join(map(str, command)), flush=True)
    result = subprocess.run(list(map(str, command)), cwd=cwd, check=True,
                            text=True, stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def digest(path):
    result = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def validate_assets(root):
    missing = [name for name in ASSETS if not (root / name).is_file()]
    if missing:
        raise ValueError("Missing checkpoint files beneath --assets:\n" + "\n".join(missing))


def find_attached_assets(root):
    found = {}
    for name in ASSETS:
        exact = root / name
        filenames = [Path(name).name, *ASSET_ALIASES.get(name, [])]
        candidates = [exact] if exact.is_file() else sorted(
            {candidate for filename in filenames for candidate in root.rglob(filename)}
        )
        candidates = [candidate for candidate in candidates if candidate.is_file()]
        if len(candidates) > 1:
            raise ValueError(f"Multiple copies of {Path(name).name}; use --assets with one specific folder")
        if candidates:
            found[name] = candidates[0].resolve()
    missing = [name for name in BODY_ASSETS if name not in found]
    if missing:
        raise ValueError(
            "Attach these two account-download body models as a Kaggle dataset (unzipped):\n"
            + "\n".join(missing)
            + "\nThe original basicModel_neutral_lbs_10_207_0_v1.0.0.pkl filename is also accepted."
            + "\nGet them from https://smplify.is.tue.mpg.de/ and https://smpl-x.is.tue.mpg.de/."
            + "\nThe four public checkpoints download automatically; no GLB or project files are needed."
        )
    return found


def valid_download(path):
    if not path.is_file() or path.stat().st_size < 1024:
        return False
    with path.open("rb") as stream:
        header = stream.read(256).lstrip().lower()
    return not header.startswith((b"<!doctype html", b"<html", b"version https://git-lfs"))


def download_public_assets(root, requested=None):
    import gdown

    missing = []
    for name in PUBLIC_ASSETS if requested is None else requested:
        if name not in PUBLIC_ASSETS:
            raise ValueError(f"Unknown public checkpoint: {name}")
        target = root / name
        receipt = target.with_suffix(target.suffix + ".sha256")
        if valid_download(target) and receipt.is_file() and receipt.read_text().strip() == digest(target):
            print(f"Using cached checkpoint: {name}", flush=True)
        else:
            missing.append(name)
    if not missing:
        return
    try:
        entries = gdown.download_folder(CHECKPOINT_FOLDER, skip_download=True, use_cookies=False)
        if not entries:
            raise ValueError("Checkpoint folder listing is empty")
        for name in missing:
            matches = [entry for entry in entries if Path(entry.path).name == Path(name).name]
            if len(matches) != 1:
                raise ValueError(f"Expected one official checkpoint matching {name}")
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            partial = target.with_suffix(target.suffix + ".part")
            result = gdown.download(id=matches[0].id, output=str(partial), resume=True, use_cookies=False)
            if not result or not valid_download(partial):
                raise ValueError(f"Incomplete or non-binary download: {name}")
            partial.replace(target)
            target.with_suffix(target.suffix + ".sha256").write_text(digest(target), encoding="utf-8")
    except Exception as error:
        raise RuntimeError(
            "Public checkpoint download failed (Internet, Drive quota, or upstream layout). "
            "Completed files remain cached. Retry with a NEW --work directory, or attach "
            f"the four files from {CHECKPOINT_FOLDER} using --assets. Details: {error}"
        ) from error


def write_bvh(path, rest, parents, rotations, translations, fps=30):
    import numpy as np
    from scipy.spatial.transform import Rotation

    rest = np.asarray(rest)
    rotations = np.asarray(rotations)
    translations = np.asarray(translations)
    if rest.shape != (22, 3) or rotations.ndim != 3 or rotations.shape[1:] != (22, 3):
        raise ValueError("Expected 22-joint rest positions and frame/joint/axis-angle rotations")
    if translations.shape != (len(rotations), 3) or not 2 <= len(rotations) <= 3600:
        raise ValueError("Expected 2..3600 frames with matching root translations")
    if not all(np.isfinite(value).all() for value in [rest, rotations, translations]):
        raise ValueError("Non-finite motion")
    if len(parents) != 22 or parents[0] != -1 or any(
        not 0 <= parents[index] < index for index in range(1, 22)
    ):
        raise ValueError("Invalid SMPL-X hierarchy")
    order = []
    lines = ["HIERARCHY"]

    def visit(index, depth):
        indent = "  " * depth
        order.append(index)
        offset = rest[index] if index == 0 else rest[index] - rest[parents[index]]
        lines.extend([f"{indent}{'ROOT' if index == 0 else 'JOINT'} {JOINTS[index]}",
                      indent + "{", indent + "  OFFSET " + " ".join(f"{value:.9f}" for value in offset)])
        channels = "6 Xposition Yposition Zposition " if index == 0 else "3 "
        lines.append(indent + "  CHANNELS " + channels + "Xrotation Yrotation Zrotation")
        children = [child for child in range(1, 22) if parents[child] == index]
        for child in children:
            visit(child, depth + 1)
        if not children:
            lines.extend([indent + "  End Site", indent + "  {", indent + "    OFFSET 0 0 0", indent + "  }"])
        lines.append(indent + "}")

    visit(0, 0)
    angles = Rotation.from_rotvec(rotations.reshape(-1, 3)).as_euler("XYZ", degrees=True)
    angles = angles.reshape(-1, 22, 3)[:, order].reshape(len(rotations), -1)
    lines.extend(["MOTION", f"Frames: {len(rotations)}", f"Frame Time: {1 / fps:.12f}"])
    for position, angle in zip(translations, angles):
        lines.append(" ".join(f"{value:.9f}" for value in np.concatenate([position, angle])))
    Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")


def export_motion(result_path, assets, destination):
    import numpy as np
    import torch
    import smplx

    prediction = torch.load(result_path, map_location="cpu")
    parameters = prediction["smpl_params_global"]
    orient = parameters["global_orient"].reshape(-1, 3).float()
    pose = parameters["body_pose"].reshape(-1, 63).float()
    translation = parameters["transl"].reshape(-1, 3).float()
    betas = parameters["betas"].reshape(-1, 10).float()
    count = len(pose)
    if len(orient) != count or len(translation) != count or len(betas) not in (1, count):
        raise ValueError("Unexpected GVHMR parameter dimensions")
    if not all(torch.isfinite(value).all() for value in [orient, pose, translation, betas]):
        raise ValueError("GVHMR produced non-finite parameters")
    model = smplx.create(str(assets / "body_models"), model_type="smplx", gender="neutral",
                         use_pca=False, flat_hand_mean=True)
    with torch.no_grad():
        rest = model(betas=betas.mean(0, keepdim=True)).joints[0, :22].numpy()
        positions = []
        for start in range(0, count, 32):
            end = min(start + 32, count)
            output = model(global_orient=orient[start:end], body_pose=pose[start:end],
                           transl=translation[start:end],
                           betas=betas.expand(count, -1)[start:end] if len(betas) == 1 else betas[start:end],
                           left_hand_pose=torch.zeros(end - start, 45),
                           right_hand_pose=torch.zeros(end - start, 45),
                           jaw_pose=torch.zeros(end - start, 3),
                           leye_pose=torch.zeros(end - start, 3),
                           reye_pose=torch.zeros(end - start, 3),
                           expression=torch.zeros(end - start, 10))
            positions.append(output.joints[:, :22].numpy())
    parents = model.parents[:22].tolist()
    rotations = torch.cat([orient[:, None], pose.reshape(count, 21, 3)], dim=1).numpy()
    positions = np.concatenate(positions)
    write_bvh(destination / "motion.bvh", rest, parents, rotations, translation.numpy())
    np.savez_compressed(destination / "motion.npz", fps=np.array(30),
                        names=np.array(JOINTS), parents=np.array(parents), rest_positions=rest,
                        local_axis_angle=rotations, root_translation=translation.numpy(),
                        joints_global=positions, betas=betas.numpy())
    (destination / "skeleton.json").write_text(json.dumps({
        "fps": 30, "names": JOINTS, "parents": parents, "joints": positions.tolist(),
        "coordinates": "Unmodified GVHMR global coordinates, metres; not the reoriented demo render",
    }), encoding="utf-8")


def setup(work, revision):
    bootstrap = work / "bootstrap"
    run([sys.executable, "-m", "pip", "install", "--target", bootstrap, "uv==0.5.31"])
    environment = os.environ.copy()
    environment["PYTHONPATH"] = str(bootstrap)
    subprocess.run([sys.executable, "-m", "uv", "venv", "--python", "3.10", "--seed",
                    str(work / "venv")], env=environment, check=True)
    python = work / "venv/bin/python"
    repo = work / "GVHMR"
    run(["git", "clone", "https://github.com/zju3dv/GVHMR.git", repo])
    run(["git", "checkout", revision], cwd=repo)
    constraints = work / "constraints.txt"
    constraints.write_text("numpy==1.23.5\nscipy==1.13.1\nopencv-python==4.10.0.84\n"
                           "opencv-python-headless==4.10.0.84\npytorch-lightning==2.3.0\n"
                           "setuptools<81\n", encoding="utf-8")
    run([python, "-m", "pip", "install", "numpy==1.23.5", "setuptools<81", "wheel", "cython"])
    run([python, "-m", "pip", "install", "--no-build-isolation", "-c", constraints,
         "-r", repo / "requirements.txt"])
    run([python, "-m", "pip", "install", "--no-deps", "-e", repo])
    run([python, "-m", "pip", "install", "gdown==5.2.0"])
    run([python, "-m", "pip", "check"])
    return repo, python


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    videos = parser.add_mutually_exclusive_group()
    videos.add_argument("--video", type=Path, help="Your own local video instead of the official tennis demo")
    videos.add_argument("--demo", action="store_true", help="Use the official tennis sample (default without --video)")
    parser.add_argument("--assets", type=Path, help="Search this folder for attached model files; default /kaggle/input/datasets/nameonlu/avatar3d")
    parser.add_argument("--cache", type=Path, default=Path("/kaggle/working/gvhmr-checkpoints"))
    parser.add_argument("--work", type=Path, default=Path("/kaggle/working/motion-extract"))
    parser.add_argument("--revision", default="main", help="Upstream ref; resolved commit is recorded")
    parser.add_argument("--start", type=float, default=0)
    parser.add_argument("--seconds", type=float, default=10)
    parser.add_argument("--moving-camera", action="store_true")
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--export-result", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--destination", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--download-checkpoints", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--needed-checkpoint", choices=PUBLIC_ASSETS, action="append", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.download_checkpoints:
        download_public_assets(args.cache.resolve(), args.needed_checkpoint)
        return
    if args.export_result:
        if not args.assets or not args.destination:
            parser.error("Export requires --assets and --destination")
        validate_assets(args.assets)
        export_motion(args.export_result, args.assets.resolve(), args.destination)
        return
    if args.video and not args.video.is_file():
        parser.error("--video must point to an existing local video; omit it to use the official demo")
    if not 1 <= args.seconds <= 30 or not 0 <= args.start < float("inf"):
        parser.error("Use a finite start >=0 and a 1..30 second test clip")
    if not shutil.which("ffmpeg") or not shutil.which("git"):
        parser.error("ffmpeg and git must be on PATH")
    try:
        attached = find_attached_assets((args.assets or Path("/kaggle/input/datasets/nameonlu/avatar3d")).resolve())
    except ValueError as error:
        parser.error(str(error))
    if args.preflight_only:
        print("Body models found. Missing public checkpoints will download automatically.")
        print("Video: " + (str(args.video) if args.video else "official bundled tennis demo"))
        print("GPU, dependencies, downloads and inference have NOT been tested.")
        return
    work = args.work.resolve()
    if work.exists():
        parser.error("--work must be a NEW directory; previous results will not be overwritten")
    run(["nvidia-smi"])
    work.mkdir(parents=True)
    repo, python = setup(work, args.revision)
    assets = work / "assets"
    for name, source in attached.items():
        target = assets / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.symlink_to(source)
    missing_public = [name for name in PUBLIC_ASSETS if name not in attached]
    if missing_public:
        cache = args.cache.resolve()
        download_command = [python, Path(__file__).resolve(), "--download-checkpoints", "--cache", cache]
        for name in missing_public:
            download_command.extend(["--needed-checkpoint", name])
        run(download_command)
        for name in missing_public:
            target = assets / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.symlink_to(cache / name)
    validate_assets(assets)
    checkpoints = repo / "inputs/checkpoints"
    for relative in ASSETS:
        target = checkpoints / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            raise ValueError(f"Unexpected existing checkpoint: {target}")
        target.symlink_to(assets / relative)
    run([python, "-c", "import torch, pytorch3d; assert torch.cuda.is_available(); "
         "print(torch.cuda.get_device_name(0))"], cwd=repo)
    normalized = work / "capture.mp4"
    video = args.video.resolve() if args.video else repo / "docs/example_video/tennis.mp4"
    if not valid_download(video):
        raise ValueError("Video is missing, too small, or a Git LFS placeholder; supply --video with an actual MP4")
    run(["ffmpeg", "-nostdin", "-n", "-ss", args.start, "-i", video,
         "-t", args.seconds, "-vf", "fps=30,scale=trunc(iw*min(1\\,720/ih)/2)*2:trunc(ih*min(1\\,720/ih)/2)*2",
         "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", normalized])
    destination = work / "deliverables"
    destination.mkdir()
    manifest = {
        "status": "running", "source_sha256": digest(video),
        "source_kind": "user video" if args.video else "official GVHMR tennis smoke test, not conversational data",
        "checkpoint_source": CHECKPOINT_FOLDER,
        "normalized_sha256": digest(normalized), "source_start_seconds": args.start,
        "requested_seconds": args.seconds, "fps": 30, "static_camera": not args.moving_camera,
        "upstream_commit": run(["git", "rev-parse", "HEAD"], cwd=repo, capture=True),
        "checkpoint_sha256": {name: digest(assets / name) for name in ASSETS},
        "limitations": ["Pretrained body inference, not training or speech-conditioned generation",
                        "No reliable fingers, facial expression, contacts or wrist-twist recovery",
                        "Local avatar importer currently discards root and lower-body motion"],
    }
    manifest_path = destination / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (destination / "environment.txt").write_text(
        run([python, "-m", "pip", "freeze"], capture=True), encoding="utf-8")
    command = [python, "tools/demo/demo.py", "--video", normalized, "--output_root", work / "results", "--verbose"]
    if not args.moving_camera:
        command.append("-s")
    run(command, cwd=repo)
    result = work / "results/capture"
    run([python, Path(__file__).resolve(), "--assets", assets, "--export-result",
         result / "hmr4d_results.pt", "--destination", destination], cwd=repo)
    for source in result.glob("*.mp4"):
        shutil.copy2(source, destination / source.name)
    overlay = result / "preprocess/vitpose_video_overlay.mp4"
    if overlay.exists():
        shutil.copy2(overlay, destination / "tracked-2d-skeleton.mp4")
    manifest["status"] = "extracted; requires visual review and avatar retargeting"
    manifest["outputs"] = {file.name: digest(file) for file in destination.iterdir() if file != manifest_path}
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    archive = shutil.make_archive(str(work / "motion-review"), "zip", destination)
    print(f"Download: {archive}")


if __name__ == "__main__":
    main()
