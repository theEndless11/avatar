#!/usr/bin/env python3
"""
Is the whole lower face (jaw, chin, cheeks) flickering more than REAL footage does?

    python shimmer_report.py LABEL=clip.mp4 [LABEL=clip.mp4 ...]      (put the real clip first)

Per clip it measures, on the lower-face SKIN (lips excluded) and on an UPPER-face control patch (cheekbones, which the model does not redraw):
  brightness pop  = frame brightness minus the median of its 8 neighbours -> std in gray levels, and how many frames pop by more than 1.5 / 3 levels
  texture flicker = how much the fine texture (stubble) changes from one frame to the next, relative to its neighbours
  edge flicker    = how much the brightness of a thin band along the JAW OUTLINE changes against its neighbouring frames
  relative jitter = sub-pixel shake of the lower-face cheeks relative to the upper-face cheekbones (phase correlation), std in pixels:
                    the generated lower face is re-warped into every frame, so it can wobble against the untouched upper face
and the lower/upper ratio of each. A clip whose lower-face numbers are far above REAL's (and above its own upper-face control) has jaw shimmer.
"""
import sys, cv2, numpy as np
import mediapipe as mp

OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LOWER = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 2, 98, 327]
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=False, max_num_faces=1, refine_landmarks=True)


def hull(shape, L, ids):
    m = np.zeros(shape[:2], np.uint8); cv2.fillConvexPoly(m, np.round(L[ids]).astype(np.int32), 1); return m.astype(bool)


