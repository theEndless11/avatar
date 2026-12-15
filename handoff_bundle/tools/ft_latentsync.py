#!/usr/bin/env python3
"""
Fine-tune LatentSync 1.6 on ONE person's footage, then test it. One file, four stages:

  python ft_latentsync.py setup                                   # once: code, python 3.10 env, weights
  python ft_latentsync.py prep  --video /path/12min.mp4 [--tts_wav /path/tts.wav]
  python ft_latentsync.py train --bench                           # 40 steps, prints seconds/step -> cost
  python ft_latentsync.py train --steps 3000                      # the real run (checkpoint every 500)
  python ft_latentsync.py eval  --base /path/base.mp4 --audio /path/speech.wav --ckpt auto

Needs a Linux box with an NVIDIA GPU of >= 80 GB (A100-80GB / H100): LatentSync's own README says the 512 px
stage-2 training needs 55 GB. A Kaggle T4 cannot do this stage. Internet is needed (HuggingFace + GitHub).
Everything lives under $FT_ROOT (default ~/ls_ft).
"""
import argparse, glob, json, os, shutil, subprocess, sys, time

ROOT = os.path.abspath(os.path.expanduser(os.environ.get("FT_ROOT", "~/ls_ft")))
REPO = f"{ROOT}/LatentSync"
ENV = f"{ROOT}/env"
PY = f"{ENV}/bin/python"
DATA = f"{ROOT}/data"
RUNS = f"{ROOT}/runs"
CK = f"{REPO}/checkpoints"
HOLDOUT_SEC = 60     # last minute of the footage is never trained on
SEG_SEC = 8          # training clips (LatentSync wants 5-10 s)
TRAIN_CFG = f"{ROOT}/ft_stage2_512.yaml"


def say(*a):
    print(" ".join(str(x) for x in a), flush=True)


def sh(cmd, check=True, cwd=None, env=None, quiet=False):
    e = dict(os.environ, MPLBACKEND="Agg", PYTHONUNBUFFERED="1")
    e.update(env or {})
    r = subprocess.run(cmd, shell=True, cwd=cwd, env=e, capture_output=quiet, text=True)
    if check and r.returncode != 0:
        say(f"FAILED ({r.returncode}): {cmd}")
        if quiet:
            say((r.stdout or "")[-2000:] + (r.stderr or "")[-2000:])
        raise SystemExit(1)
    return r


def envpy(code, **kw):
    path = f"{ROOT}/_snippet.py"
    open(path, "w").write(code)
    env = dict(kw.pop("env", None) or {})
    env["PYTHONPATH"] = REPO          # the snippet lives in ROOT, so python would not look in the repo otherwise
    return sh(f"{PY} {path}", cwd=REPO, env=env, **kw)


