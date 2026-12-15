#!/usr/bin/env python3
"""
Is this still a good START IMAGE for a lip-sync base clip?   python check_start_image.py IMAGE [IMAGE2 ...]

Measures what matters for LatentSync (it crops the face, aligns it and resizes to 512 px):
size of the face in the frame, centring, head turn / tilt, mouth state, even lighting, shadow over the mouth, clipped highlights, sharpness.
PASS / WARN / FAIL per line and an overall verdict. The thresholds are my own reasoning from how LatentSync crops, not tested limits.
"""
import sys, cv2, numpy as np
import mediapipe as mp

INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LOWER = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 2, 98, 327]
fm = mp.solutions.face_mesh.FaceMesh(static_image_mode=True, max_num_faces=2, refine_landmarks=True)


def poly(shape, L, ids):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillConvexPoly(m, np.round(L[ids]).astype(np.int32), 1)
    return m.astype(bool)


def check(path):
    img = cv2.imread(path)
    if img is None:
        print(f"{path}: cannot read"); return 0
    H, W = img.shape[:2]
    q = fm.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    print(f"\n=== {path}   {W}x{H}")
    rows = []
    add = lambda name, val, st, note="": rows.append((name, val, st, note))
    add("resolution", f"{W}x{H}", "PASS" if H >= 1080 else ("WARN" if H >= 720 else "FAIL"), "want at least 1080 px tall")
    if not q.multi_face_landmarks:
        add("face found", "no", "FAIL", "no face detected: occluded, too small or turned away")
    else:
        if len(q.multi_face_landmarks) > 1:
            add("faces", str(len(q.multi_face_landmarks)), "WARN", "more than one face; LatentSync may pick the wrong one")
        L = np.array([[p.x * W, p.y * H] for p in q.multi_face_landmarks[0].landmark])
        fh = np.linalg.norm(L[10] - L[152]); fpct = fh / H * 100
        add("face height", f"{fh:.0f} px = {fpct:.0f}% of frame", "PASS" if 40 <= fpct <= 68 else ("WARN" if 30 <= fpct < 40 or 68 < fpct <= 78 else "FAIL"),
            f"aim for about 45-60% (roughly {int(0.5 * H)}-{int(0.6 * H)} px at this size): the face is resized to 512 px, so smaller means upscaling and softness")
        cx, ey = L[[1, 168]].mean(0)[0] / W, (L[[33, 263]].mean(0)[1]) / H
        add("centred", f"x {100 * cx:.0f}%", "PASS" if abs(cx - 0.5) <= 0.08 else "WARN", "face centre near the middle")
        add("eye line", f"y {100 * ey:.0f}%", "PASS" if 0.28 <= ey <= 0.45 else "WARN", "eyes about 30-42% from the top leaves room for chin and shoulders")
        eye_d = np.linalg.norm(L[33] - L[263]); mid = L[[33, 263]].mean(0)
        yaw = (L[1, 0] - mid[0]) / eye_d
        roll = np.degrees(np.arctan2(L[263, 1] - L[33, 1], L[263, 0] - L[33, 0]))
        add("head turn (yaw)", f"{yaw:+.2f}", "PASS" if abs(yaw) <= 0.08 else ("WARN" if abs(yaw) <= 0.16 else "FAIL"), "0 = looking straight at the camera")
        add("head tilt (roll)", f"{roll:+.1f} deg", "PASS" if abs(roll) <= 3 else "WARN", "")
        gap = (L[14, 1] - L[13, 1]) / fh * 100
        add("mouth opening", f"{gap:.1f}% of face height", "PASS" if gap <= 1.5 else ("WARN" if gap <= 3 else "FAIL"), "closed or just touching: the model copies this mouth state")
        Y = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
        LO, OU, IN = poly(img.shape, L, LOWER), poly(img.shape, L, OUTER), poly(img.shape, L, INNER)
        xm = L[[1, 168]].mean(0)[0]
        xs = np.arange(W)[None, :].repeat(H, 0)
        left, right = Y[LO & (xs < xm)].mean(), Y[LO & (xs >= xm)].mean()
        asym = abs(left - right) / max(1.0, (left + right) / 2) * 100
        add("left/right lighting", f"{asym:.0f}% difference", "PASS" if asym <= 15 else ("WARN" if asym <= 30 else "FAIL"), "even light on both sides of the lower face")
        k = max(3, int(fh * 0.03)) | 1
        near = OU | cv2.dilate(OU.astype(np.uint8), np.ones((k * 3, k * 3), np.uint8)).astype(bool)
        cheeks = LO & ~near
        ratio = Y[near].mean() / max(1.0, Y[cheeks].mean())
        add("shadow on mouth", f"mouth area / cheeks = {ratio:.2f}", "PASS" if ratio >= 0.85 else ("WARN" if ratio >= 0.7 else "FAIL"), "a cap-brim or hair shadow falling on the mouth shows up as flicker")
        clip = float((Y[LO] > 245).mean() * 100)
        add("blown highlights", f"{clip:.1f}% of lower face", "PASS" if clip <= 0.5 else ("WARN" if clip <= 2 else "FAIL"), "glare or a shiny forehead/nose breaks easily")
        x0, y0, x1, y1 = [int(v) for v in (L[:, 0].min(), L[:, 1].min(), L[:, 0].max(), L[:, 1].max())]
        crop = cv2.resize(Y[max(0, y0):y1, max(0, x0):x1], (256, 256), interpolation=cv2.INTER_AREA)
        sharp = cv2.Laplacian(crop, cv2.CV_32F).var()
        add("sharpness of face", f"{sharp:.0f}", "INFO", "no pass mark (not calibrated): just compare candidates, higher = crisper skin texture")
    w = max(len(r[0]) for r in rows)
    for n, v, s, note in rows:
        print(f"  {s:<5} {n:<{w}}  {v:<34} {note}")
    bad = sum(r[2] == "FAIL" for r in rows); warn = sum(r[2] == "WARN" for r in rows)
    print(f"  -> {'USABLE' if bad == 0 and warn <= 1 else ('USABLE WITH CARE' if bad == 0 else 'RETAKE')}   ({bad} fail, {warn} warn)")
    return bad * 10 + warn


if __name__ == "__main__":
    scores = {p: check(p) for p in sys.argv[1:]}
    if len(scores) > 1:
        print("\nbest of the candidates (fewest problems):", min(scores, key=scores.get))
