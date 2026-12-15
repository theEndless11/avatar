#!/usr/bin/env python3
"""Does the speech-activity envelope (preview/speech-activity.js) predict real hand speed? Same recurrence, evaluated on GENEA recordings.

For each recording: envelope from its words (speaking flags with gaps under 0.3 s bridged, first-order smoothing tau) vs z-scored hand speed at 20 Hz,
Pearson r, with the usual controls: (a) the SAME envelope built from another recording's words, (b) circular-shift null on the hand speed for significance.
Several tau values are shown so the choice (0.35 s) can be judged; with tau=0 the envelope is just the raw speaking flag.

  py genea_envelope.py <genea folder> --out genea_envelope.json        |      py genea_envelope.py --selftest
"""
import glob, json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from genea_sync import hand_speed
from measure_sync import read_words, resample, smooth, zscore

RATE = 20;  TAUS = (0.0, .2, .35, .7, 1.4)

def speaking_flags(words, n, rate=RATE, bridge=.3):
    m = np.zeros(n, bool)
    for a, b, _ in words: m[int(a * rate):max(int(b * rate), int(a * rate) + 1)] = True
    idx = np.flatnonzero(m)
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= int(bridge * rate): m[a:b] = True
    return m

def envelope(flags, tau, dt=1 / RATE):
    if tau == 0: return flags.astype(float)
    k = 1 - math.exp(-dt / tau);  e = 0.0;  out = np.zeros(len(flags))
    for i, f in enumerate(flags): e += ((1.0 if f else 0.0) - e) * k;  out[i] = e
    return out

def pearson(a, b):
    if a.std() < 1e-12 or b.std() < 1e-12: return float('nan')
    return float(np.corrcoef(a, b)[0, 1])

def score(words, v, tau, shifts=200, seed=1):
    n = len(v);  e = envelope(speaking_flags([w for w in words if w[1] <= n / RATE], n), tau);  r = pearson(e, v)
    if not np.isfinite(r): return None
    rng = np.random.default_rng(seed);  lo = 5 * RATE
    null = np.array([pearson(e, np.roll(v, int(rng.integers(lo, n - lo)))) for _ in range(shifts)]);  null = null[np.isfinite(null)]
    return {'r': r, 'z': float((r - null.mean()) / (null.std() + 1e-12)), 'p': float((np.sum(null >= r) + 1) / (len(null) + 1))}

def run(folder, shifts=200):
    items = []
    for b in sorted(glob.glob(os.path.join(folder, '**', 'bvh', '*.bvh'), recursive=True)):
        t = os.path.join(os.path.dirname(os.path.dirname(b)), 'tsv', os.path.splitext(os.path.basename(b))[0] + '.tsv')
        if os.path.exists(t): items.append((b, read_words(t)))
    items = [(b, w) for b, w in items if len(w) >= 20]
    if len(items) < 5: raise SystemExit(f'need at least 5 recordings with word timing, found {len(items)}')
    rows = {tau: {'matched': [], 'mismatched': []} for tau in TAUS}
    for k, (b, words) in enumerate(items):
        speed, fs = hand_speed(b);  seconds = len(speed) / fs
        if seconds < 20: continue
        v = zscore(smooth(resample(speed, fs, RATE, seconds), RATE, .1));  other = items[(k + 1) % len(items)][1]
        for tau in TAUS:
            m, x = score(words, v, tau, shifts), score(other, v, tau, shifts)
            if m and x: rows[tau]['matched'].append(m);  rows[tau]['mismatched'].append(x)
    rng = np.random.default_rng(0);  out = {'files': len(items), 'by_tau_seconds': {}}
    for tau, d in rows.items():
        n = len(d['matched'])
        if n < 5: continue
        rm, rx = np.array([r['r'] for r in d['matched']]), np.array([r['r'] for r in d['mismatched']]);  diff = rm - rx
        boot = [diff[rng.integers(0, n, n)].mean() for _ in range(2000)]
        out['by_tau_seconds'][str(tau)] = {'n': n, 'mean_r_matched': round(float(rm.mean()), 3), 'mean_r_mismatched': round(float(rx.mean()), 3),
            'mean_r_gain': round(float(diff.mean()), 3), 'ci95': [round(float(np.quantile(boot, .025)), 3), round(float(np.quantile(boot, .975)), 3)],
            'matched_fraction_p_below_.05': round(float(np.mean([r['p'] < .05 for r in d['matched']])), 3), 'mismatched_fraction_p_below_.05': round(float(np.mean([r['p'] < .05 for r in d['mismatched']])), 3)}
    return out

def selftest():
    rng = np.random.default_rng(2);  n = RATE * 120;  t = 0.0;  words = []
    while t < 115:
        d = rng.uniform(.15, .5);  words.append((t, t + d, 'w'));  t += d + (rng.uniform(.8, 2.5) if rng.random() < .12 else rng.uniform(.02, .25))
    flags = speaking_flags(words, n);  env = envelope(flags, .35)
    assert abs(env[0]) < .5 and env.max() <= 1 and env.min() >= 0
    # first-order step response: after tau seconds of constant speaking from rest, e = 1 - exp(-1)
    e = envelope(np.ones(RATE * 2, bool), .35);  assert abs(e[int(.35 * RATE) - 1] - (1 - math.exp(-1 + 1 / (.35 * RATE) * 0))) < .03, e[int(.35 * RATE) - 1]
    planted = zscore(smooth(env * 1.0 + .8 * rng.normal(size=n), RATE, .1));  s1 = score(words, planted, .35, 150);  s0 = score(words, zscore(rng.normal(size=n)), .35, 150)
    assert s1['p'] < .02 and s0['p'] > .02, (s1, s0)
    print(f'selftest ok: planted r {s1["r"]:.2f} (p {s1["p"]:.3f}), independent hands p {s0["p"]:.2f}')

if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['--selftest']: selftest()
    elif a:
        res = run(a[0]);  dest = a[a.index('--out') + 1] if '--out' in a else 'genea_envelope.json'
        json.dump(res, open(dest, 'w'), indent=1);  print(json.dumps(res, indent=1));  print('wrote', dest)
    else: print(__doc__)