def probe(path):
    r = subprocess.run(
        f'ffprobe -v error -show_entries format=duration:stream=codec_type,width,height,r_frame_rate -of json "{path}"',
        shell=True, capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    v = [s for s in j.get("streams", []) if s.get("codec_type") == "video"]
    a = [s for s in j.get("streams", []) if s.get("codec_type") == "audio"]
    return dict(dur=float(j.get("format", {}).get("duration", 0)), has_audio=bool(a),
                w=v[0]["width"] if v else 0, h=v[0]["height"] if v else 0)


# ---------------------------------------------------------------------------------------------- setup
def cmd_setup(a):
    os.makedirs(ROOT, exist_ok=True)
    sh("ffmpeg -version | head -1")
    sh("nvidia-smi --query-gpu=name,memory.total --format=csv")
    if not os.path.isdir(REPO):
        sh(f"git clone --depth 1 https://github.com/bytedance/LatentSync {REPO}")
    if not os.path.exists(f"{ENV}/.done"):
        say("installing python 3.10 env (5-10 min) ...")
        sh(f"{sys.executable} -m pip install -q uv")
        sh(f"{sys.executable} -m uv venv {ENV} --python 3.10")
        reqs = [l.strip() for l in open(f"{REPO}/requirements.txt")
                if l.strip() and not l.startswith(("gradio", "--extra-index-url"))]
        open(f"{ROOT}/reqs.txt", "w").write("\n".join(reqs) + "\n")
        sh(f"{sys.executable} -m uv pip install --python {PY} -q "
           f"--extra-index-url https://download.pytorch.org/whl/cu121 -r {ROOT}/reqs.txt")
        sh(f"{sys.executable} -m uv pip install --python {PY} -q setuptools wheel", check=False)
        open(f"{ENV}/.done", "w").write("ok")
    # weights. Paths mirror what LatentSync's own code asks for (checkpoints/...).
    want = [("ByteDance/LatentSync-1.6", "latentsync_unet.pt", "latentsync_unet.pt"),
            ("ByteDance/LatentSync-1.6", "whisper/tiny.pt", "whisper/tiny.pt"),
            ("ByteDance/LatentSync-1.6", "stable_syncnet.pt", "stable_syncnet.pt"),
            ("ByteDance/LatentSync-1.5", "auxiliary/syncnet_v2.model", "auxiliary/syncnet_v2.model"),
            ("ByteDance/LatentSync-1.5", "auxiliary/sfd_face.pth", "auxiliary/sfd_face.pth"),
            ("ByteDance/LatentSync-1.5", "auxiliary/vit_g_hybrid_pt_1200e_ssv2_ft.pth",
             "auxiliary/vit_g_hybrid_pt_1200e_ssv2_ft.pth")]
    if a.inference_only:      # e.g. a 16 GB card: only what the eval stage needs
        want = [w for w in want if w[1] in ("latentsync_unet.pt", "whisper/tiny.pt")]
    code = "from huggingface_hub import hf_hub_download as d\n"
    for repo, fn, dest in want:
        if not os.path.exists(f"{CK}/{dest}"):
            code += f"print('downloading {fn}', flush=True); d('{repo}', '{fn}', local_dir='{CK}')\n"
    envpy(code)
    missing = [d for _, _, d in want if not os.path.exists(f"{CK}/{d}")]
    if missing:
        say("MISSING after download (tell me the names): ", missing)
        raise SystemExit(1)
    patch_pipeline()
    say("setup OK")


PATCH_MARK = "LS_REF_PATCH"


def patch_pipeline():
    """Inference-time experiment switch (does nothing unless the env vars are set).
    LatentSync TRAINS with reference frames taken from a different moment of the video (>= 16 frames away,
    see latentsync/data/unet_dataset.py: get_frames) but at INFERENCE feeds the very same frames it is masking
    (lipsync_pipeline.py: ref_pixel_values from inference_faces). So at inference the model sees the base frame's
    own mouth and can copy it. These switches let the reference come from somewhere else:
       LS_REF_OFFSET=N   reference = the same video shifted N frames (wraps around)
       LS_REF_VIDEO=path reference = frames of another, already face-aligned 512 px video (e.g. a prepared training clip)
    """
    p = f"{REPO}/latentsync/pipelines/lipsync_pipeline.py"
    s = open(p).read()
    if PATCH_MARK in s:
        return
    old = ("            ref_pixel_values, masked_pixel_values, masks = self.image_processor.prepare_masks_and_masked_images(\n"
           "                inference_faces, affine_transform=False\n"
           "            )\n")
    new = old + (
        f"            # {PATCH_MARK}: reference frames from a different moment than the masked ones\n"
        "            ref_model_pixel_values = ref_pixel_values\n"
        "            _off = int(os.environ.get('LS_REF_OFFSET', '0'))\n"
        "            _rv = os.environ.get('LS_REF_VIDEO', '')\n"
        "            if _rv or _off:\n"
        "                if _rv:\n"
        "                    if not hasattr(self, '_ref_bank'):\n"
        "                        _c = cv2.VideoCapture(_rv); _fr = []\n"
        "                        while True:\n"
        "                            _ok, _f = _c.read()\n"
        "                            if not _ok: break\n"
        "                            _fr.append(cv2.cvtColor(_f, cv2.COLOR_BGR2RGB))\n"
        "                        self._ref_bank = np.stack(_fr)\n"
        "                    _bank = self._ref_bank\n"
        "                    _idx = [(k + _off) % len(_bank) for k in range(i * num_frames, i * num_frames + len(inference_faces))]\n"
        "                    _ref_frames = _bank[_idx]\n"
        "                else:\n"
        "                    _idx = [(k + _off) % len(faces) for k in range(i * num_frames, i * num_frames + len(inference_faces))]\n"
        "                    _ref_frames = faces[_idx]\n"
        "                ref_model_pixel_values, _, _ = self.image_processor.prepare_masks_and_masked_images(\n"
        "                    _ref_frames, affine_transform=False\n"
        "                )\n")
    assert s.count(old) == 1, "LatentSync's lipsync_pipeline.py changed - tell me"
    s = s.replace(old, new)
    old2 = ("            ref_latents = self.prepare_image_latents(\n                ref_pixel_values,")
    assert s.count(old2) == 1, "LatentSync's lipsync_pipeline.py changed (ref_latents) - tell me"
    s = s.replace(old2, old2.replace("ref_pixel_values,", "ref_model_pixel_values,"))
    open(p, "w").write(s)
    # A100/H100 support fp16 natively, but keep the T4-friendly fix in case this is run elsewhere.
    ip = f"{REPO}/scripts/inference.py"
    t = open(ip).read()
    g = "is_fp16_supported = torch.cuda.is_available() and torch.cuda.get_device_capability()[0] > 7"
    if g in t:
        t = t.replace(g, "is_fp16_supported = torch.cuda.is_available()")
    b = '    ).to("cuda")\n'
    if "enable_vae_slicing" not in t and t.count(b) == 1:
        t = t.replace(b, b + "    pipeline.enable_vae_slicing()\n")
    open(ip, "w").write(t)
    say("patched lipsync_pipeline.py (LS_REF_OFFSET / LS_REF_VIDEO switches)")


# ---------------------------------------------------------------------------------------------- prep
def cmd_prep(a):
    src = os.path.abspath(os.path.expanduser(a.video))
    if not os.path.isfile(src):
        say(f"no such file: {src}")
        raise SystemExit(1)
    info = probe(src)
    say(f"input: {info['w']}x{info['h']}, {info['dur']/60:.1f} min, audio={info['has_audio']}")
    if not info["has_audio"]:
        say("the clip has no audio track - training needs the speech. Stop.")
        raise SystemExit(1)
    if info["dur"] < HOLDOUT_SEC + 120:
        say(f"clip is only {info['dur']:.0f}s; I need at least {HOLDOUT_SEC + 120}s (1 min is held out for testing)")
        raise SystemExit(1)
    if min(info["w"], info["h"]) < 720:
        say("WARNING: under 720p. The face will be small; 512 px training works best with a face >= ~300 px in the frame.")
    shutil.rmtree(DATA, ignore_errors=True)
    for d in ("norm", "segs", "affine", "synced", "heldout"):
        os.makedirs(f"{DATA}/{d}", exist_ok=True)

    # 1. 25 fps, 16 kHz mono audio, near-lossless re-encode (frame-accurate cuts need a re-encode)
    norm = f"{DATA}/norm/all.mp4"
    sh(f'ffmpeg -y -v error -i "{src}" -vf fps=25 -c:v libx264 -crf 14 -preset fast -pix_fmt yuv420p '
       f'-c:a aac -b:a 192k -ar 16000 -ac 1 {norm}')
    dur = probe(norm)["dur"]
    cut = dur - HOLDOUT_SEC
    # 2. hold-out (never trained on) + a 10 s validation clip with 16 kHz wav
    sh(f"ffmpeg -y -v error -ss {cut:.2f} -i {norm} -c:v libx264 -crf 14 -c:a aac -ar 16000 -ac 1 {DATA}/heldout/heldout.mp4")
    sh(f"ffmpeg -y -v error -i {DATA}/heldout/heldout.mp4 -t 10 -c:v libx264 -crf 14 -c:a aac -ar 16000 -ac 1 {DATA}/heldout/val10.mp4")
    sh(f"ffmpeg -y -v error -i {DATA}/heldout/val10.mp4 -ar 16000 -ac 1 {DATA}/heldout/val10.wav")
    if a.tts_wav:
        sh(f'ffmpeg -y -v error -i "{a.tts_wav}" -t 10 -ar 16000 -ac 1 {DATA}/heldout/val_tts10.wav')
    # 3. training segments
    sh(f'ffmpeg -y -v error -t {cut:.2f} -i {norm} -f segment -segment_time {SEG_SEC} -reset_timestamps 1 '
       f'-force_key_frames "expr:gte(t,n_forced*{SEG_SEC})" -c:v libx264 -crf 14 -preset fast -c:a aac -ar 16000 -ac 1 '
       f'{DATA}/segs/seg_%04d.mp4')
    for f in sorted(glob.glob(f"{DATA}/segs/*.mp4")):
        if probe(f)["dur"] < 3.0:
            os.remove(f)
    nseg = len(glob.glob(f"{DATA}/segs/*.mp4"))
    say(f"{nseg} training segments of ~{SEG_SEC}s")

    # 4. LatentSync's own steps: face-aligned 512 crop, then keep only clips whose audio is in sync (SyncNet conf >= 3,
    #    offset fixed). Their quality filter (hyperIQA) is skipped: single-camera footage, and it needs another download.
    code = f"""
from preprocess.affine_transform import affine_transform_multi_gpus
from preprocess.sync_av import sync_av_multi_gpus
if __name__ == "__main__":
    affine_transform_multi_gpus("{DATA}/segs", "{DATA}/affine", "{ROOT}/tmp_aff", 512, 2)
    sync_av_multi_gpus("{DATA}/affine", "{DATA}/synced", "{ROOT}/tmp_sync", 2, 3)
"""
    envpy(code)
    synced = sorted(glob.glob(f"{DATA}/synced/*.mp4"))
    aff = len(glob.glob(f"{DATA}/affine/*.mp4"))
    tot = sum(probe(f)["dur"] for f in synced)
    say(f"face-aligned: {aff}/{nseg} segments; kept after the audio-sync check: {len(synced)} ({tot/60:.1f} min)")
    if len(synced) < 20:
        say("Too few clips survived. Likely causes: face often out of frame / turned away, a second voice, or audio drift. "
            "Send me this output and one 5 s sample.")
        raise SystemExit(1)
    open(f"{ROOT}/fileslist.txt", "w").write("\n".join(synced) + "\n")
    say(f"wrote {ROOT}/fileslist.txt. prep OK")


# ---------------------------------------------------------------------------------------------- train
def cmd_train(a):
    import re
    if not os.path.exists(f"{ROOT}/fileslist.txt"):
        say("run prep first")
        raise SystemExit(1)
    mem = sh("nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits", quiet=True).stdout.split()[0]
    if int(mem) < 60000 and not a.force:
        say(f"GPU has {int(mem)//1024} GB; LatentSync's stage-2 512 px training needs 55 GB (README). Use an 80 GB GPU, or --force.")
        raise SystemExit(1)
    val_wav = f"{DATA}/heldout/val_tts10.wav" if os.path.exists(f"{DATA}/heldout/val_tts10.wav") else f"{DATA}/heldout/val10.wav"
    steps = 40 if a.bench else a.steps
    code = f"""
import torch, json
from omegaconf import OmegaConf
c = OmegaConf.load("configs/unet/stage2_512.yaml")
ck = torch.load("{CK}/latentsync_unet.pt", map_location="cpu", weights_only=True)
start = int(ck.get("global_step", 0)); del ck
c.data.train_fileslist = "{ROOT}/fileslist.txt"
c.data.train_data_dir = ""
c.data.train_output_dir = "{RUNS}"
c.data.audio_embeds_cache_dir = "{ROOT}/cache/embeds"
c.data.audio_mel_cache_dir = "{ROOT}/cache/mel"
c.data.val_video_path = "{DATA}/heldout/val10.mp4"
c.data.val_audio_path = "{val_wav}"
c.data.num_workers = 8
c.ckpt.resume_ckpt_path = "{CK}/latentsync_unet.pt"
c.ckpt.save_ckpt_steps = {10**9 if a.bench else a.save_every}
c.run.max_train_steps = start + {steps}      # the script counts from the checkpoint's own step number
OmegaConf.save(c, "{TRAIN_CFG}")
print("resume step", start, "-> stop at", c.run.max_train_steps)
"""
    envpy(code)
    os.makedirs(RUNS, exist_ok=True)
    say("training (look at the tqdm line: seconds per step -> multiply by steps for the cost) ...")
    t0 = time.time()
    sh(f"{PY} -m torch.distributed.run --nnodes=1 --nproc_per_node=1 --master_port=25679 "
       f"-m scripts.train_unet --unet_config_path {TRAIN_CFG}", cwd=REPO)
    mins = (time.time() - t0) / 60
    if a.bench:
        say(f"BENCH: 40 steps incl. start-up took {mins:.1f} min. Subtract ~2-3 min of model loading, divide by 40 for sec/step.")
    else:
        say(f"train done in {mins/60:.2f} h. checkpoints: {RUNS}/train-*/checkpoints/")


# ---------------------------------------------------------------------------------------------- eval
MEASURE = r'''
import sys, json, cv2, numpy as np, mediapipe as mp
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)
res = {}
for name, path in json.loads(sys.argv[1]).items():
    c = cv2.VideoCapture(path); g = []
    while True:
        ok, f = c.read()
        if not ok: break
        H, W = f.shape[:2]; q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
        if not q.multi_face_landmarks: continue
        L = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
        g.append((L[14, 1] - L[13, 1]) / np.linalg.norm(L[10] - L[152]) * 100)
    g = np.array(g)
    if len(g):
        d = np.abs(np.diff(g)); res[name] = [len(g)] + [float(x) for x in np.percentile(g, [50, 90, 99])] + [int((d > 1.5).sum())]
print(json.dumps(res))
'''


def newest_ckpt():
    c = sorted(glob.glob(f"{RUNS}/train-*/checkpoints/checkpoint-*.pt"),
               key=lambda p: int(p.rsplit("-", 1)[1].split(".")[0]))
    return c[-1] if c else None


def cmd_eval(a):
    ckpt = newest_ckpt() if a.ckpt == "auto" else a.ckpt
    base_only = a.ckpt == "base"          # --ckpt base : just the stock model, no fine-tune needed
    if not base_only and (not ckpt or not os.path.exists(ckpt)):
        say("no checkpoint found")
        raise SystemExit(1)
    out = f"{ROOT}/eval"
    os.makedirs(out, exist_ok=True)
    offs = [x for x in a.offsets.split(",") if x != ""]
    runs = {}
    models = [("base1.6", f"{CK}/latentsync_unet.pt")] + ([] if base_only else [("finetuned", ckpt)])
    for ck_name, ck_path in models:
        for off in offs:
            for refvid in ([""] + ([a.ref_video] if a.ref_video else [])):
                if a.refvid_only and not refvid:
                    continue
                tag = f"{a.name}_{ck_name}_off{off}" + ("_refvid" if refvid else "")
                o = f"{out}/{tag}.mp4"
                env = {"LS_REF_OFFSET": off, "LS_REF_VIDEO": refvid}
                sh(f'{PY} -m scripts.inference --unet_config_path configs/unet/stage2_512.yaml '
                   f'--inference_ckpt_path "{ck_path}" --video_path "{a.base}" --audio_path "{a.audio}" '
                   f'--video_out_path {o} --inference_steps 20 --guidance_scale {a.guidance}', cwd=REPO, env=env)
                runs[tag] = o
    if os.path.exists(f"{DATA}/heldout/val10.mp4"):
        runs["REAL held-out"] = f"{DATA}/heldout/val10.mp4"
    open(f"{ROOT}/_measure.py", "w").write(MEASURE)
    r = sh(f"{PY} {ROOT}/_measure.py '{json.dumps(runs)}'", quiet=True)
    res = json.loads([l for l in r.stdout.splitlines() if l.startswith("{")][-1])
    say("\nmouth opening = inner-lip gap, % of face height (real talking: median ~5.9, p90 ~10.8). jumps = frames where it changes >1.5 pts in ONE frame (fewer = steadier)")
    say(f"{'variant':<30}{'frames':>7}{'median':>8}{'p90':>8}{'p99':>8}{'jumps':>7}")
    for k, v in res.items():
        say(f"{k:<30}{v[0]:>7}{v[1]:>8.2f}{v[2]:>8.2f}{v[3]:>8.2f}{v[4]:>7}")
    say(f"\nvideos are in {out}. Send me the table and the mp4s you want judged.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("setup"); p.add_argument("--inference_only", action="store_true")
    p = sp.add_parser("prep"); p.add_argument("--video", required=True); p.add_argument("--tts_wav", default="")
    p = sp.add_parser("train")
    p.add_argument("--steps", type=int, default=3000); p.add_argument("--save_every", type=int, default=500)
    p.add_argument("--bench", action="store_true"); p.add_argument("--force", action="store_true")
    p = sp.add_parser("eval")
    p.add_argument("--base", required=True); p.add_argument("--audio", required=True)
    p.add_argument("--ckpt", default="auto"); p.add_argument("--offsets", default="0,48")
    p.add_argument("--guidance", type=float, default=1.5); p.add_argument("--name", default="run"); p.add_argument("--refvid_only", action="store_true", help="skip the plain-reference render")
    p.add_argument("--ref_video", default="", help="a face-aligned 512 px clip from data/synced to use as reference")
    a = ap.parse_args()
    {"setup": cmd_setup, "prep": cmd_prep, "train": cmd_train, "eval": cmd_eval}[a.cmd](a)
