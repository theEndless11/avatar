#!/usr/bin/env python3
"""How does real hand motion relate to word timing? Averages over all recordings, with bootstrap CIs across files.

Outputs (JSON): the word-onset-locked hand-speed curve (z units, lags -1.0..+1.5 s, separately for utterance starts = words after
>=0.5 s of silence, and for words inside an utterance), the speaking/silent hand-speed ratio, and the word-loudness rank correlation.
These are the numbers a speech-driven gesture layer should be built from.

  py genea_profile.py <genea folder> --out genea_profile.json        |      py genea_profile.py --selftest
"""
import glob, json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from genea_sync import hand_speed, loudness
from measure_sync import read_words, resample, smooth, zscore

RATE = 20
LAGS = np.arange(-1.0, 1.51, .1)

def onset_curves(words, speed, rate_s):
    """Mean z-scored hand speed at each lag after word onsets: {'utterance_start': curve|None, 'within_utterance': curve|None}, plus counts."""
    seconds = len(speed) / rate_s
    v = zscore(smooth(resample(speed, rate_s, RATE, seconds), RATE, .1));  n = len(v)
    words = sorted(w for w in words if w[1] <= seconds and w[1] > w[0])
    starts, within, prev_end = [], [], -9.0
    for a, b, _ in words:
        (starts if a - prev_end >= .5 else within).append(a);  prev_end = max(prev_end, b)
    out = {}
    for name, times in (('utterance_start', starts), ('within_utterance', within)):
        rows = []
        for t in times:
            idx = np.round((t + LAGS) * RATE).astype(int)
            if idx.min() >= 0 and idx.max() < n: rows.append(v[idx])
        out[name] = np.mean(rows, axis=0) if len(rows) >= 5 else None;  out[name + '_count'] = len(rows)
    return out

def speaking_ratio(words, speed, rate_s):
    seconds = len(speed) / rate_s;  s = resample(speed, rate_s, RATE, seconds);  n = len(s)
    mask = np.zeros(n, bool)
    for a, b, _ in words:
        if b <= seconds: mask[int(a * RATE):max(int(b * RATE), int(a * RATE) + 1)] = True
    idx = np.flatnonzero(mask)
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= int(.3 * RATE): mask[a:b] = True
    if not (.1 < mask.mean() < .9): return None
    return float(np.log(s[mask].mean() / s[~mask].mean()))

def word_loudness_rho(words, speed, rate_s, loud, rate_l):
    seconds = len(speed) / rate_s;  v = zscore(smooth(resample(speed, rate_s, RATE, seconds), RATE, .1));  l = resample(loud, rate_l, RATE, seconds);  n = len(v)
    spans = [(int(a * RATE), max(int(b * RATE), int(a * RATE) + 1)) for a, b, _ in words if b <= seconds]
    if len(spans) < 20: return None
    lw = np.array([l[a:b].mean() for a, b in spans]);  hs = np.array([v[max(0, a - 2):min(n, b + 4)].mean() for a, b in spans])
    rank = lambda x: np.argsort(np.argsort(x)).astype(float)
    r = np.corrcoef(rank(lw), rank(hs))[0, 1]
    return float(r) if np.isfinite(r) else None

def boot_ci(rows, rng, reps=2000):
    rows = np.array(rows);  n = len(rows)
    means = np.array([rows[rng.integers(0, n, n)].mean(axis=0) for _ in range(reps)])
    return rows.mean(axis=0), np.quantile(means, .025, axis=0), np.quantile(means, .975, axis=0)

def run(folder):
    items = []
    for b in sorted(glob.glob(os.path.join(folder, '**', 'bvh', '*.bvh'), recursive=True)):
        stem = os.path.splitext(os.path.basename(b))[0];  base = os.path.dirname(os.path.dirname(b))
        w, t = os.path.join(base, 'wav', stem + '.wav'), os.path.join(base, 'tsv', stem + '.tsv')
        if os.path.exists(w) and os.path.exists(t): items.append((b, w, t))
    if len(items) < 5: raise SystemExit(f'found {len(items)} complete bvh/wav/tsv triples; need at least 5')
    curves = {'utterance_start': [], 'within_utterance': []};  ratios, rhos = [], []
    for b, w, t in items:
        speed, fs = hand_speed(b);  words = read_words(t)
        if len(words) < 20: continue
        c = onset_curves(words, speed, fs)
        for k in curves:
            if c[k] is not None: curves[k].append(c[k])
        r = speaking_ratio(words, speed, fs);  ratios += [r] if r is not None else []
        loud, fl = loudness(w);  rho = word_loudness_rho(words, speed, fs, loud, fl);  rhos += [rho] if rho is not None else []
    rng = np.random.default_rng(0);  out = {'files': len(items), 'lags_seconds': [round(float(x), 2) for x in LAGS]}
    for k, rows in curves.items():
        if len(rows) >= 5:
            m, lo, hi = boot_ci(rows, rng);  out[k] = {'files': len(rows), 'mean_z': [round(float(x), 3) for x in m], 'ci95_low': [round(float(x), 3) for x in lo], 'ci95_high': [round(float(x), 3) for x in hi]}
    for name, vals in (('speaking_vs_silent_log_ratio', ratios), ('word_loudness_rank_corr', rhos)):
        if len(vals) >= 5:
            m, lo, hi = boot_ci(np.array(vals)[:, None], rng);  out[name] = {'files': len(vals), 'mean': round(float(m[0]), 3), 'ci95': [round(float(lo[0]), 3), round(float(hi[0]), 3)], 'median': round(float(np.median(vals)), 3)}
    return out

def selftest():
    rng = np.random.default_rng(5);  fs = 20;  m = fs * 300;  t = 0.0;  words = [];  bumps = np.zeros(m)
    while t < 295:
        d = rng.uniform(.15, .5);  words.append((t, t + d, 'w'));  bumps[int((t + .2) * fs):int((t + .5) * fs)] += 1.0;  t += d + (rng.uniform(.6, 1.5) if rng.random() < .15 else rng.uniform(.02, .3))
    hands = np.abs(np.convolve(rng.normal(size=m), np.ones(6) / 6, 'same')) * .3 + smooth(bumps, fs, .1)
    c = onset_curves(words, hands, fs);  within = c['within_utterance'];  lag = {round(float(x), 1): i for i, x in enumerate(LAGS)}
    assert c['utterance_start'] is not None and within is not None
    assert within[lag[.3]] > within[lag[-.5]] + .3, 'planted rise 0.2-0.5 s after onset must show in the curve'
    assert abs(within[lag[-1.0]]) < .6, 'baseline before onsets stays near zero'
    r = speaking_ratio(words, hands, fs);  assert r is None or np.isfinite(r)
    print(f'selftest ok: planted bump shows as z {within[lag[.3]]:.2f} at +0.3 s vs {within[lag[-.5]]:.2f} at -0.5 s; {c["utterance_start_count"]} utterance starts, {c["within_utterance_count"]} within-utterance words')

if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['--selftest']: selftest()
    elif a:
        res = run(a[0]);  dest = a[a.index('--out') + 1] if '--out' in a else 'genea_profile.json'
        json.dump(res, open(dest, 'w'), indent=1);  print(json.dumps({k: v for k, v in res.items() if k.endswith('ratio') or k.endswith('corr') or k == 'files'}, indent=1));  print('wrote', dest)
    else: print(__doc__)