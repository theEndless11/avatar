#!/usr/bin/env python3
"""
Remove frame-to-frame brightness/colour pops of the whole lower face (jaw, chin, cheeks, mouth area) from a lip-synced clip.

    python jaw_deflicker.py IN.mp4 OUT.mp4 [strength=1.0]

For every frame it measures the mean Lab lightness / a / b of the lower-face skin, subtracts the median of the 8 neighbouring frames (the
slow trend, e.g. real shading change when the jaw opens, is kept), and shifts the lower face by minus that pop. The shift is limited to
+-5 (L) / +-3 (a,b) Lab units and feathered. Texture and mouth shape are untouched. OUT keeps the audio of IN.
"""
import sys, os, subprocess, tempfile, cv2, numpy as np
import mediapipe as mp

IN, OUT = sys.argv[1], sys.argv[2]
S = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LOWER = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 2, 98, 327]
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)


def hull(shape, L, ids):
    m = np.zeros(shape[:2], np.uint8); cv2.fillConvexPoly(m, np.round(L[ids]).astype(np.int32), 1); return m.astype(bool)


c = cv2.VideoCapture(IN); fr = []
while True:
    ok, f = c.read()
    if not ok:
        break
    fr.append(f)
N = len(fr); H, W = fr[0].shape[:2]
reg, mean = [], np.full((N, 3), np.nan)
for i, f in enumerate(fr):
    q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
    if not q.multi_face_landmarks:
        reg.append(None); continue
    L = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
    fs = np.linalg.norm(L[10] - L[152]); k = max(3, int(fs * .03)) | 1
    OU, LO = hull(f.shape, L, OUTER), hull(f.shape, L, LOWER)
    SK = LO & ~cv2.dilate(OU.astype(np.uint8), np.ones((k * 3, k * 3), np.uint8)).astype(bool)
    soft = cv2.GaussianBlur(LO.astype(np.float32), (0, 0), max(3.0, fs * 0.05))
    lab = cv2.cvtColor(f.astype(np.float32) / 255.0, cv2.COLOR_BGR2LAB)
    mean[i] = lab[SK].mean(0)
    reg.append(soft)
pop = np.zeros((N, 3))
for ch in range(3):
    v = mean[:, ch]
    for j in range(N):
        nb = np.delete(v[max(0, j - 4):j + 5], min(j, 4)); nb = nb[~np.isnan(nb)]
        pop[j, ch] = 0 if np.isnan(v[j]) or len(nb) == 0 else v[j] - np.median(nb)
lim = np.array([5.0, 3.0, 3.0])
corr = -np.clip(pop, -lim, lim) * S
print(f"brightness pops removed: std of L pop {np.nanstd(pop[:, 0]):.2f}; frames with |L pop| > 1.5: {int((np.abs(pop[:, 0]) > 1.5).sum())}; largest {np.abs(pop[:, 0]).max():.1f}")
tmp = os.path.join(tempfile.mkdtemp(), "d.mp4")
vw = cv2.VideoWriter(tmp, cv2.VideoWriter_fourcc(*"mp4v"), 25, (W, H))
for i, f in enumerate(fr):
    if reg[i] is None:
        vw.write(f); continue
    X = cv2.cvtColor(f.astype(np.float32) / 255.0, cv2.COLOR_BGR2LAB) + reg[i][..., None] * corr[i][None, None, :].astype(np.float32)
    vw.write((np.clip(cv2.cvtColor(X, cv2.COLOR_LAB2BGR), 0, 1) * 255 + 0.5).astype(np.uint8))
vw.release()
subprocess.run(f'ffmpeg -loglevel error -y -nostdin -i {tmp} -i "{IN}" -map 0:v -map 1:a? -c:v libx264 -crf 14 -pix_fmt yuv420p -c:a copy -shortest "{OUT}"', shell=True, check=True)
print("wrote", OUT)