def measure(path):
    c = cv2.VideoCapture(path); fr = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        fr.append(f)
    H, W = fr[0].shape[:2]
    pts = []
    for f in fr:
        q = fm.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
        pts.append(np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark]) if q.multi_face_landmarks else None)
    G = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32) for f in fr]
    HP = [g - cv2.GaussianBlur(g, (0, 0), 3) for g in G]
    low, up, tl, tu = [], [], [], []
    edge, rel = [], []
    GB = [cv2.GaussianBlur(g, (0, 0), 1.5) for g in G]
    win_cache = {}

    def patch_shift(a, b, box):
        x0, y0, x1, y1 = [int(v) for v in box]
        if x1 - x0 < 24 or y1 - y0 < 24 or x0 < 0 or y0 < 0 or x1 > W or y1 > H:
            return None
        key = (x1 - x0, y1 - y0)
        if key not in win_cache:
            win_cache[key] = cv2.createHanningWindow((x1 - x0, y1 - y0), cv2.CV_32F)
        (dx, dy), resp = cv2.phaseCorrelate(a[y0:y1, x0:x1].copy(), b[y0:y1, x0:x1].copy(), win_cache[key])
        return (dx, dy) if resp > 0.03 else None

    for i in range(1, len(fr) - 1):
        L = pts[i]
        if L is None or pts[i - 1] is None or pts[i + 1] is None:
            low.append(np.nan); up.append(np.nan); tl.append(np.nan); tu.append(np.nan); edge.append(np.nan); rel.append((np.nan, np.nan)); continue
        fs = np.linalg.norm(L[10] - L[152]); k = max(3, int(fs * .03)) | 1
        OU, LO = hull(fr[0].shape, L, OUTER), hull(fr[0].shape, L, LOWER)
        SK = LO & ~cv2.dilate(OU.astype(np.uint8), np.ones((k * 3, k * 3), np.uint8)).astype(bool)
        yEye, yNose = L[[33, 263]].mean(0)[1], L[1][1]
        UP = np.zeros(fr[0].shape[:2], bool)
        for cx in (L[234][0] * 0.35 + L[1][0] * 0.65, L[454][0] * 0.35 + L[1][0] * 0.65):
            UP[int(yEye + 0.25 * (yNose - yEye)):int(yEye + 0.85 * (yNose - yEye)), int(cx - fs * 0.09):int(cx + fs * 0.09)] = True
        low.append(G[i][SK].mean()); up.append(G[i][UP].mean())
        band = np.zeros(fr[0].shape[:2], np.uint8)
        cv2.polylines(band, [np.round(L[[58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288]]).astype(np.int32)], False, 1, max(5, int(fs * 0.08)))
        band = band.astype(bool)
        edge.append(np.abs(GB[i][band] - 0.5 * (GB[i - 1][band] + GB[i + 1][band])).mean())
        # sub-pixel shake of the two lower-face cheeks vs the two upper-face cheekbones (this frame -> next frame)
        lows, ups = [], []
        for side in (0, 1):
            if side == 0:
                lb = (L[234][0] + 0.06 * fs, L[1][1] + 0.05 * fs, L[61][0] - 0.06 * fs, L[152][1] - 0.12 * fs)
                cx = L[234][0] * 0.35 + L[1][0] * 0.65
            else:
                lb = (L[291][0] + 0.06 * fs, L[1][1] + 0.05 * fs, L[454][0] - 0.06 * fs, L[152][1] - 0.12 * fs)
                cx = L[454][0] * 0.35 + L[1][0] * 0.65
            ub = (cx - fs * 0.09, yEye + 0.25 * (yNose - yEye), cx + fs * 0.09, yEye + 0.85 * (yNose - yEye))
            a, b = patch_shift(HP[i], HP[i + 1], lb), patch_shift(HP[i], HP[i + 1], ub)
            if a is not None and b is not None:
                lows.append(a); ups.append(b)
        rel.append(np.mean(lows, 0) - np.mean(ups, 0) if lows else (np.nan, np.nan))
        tl.append(np.abs(HP[i][SK] - 0.5 * (HP[i - 1][SK] + HP[i + 1][SK])).mean())
        tu.append(np.abs(HP[i][UP] - 0.5 * (HP[i - 1][UP] + HP[i + 1][UP])).mean())

    def pop(a):
        a = np.array(a, float); med = np.array([np.nanmedian(np.delete(a[max(0, j - 4):j + 5], min(j, 4))) for j in range(len(a))]); return a - med
    r = np.array(rel, float)
    jit = []
    for ch in (0, 1):
        v = r[:, ch]; med = np.array([np.nanmedian(v[max(0, j - 2):j + 3]) for j in range(len(v))])
        jit.append(float(np.nanstd(v - med)))
    return pop(low), pop(up), np.nanmean(tl), np.nanmean(tu), len(fr), float(np.nanmean(edge)), jit


rows = []
for a in sys.argv[1:]:
    name, path = a.split("=", 1)
    pl, pu, tl, tu, n, ed, jit = measure(path)
    rows.append((name, n, np.nanstd(pl), np.nanstd(pu), int((np.abs(pl) > 1.5).sum()), int((np.abs(pl) > 3).sum()), tl, tu, ed, jit))
print(f"{'clip':<24}{'frames':>7}{'jaw pop':>9}{'ctrl pop':>9}{'>1.5':>6}{'>3':>4}{'jaw tex':>8}{'ctl tex':>8}{'edge flick':>11}{'jitter x px':>12}{'jitter y px':>12}")
for n, fr, a, b, c1, c3, tl, tu, ed, jit in rows:
    print(f"{n[:23]:<24}{fr:>7}{a:>9.2f}{b:>9.2f}{c1:>6}{c3:>4}{tl:>8.2f}{tu:>8.2f}{ed:>11.2f}{jit[0]:>12.3f}{jit[1]:>12.3f}")
print("\njaw/ctrl pop = brightness jump between neighbouring frames (gray levels, std); >1.5 / >3 = number of frames that pop that much.")
print("edge flick = brightness change of the jaw-outline band vs neighbouring frames.   jitter = sub-pixel shake of the lower-face cheeks vs the upper-face cheekbones (px, std).")
print("Compare every row with REAL: a clip well above REAL in edge flick or jitter has the 'seismic' wobble.")
