#!/usr/bin/env python3
"""
Frame-by-frame review of a lip-synced clip, second by second.

    python frame_review.py OUT.mp4 BASE_25FPS.mp4 OUTDIR

Writes into OUTDIR:
  sec_00.png, sec_01.png, ...   one contact sheet per second: every frame (25/s) of the lower face, zoomed, with its number
                                and two measurements under it. A RED frame = a brightness pop (see below).
  close_ups.png                 the most suspicious frames in large: base | frame-1 | frame | frame+1 | change vs frame-1
  frames.csv                    all numbers per frame
and prints a per-second table.

Measurements per frame (all on the lower face, from MediaPipe landmarks):
  skin  = mean brightness of the cheeks/chin/jaw skin MINUS the median of the 6 neighbouring frames   (a flash = a pop up that goes away)
  lip   = same for the lips
  flat  = share of flat (edge-free) lower-face pixels that are much brighter than BOTH the frame 2 before and 2 after
  gap   = opening between the inner lips, % of face height;   teeth = share of the open mouth that is clipped white
A frame is marked red if skin pops by more than 3 levels, or lips by more than 12, or flat > 3 %.
"""
import sys, os, csv, cv2, numpy as np
import mediapipe as mp

OUT, BASE, OD = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OD, exist_ok=True)
INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LOWER = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 2, 98, 327]
FPS = 25


def read(p):
    c = cv2.VideoCapture(p); fr = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        fr.append(f)
    return fr


def src_idx(i, n):
    k, r = divmod(i, n)
    return r if k % 2 == 0 else n - 1 - r


def poly(shape, L, ids):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillConvexPoly(m, np.round(L[ids]).astype(np.int32), 1)
    return m.astype(bool)


out, base = read(OUT), read(BASE)
if not out or not base:
    raise SystemExit("could not read a video")
H, W = out[0].shape[:2]
if base[0].shape != out[0].shape:
    print(f"NOTE: base is {base[0].shape[:2]}, output {out[0].shape[:2]}: base panels skipped")
    base = None
N = len(out)
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)
LM = [None] * N
for i, f in enumerate(out):
    q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
    if q.multi_face_landmarks:
        LM[i] = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
good = [i for i in range(N) if LM[i] is not None]
if len(good) < 10:
    raise SystemExit("face found in fewer than 10 frames")
for i in range(N):                                   # fill misses from the nearest good frame
    if LM[i] is None:
        LM[i] = LM[min(good, key=lambda g: abs(g - i))]

