#!/usr/bin/env python3
"""
Fill the micro-silences INSIDE speech so the lip-sync model does not close the lips on them.

    python audio_gapfill.py IN.wav OUT.wav [floor_pct=35] [max_gap_frames=3] [only="3.0-3.6"]   (only: touch just this time window, seconds)

Per 40 ms (one 25 fps video frame) the loudness is measured; "speech level" = the 90th percentile.
A run of at most `max_gap_frames` frames that is below 30% of the speech level, with louder speech right before AND right after it, is a
micro-silence inside a word (a stop-consonant closure), not a pause. It is filled with a sustained copy of the 30 ms just before it
(granular hold, 10 ms crossfades), scaled to `floor_pct` % of the speech level. Longer gaps (real pauses) are left alone.
Use OUT.wav ONLY as the model's conditioning audio and put the ORIGINAL audio back on the finished video.
"""
import sys, wave, numpy as np

FR = 640                                            # samples per video frame at 16 kHz / 25 fps


def read(p):
    w = wave.open(p)
    assert w.getframerate() == 16000 and w.getnchannels() == 1, "need 16 kHz mono wav"
    return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768.0


def write(p, x):
    w = wave.open(p, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()


def energies(x):
    n = len(x) // FR
    return np.array([np.sqrt((x[i * FR:(i + 1) * FR] ** 2).mean()) for i in range(n)])


def fill(x, floor_pct=35.0, max_gap=3, quiet_pct=30.0, flank_pct=25.0, only=None):
    e = energies(x); ref = float(np.percentile(e, 90)); n = len(e)
    low = e < quiet_pct / 100 * ref
    runs, s = [], None
    for i in range(n + 1):
        if i < n and low[i] and s is None:
            s = i
        if (i == n or not low[i]) and s is not None:
            runs.append((s, i - 1)); s = None
    y = x.copy(); done = []
    grain_len, xf = 480, 160
    for a, b in runs:
        if b - a + 1 > max_gap or a < 2 or b >= n - 1:
            continue
        if only and not (only[0] <= a / 25.0 and (b + 1) / 25.0 <= only[1]):
            continue
        if e[a - 1] < flank_pct / 100 * ref or e[b + 1] < flank_pct / 100 * ref:
            continue                                  # next to silence: a real pause, leave it
        s0, s1 = a * FR, (b + 1) * FR
        grain = x[s0 - grain_len:s0].copy()
        if np.sqrt((grain ** 2).mean()) < 1e-4:
            continue
        L = s1 - s0
        fillr = np.zeros(L + xf, np.float32); pos = 0; win = np.hanning(2 * xf)[:xf]
        while pos < L:
            g = grain.copy(); g[:xf] *= win; g[-xf:] *= win[::-1]
            seg = g[:len(fillr) - pos]; fillr[pos:pos + len(seg)] += seg
            pos += grain_len - xf
        fillr = fillr[:L]
        cur = np.sqrt((fillr ** 2).mean()) + 1e-9
        fillr *= (floor_pct / 100 * ref) / cur
        ramp = np.ones(L, np.float32); r = min(80, L // 4)
        ramp[:r] = np.linspace(0, 1, r); ramp[-r:] = np.linspace(1, 0, r)
        y[s0:s1] += fillr * ramp
        done.append((a, b))
    return y, done, e, ref


if __name__ == "__main__":
    src, dst = sys.argv[1], sys.argv[2]
    floor = float(sys.argv[3]) if len(sys.argv) > 3 else 35.0
    mg = int(sys.argv[4]) if len(sys.argv) > 4 else 3
    only = tuple(float(v) for v in sys.argv[5].split("-")) if len(sys.argv) > 5 else None
    x = read(src); y, done, e, ref = fill(x, floor, mg, only=only)
    e2 = energies(y)
    print(f"speech level {ref:.3f};  micro-silences filled: {len(done)}")
    for a, b in done:
        print(f"   frames {a}-{b}  ({a / 25:.2f}-{(b + 1) / 25:.2f} s):  energy {[int(100 * v / ref) for v in e[a:b + 1]]}% -> {[int(100 * v / ref) for v in e2[a:b + 1]]}%")
    print(f"peak after fill {np.abs(y).max():.2f}")
    write(dst, y)
