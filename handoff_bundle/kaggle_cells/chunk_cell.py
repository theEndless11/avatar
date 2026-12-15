# Where does the every-12-frames pulse come from?  CPU only, ~1 min.  Needs only opencv + numpy (no mediapipe).
import os, glob, subprocess, sys
try:
    import cv2, numpy as np
except Exception:
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "opencv-python-headless"], check=True)
    import cv2, numpy as np

def rhythm(p):
    c = cv2.VideoCapture(p); fr = []
    while True:
        ok, f = c.read()
        if not ok or len(fr) > 400: break
        fr.append(cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2))
    if len(fr) < 60: return None
    H, W = fr[0].shape
    lo = (slice(int(H * .5), int(H * .8)), slice(int(W * .3), int(W * .7)))      # lower face area (face is centred in these clips)
    d = np.array([np.abs(fr[i][lo] - fr[i - 1][lo]).mean() for i in range(1, len(fr))]); idx = np.arange(1, len(fr))
    out = {}
    for P in (8, 10, 12, 14, 16):
        r = [d[idx % P == o].mean() / d.mean() for o in range(P)]
        out[P] = (max(r), int(np.argmax(r)))
    return len(fr), out

print("Rhythm test: strongest phase of the frame-to-frame change at each period. Real footage stays near 1.1; a clip with a pulse stands out at one period.\n")
print(f"{'clip':<46}{'frames':>7}" + "".join(f"{'P'+str(P):>9}" for P in (8, 10, 12, 14, 16)))
seen = set()
for b in ("/kaggle/input", "/kaggle/working"):
    for p in sorted(glob.glob(f"{b}/**/*.mp4", recursive=True)):
        n = os.path.basename(p)
        if n in seen or "review" in p: continue
        seen.add(n); r = rhythm(p)
        if r: print(f"{n[:45]:<46}{r[0]:>7}" + "".join(f"{r[1][P][0]:>9.2f}" for P in (8, 10, 12, 14, 16)))

print("\n" + "=" * 90 + "\nPipeline chunking code:")
cands = [p for r in ("/tmp", os.path.expanduser("~"), "/kaggle/working") for p in glob.glob(f"{r}/**/latentsync/pipelines/lipsync_pipeline.py", recursive=True)]
if not cands: print("lipsync_pipeline.py not found - run the setup cell first")
else:
    print(cands[0])
    for i, l in enumerate(open(cands[0]).read().split("\n"), 1):
        if any(k in l for k in ("num_frames", "num_inferences", "overlap", "prev", "for i in range", "stride", "[i *", "i * ")):
            print(f"{i:>4}: {l.rstrip()}")