G = [cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2) for f in out]
M = []
for i in range(N):
    L = LM[i]; fs = float(np.linalg.norm(L[10] - L[152]))
    IN, OU, LO = poly(out[0].shape, L, INNER), poly(out[0].shape, L, OUTER), poly(out[0].shape, L, LOWER)
    k = max(3, int(fs * 0.03)) | 1
    OUd = cv2.dilate(OU.astype(np.uint8), np.ones((k * 3, k * 3), np.uint8)).astype(bool)
    LIPS, SKIN = OU & ~IN, LO & ~OUd
    Y = cv2.cvtColor(out[i], cv2.COLOR_BGR2GRAY).astype(np.float32)
    m = dict(i=i, fs=fs, skinY=float(Y[SKIN].mean()), lipY=float(Y[LIPS].mean()) if LIPS.any() else 0.0,
             gap=float((L[14, 1] - L[13, 1]) / fs * 100),
             teeth=float((Y[IN] > 240).mean()) if IN.sum() > 30 else 0.0, flat=0.0)
    if 2 <= i < N - 2:
        T = G[i] - np.maximum(G[i - 2], G[i + 2]); gm = np.zeros_like(T)
        for j in (i - 2, i, i + 2):
            gm = np.maximum(gm, np.hypot(cv2.Sobel(G[j], cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(G[j], cv2.CV_32F, 0, 1, ksize=3)) / 8.0)
        near = cv2.dilate(LO.astype(np.uint8), np.ones((41, 41), np.uint8)).astype(bool)
        m["flat"] = float(((T > 15) & (gm < 6.0) & near).sum() / max(1, LO.sum()))
    M.append(m)


def pop(key, i):
    nb = [M[j][key] for j in range(max(0, i - 3), min(N, i + 4)) if j != i]
    return M[i][key] - float(np.median(nb))


for i in range(N):
    M[i]["dskin"], M[i]["dlip"] = pop("skinY", i), pop("lipY", i)
    M[i]["red"] = abs(M[i]["dskin"]) > 3 or abs(M[i]["dlip"]) > 12 or M[i]["flat"] > 0.03
    M[i]["score"] = max(abs(M[i]["dskin"]) / 3, abs(M[i]["dlip"]) / 12, M[i]["flat"] / 0.03)

# smoothed crop centre so the tiles do not jitter
cx = np.array([LM[i][OUTER].mean(0)[0] for i in range(N)]); cy = np.array([LM[i][OUTER].mean(0)[1] for i in range(N)])
sm = lambda a: np.array([np.median(a[max(0, j - 2):j + 3]) for j in range(len(a))])
cx, cy = sm(cx), sm(cy)
fsm = float(np.median([m["fs"] for m in M]))
TW, TH = 256, 176


def crop(img, i, zoom=1.0):
    hw, hh = 0.78 * fsm / zoom, 0.54 * fsm / zoom
    x0, x1 = int(max(0, cx[i] - hw)), int(min(W, cx[i] + hw)); y0, y1 = int(max(0, cy[i] - hh)), int(min(H, cy[i] + hh))
    return cv2.resize(img[y0:y1, x0:x1], (TW, TH), interpolation=cv2.INTER_CUBIC)


nsec = (N + FPS - 1) // FPS
print(f"{N} frames = {N / FPS:.1f} s\n")
print(f"{'sec':>4} {'red frames (frame number)':<42}{'worst skin pop':>15}{'worst lip pop':>14}{'worst flat%':>12}{'max teeth%':>11}{'gap% min/med/max':>20}")
for s in range(nsec):
    a, b = s * FPS, min(N, (s + 1) * FPS)
    tiles = []
    for i in range(a, b):
        t = crop(out[i], i)
        col = (0, 0, 255) if M[i]["red"] else (0, 200, 0)
        cv2.rectangle(t, (0, 0), (TW - 1, TH - 1), col, 3 if M[i]["red"] else 1)
        cv2.rectangle(t, (0, TH - 34), (TW, TH), (0, 0, 0), -1)
        cv2.putText(t, f"#{i}  t={i / FPS:.2f}s", (4, TH - 20), 0, 0.45, (255, 255, 255), 1)
        cv2.putText(t, f"skin{M[i]['dskin']:+.1f} lip{M[i]['dlip']:+.0f} flat{100 * M[i]['flat']:.0f}%", (4, TH - 5), 0, 0.42, col, 1)
        tiles.append(t)
    while len(tiles) % 5:
        tiles.append(np.zeros_like(tiles[0]))
    sheet = np.vstack([np.hstack(tiles[r:r + 5]) for r in range(0, len(tiles), 5)])
    cv2.imwrite(f"{OD}/sec_{s:02d}.png", sheet)
    rr = [i for i in range(a, b) if M[i]["red"]]
    g = np.array([M[i]["gap"] for i in range(a, b)])
    print(f"{s:>4} {(','.join(map(str, rr)) or '-'):<42}{max(abs(M[i]['dskin']) for i in range(a, b)):>15.1f}"
          f"{max(abs(M[i]['dlip']) for i in range(a, b)):>14.1f}{100 * max(M[i]['flat'] for i in range(a, b)):>12.1f}"
          f"{100 * max(M[i]['teeth'] for i in range(a, b)):>11.0f}{g.min():>8.1f}/{np.median(g):.1f}/{g.max():.1f}")

# close-ups of the 8 most suspicious frames
worst = sorted(sorted(range(1, N - 1), key=lambda i: -M[i]["score"])[:8])
rows = []
for i in worst:
    bi = src_idx(i, len(base)) if base else None
    panels = [crop(base[bi], i, 1.4) if base else np.zeros((TH, TW, 3), np.uint8), crop(out[i - 1], i, 1.4), crop(out[i], i, 1.4), crop(out[i + 1], i, 1.4)]
    d = (out[i].astype(np.float32).mean(2) - out[i - 1].astype(np.float32).mean(2))
    hm = np.zeros((H, W, 3), np.uint8); hm[..., 2] = np.clip(d * 5, 0, 255).astype(np.uint8); hm[..., 0] = np.clip(-d * 5, 0, 255).astype(np.uint8)
    panels.append(crop(hm, i, 1.4))
    for p, name in zip(panels, ("base", f"#{i - 1}", f"#{i}  t={i / FPS:.2f}s", f"#{i + 1}", "change vs prev (red=brighter)")):
        cv2.putText(p, name, (4, 18), 0, 0.5, (0, 255, 255), 1)
    rows.append(np.hstack(panels))
cv2.imwrite(f"{OD}/close_ups.png", np.vstack(rows))
with open(f"{OD}/frames.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["frame", "time_s", "skin_pop", "lip_pop", "flat_frac", "gap_pct", "teeth_clipped", "red"])
    for m in M:
        w.writerow([m["i"], f"{m['i'] / FPS:.2f}", f"{m['dskin']:.2f}", f"{m['dlip']:.2f}", f"{m['flat']:.4f}", f"{m['gap']:.2f}", f"{m['teeth']:.3f}", int(m["red"])])
print(f"\nwrote {nsec} sheets sec_XX.png, close_ups.png, frames.csv in {OD}")
