#!/usr/bin/env python3
"""
Compare the mouth opening frame by frame across clips (same audio, same base, same seed -> any difference comes from what you changed).

    python gap_compare.py LABEL1=clip1.mp4 LABEL2=clip2.mp4 ... [--from 74 --to 90]

Prints, for frames FROM..TO, the inner-lip gap (% of face height) of each clip, then a summary:
  closed frames in the window (gap < 1.0), the biggest one-frame change in the gap, and the number of one-frame changes > 2.5 points in the whole clip.
"""
import sys, os, subprocess, tempfile, cv2, numpy as np
import mediapipe as mp

args = sys.argv[1:]
lo, hi = 74, 90
if "--from" in args:
    i = args.index("--from"); lo = int(args[i + 1]); del args[i:i + 2]
if "--to" in args:
    i = args.index("--to"); hi = int(args[i + 1]); del args[i:i + 2]
clips = [a.split("=", 1) for a in args]
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)


def series(path):
    tmp = os.path.join(tempfile.mkdtemp(), "v.mp4")
    subprocess.run(f'ffmpeg -loglevel error -y -nostdin -i "{path}" -r 25 -crf 18 {tmp}', shell=True, check=True)
    c = cv2.VideoCapture(tmp); g = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        H, W = f.shape[:2]
        q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
        if not q.multi_face_landmarks:
            g.append(np.nan); continue
        L = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
        g.append((L[14, 1] - L[13, 1]) / np.linalg.norm(L[10] - L[152]) * 100)
    return np.array(g)


S = {n: series(p) for n, p in clips}
names = list(S)
print(f"{'frame':>6} " + " ".join(f"{n[:16]:>16}" for n in names))
for i in range(lo, hi + 1):
    print(f"{i:>6} " + " ".join(f"{S[n][i]:>16.1f}" if i < len(S[n]) else f"{'-':>16}" for n in names))
print()
for n in names:
    g = S[n]; w = g[lo:hi + 1]; d = np.abs(np.diff(np.nan_to_num(g)))
    print(f"{n[:24]:<24} closed frames in {lo}-{hi}: {int((w < 1.0).sum()):>2}   biggest one-frame change in window: {np.nanmax(np.abs(np.diff(w))):.1f}   "
          f"one-frame changes > 2.5 in whole clip: {int((d > 2.5).sum())}")
