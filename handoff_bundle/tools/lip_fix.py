#!/usr/bin/env python3
"""
Pull the lip colour of a lip-synced clip toward how REAL lips behave for the same mouth opening.

    python lip_fix.py REAL.mp4 OUT.mp4 FIXED.mp4 [strength 0..1, default 0.85]

1. From the REAL clip it learns, per mouth opening (inner-lip gap, % of face height), how the lips differ from the face's own
   skin in Lab lightness / a / b.  (Relative to the skin of the same frame, so a differently lit base does not matter.)
2. For every frame of OUT it measures the same thing, takes the difference to what real lips do at that opening, and shifts ONLY the
   lip pixels (outer lip outline minus the open mouth, feathered) by that difference.  Skin, teeth and mouth interior are untouched.
3. The corrections are smoothed over 3 frames, limited to +-6 Lab units, and applied at `strength`.
FIXED.mp4 keeps the audio of OUT.  Check the result with lip_tone.py (closed/open rows and the jump line should move toward REAL).
"""
import sys, os, subprocess, tempfile, cv2, numpy as np
import mediapipe as mp

REAL, OUT, FIXED = sys.argv[1:4]
STRENGTH = float(sys.argv[4]) if len(sys.argv) > 4 else 0.85
CLAMP = 6.0
INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LOWER = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 2, 98, 327]
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)


def poly(shape, L, ids):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillConvexPoly(m, np.round(L[ids]).astype(np.int32), 1)
    return m.astype(bool)


def to25(path):
    tmp = os.path.join(tempfile.mkdtemp(), "v25.mp4")
    subprocess.run(f'ffmpeg -loglevel error -y -nostdin -i "{path}" -r 25 -crf 14 {tmp}', shell=True, check=True)
    return tmp


def frames(path):
    c = cv2.VideoCapture(path); fr = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        fr.append(f)
    return fr


def regions(f):
    H, W = f.shape[:2]
    q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
    if not q.multi_face_landmarks:
        return None
    L = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
    fs = float(np.linalg.norm(L[10] - L[152]))
    IN, OU, LO = poly(f.shape, L, INNER), poly(f.shape, L, OUTER), poly(f.shape, L, LOWER)
    k = max(3, int(fs * 0.03)) | 1
    SKIN = LO & ~cv2.dilate(OU.astype(np.uint8), np.ones((k * 3, k * 3), np.uint8)).astype(bool)
    return dict(gap=float((L[14, 1] - L[13, 1]) / fs * 100), IN=IN, LIPS=OU & ~IN, SKIN=SKIN, fs=fs)


def lab(f):
    return cv2.cvtColor(f.astype(np.float32) / 255.0, cv2.COLOR_BGR2LAB)


def rel(f, R):
    """lips minus skin, in Lab (3 numbers)"""
    if R is None or R["LIPS"].sum() < 30 or R["SKIN"].sum() < 100:
        return None
    X = lab(f)
    return X[R["LIPS"]].mean(0) - X[R["SKIN"]].mean(0)


# ---- 1. learn what real lips do ----
rf = frames(to25(REAL))
pts = []
for f in rf:
    R = regions(f); d = rel(f, R)
    if d is not None:
        pts.append((R["gap"], *d))
P = np.array(pts)
if len(P) < 30:
    raise SystemExit("real clip: face/lips found in fewer than 30 frames")
P = P[np.argsort(P[:, 0])]
K = 6
groups = np.array_split(P, K)
gx = np.array([np.median(g[:, 0]) for g in groups])
gy = np.array([np.median(g[:, 1:], axis=0) for g in groups])
print("what REAL lips do (lip minus skin, Lab) by mouth opening:")
for x, y in zip(gx, gy):
    print(f"   gap {x:5.1f}%   dL {y[0]:+6.1f}   da {y[1]:+6.1f}   db {y[2]:+6.1f}")


def target(gap):
    return np.array([np.interp(gap, gx, gy[:, c]) for c in range(3)])


# ---- 2. measure the output and work out the corrections ----
of = frames(to25(OUT))
N = len(of)
RS = [regions(f) for f in of]
C = np.zeros((N, 3)); have = np.zeros(N, bool)
for i, f in enumerate(of):
    d = rel(f, RS[i])
    if d is not None:
        C[i] = np.clip(target(RS[i]["gap"]) - d, -CLAMP, CLAMP); have[i] = True
for i in range(N):
    if not have[i]:
        C[i] = C[i - 1] if i else 0
Cs = np.array([C[max(0, i - 1):i + 2].mean(0) for i in range(N)]) * STRENGTH
print(f"\ncorrection applied (mean absolute, Lab units): dL {np.abs(Cs[:, 0]).mean():.2f}  da {np.abs(Cs[:, 1]).mean():.2f}  db {np.abs(Cs[:, 2]).mean():.2f}"
      f"   (largest dL {np.abs(Cs[:, 0]).max():.1f})")

# ---- 3. apply to the lips only ----
tmp = os.path.join(tempfile.mkdtemp(), "fixed_noaudio.mp4")
H, W = of[0].shape[:2]
vw = cv2.VideoWriter(tmp, cv2.VideoWriter_fourcc(*"mp4v"), 25, (W, H))
for i, f in enumerate(of):
    R = RS[i]
    if R is None:
        vw.write(f); continue
    er = max(1, int(R["fs"] * 0.004)) * 2 + 1
    m = cv2.erode(R["LIPS"].astype(np.uint8), np.ones((er, er), np.uint8)).astype(np.float32)
    m = cv2.GaussianBlur(m, (0, 0), max(1.5, R["fs"] * 0.012))[..., None]
    m = m * (1.0 - cv2.GaussianBlur(R["IN"].astype(np.float32), (0, 0), 1.5)[..., None])   # never touch the mouth interior
    X = lab(f)
    X = X + m * Cs[i][None, None, :].astype(np.float32)
    g = np.clip(cv2.cvtColor(X, cv2.COLOR_LAB2BGR), 0, 1)
    vw.write((g * 255 + 0.5).astype(np.uint8))
vw.release()
subprocess.run(f'ffmpeg -loglevel error -y -nostdin -i {tmp} -i "{OUT}" -map 0:v -map 1:a? -c:v libx264 -crf 14 -pix_fmt yuv420p -c:a copy -shortest "{FIXED}"', shell=True, check=True)
print(f"\nwrote {FIXED}")
