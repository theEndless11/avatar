#!/usr/bin/env python3
"""Is hand motion aligned with speech loudness, beyond chance?

Statistic: the largest absolute Pearson correlation between the loudness envelope and hand speed over lags of +-0.6 s.
Null: the same statistic with the loudness circularly shifted by random offsets of at least 5 s (keeps each signal's own rhythm,
breaks the pairing). Reports z-score and p-value against that null. Real mocap should score clearly above the null; random or
mismatched gestures should not.

  python measure_sync.py loudness.json hand_speed.json     # {hop_seconds, values}  and  {fps, values} (m/s per frame)
  python measure_sync.py --selftest                        # planted-sync and no-sync synthetic checks
"""
import json, sys
import numpy as np

def resample(values, rate, target_rate, n_seconds):
    t_src = np.arange(len(values)) / rate
    t_dst = np.arange(0, n_seconds, 1 / target_rate)
    return np.interp(t_dst, t_src, values)

def smooth(x, rate, seconds=.15):
    k = max(1, int(round(seconds * rate)));  w = np.ones(k) / k
    return np.convolve(x, w, mode='same')

def zscore(x):
    s = x.std();  return (x - x.mean()) / s if s > 1e-12 else x * 0

def lagged_stat(a, b, max_lag):
    best = 0.0
    n = len(a)
    for lag in range(-max_lag, max_lag + 1):
        x, y = (a[lag:], b[:n - lag]) if lag >= 0 else (a[:n + lag], b[-lag:])
        if len(x) < 10: continue
        r = np.corrcoef(x, y)[0, 1]
        if np.isfinite(r): best = max(best, abs(r))
    return best

def sync_score(loud, rate_l, speed, rate_s, rate=20, max_lag_s=.6, shifts=500, min_shift_s=5, seed=1):
    seconds = min(len(loud) / rate_l, len(speed) / rate_s)
    if seconds < 4 * min_shift_s: raise ValueError(f'need at least {4 * min_shift_s:.0f} s of overlap, have {seconds:.1f}')
    a = zscore(smooth(resample(loud, rate_l, rate, seconds), rate));  b = zscore(smooth(resample(speed, rate_s, rate, seconds), rate))
    lag = int(max_lag_s * rate)
    observed = lagged_stat(a, b, lag)
    rng = np.random.default_rng(seed);  n = len(a);  lo = int(min_shift_s * rate)
    null = np.array([lagged_stat(np.roll(a, int(rng.integers(lo, n - lo))), b, lag) for _ in range(shifts)])
    return {'seconds': round(seconds, 1), 'observed': round(float(observed), 3), 'null_mean': round(float(null.mean()), 3),
            'null_p95': round(float(np.quantile(null, .95)), 3), 'z': round(float((observed - null.mean()) / (null.std() + 1e-12)), 2),
            'p': round(float((np.sum(null >= observed) + 1) / (len(null) + 1)), 4)}

def speech_mask(loud, rate, quantile=.9, fraction=.3, min_pause_s=.3):
    # speaking = smoothed loudness above 30% of its 90th percentile; pauses shorter than min_pause_s are bridged
    x = smooth(loud, rate, .1);  thr = fraction * np.quantile(x, quantile);  m = x > thr
    gap = int(min_pause_s * rate);  idx = np.flatnonzero(m)
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= gap: m[a:b] = True
    return m

def onsets(mask, rate, quiet_s=.5):
    q = int(quiet_s * rate)
    return np.array([i for i in range(q, len(mask)) if mask[i] and not mask[i - q:i].any()], int)

def activity_score(loud, rate_l, speed, rate_s, rate=20, shifts=500, min_shift_s=5, seed=1, window_s=1.0):
    """Two sharper tests than lagged correlation, each with a circular-shift null on the speech mask:
    ratio: log(mean hand speed while speaking / while silent);  onset: mean speed in the 1 s after speech onsets minus the 1 s before."""
    seconds = min(len(loud) / rate_l, len(speed) / rate_s)
    if seconds < 4 * min_shift_s: raise ValueError('too short')
    a = resample(loud, rate_l, rate, seconds);  v = zscore(smooth(resample(speed, rate_s, rate, seconds), rate, .1));  mask = speech_mask(a, rate)
    n = len(v);  w = int(window_s * rate)
    def stat_ratio(m):
        if m.mean() < .05 or m.mean() > .95: return np.nan
        return float(np.log((np.exp(v[m]).mean()) / (np.exp(v[~m]).mean())))
    def stat_onset(m):
        o = onsets(m, rate);  o = o[(o >= w) & (o < n - w)]
        return float(np.mean([v[i:i + w].mean() - v[i - w:i].mean() for i in o])) if len(o) >= 3 else np.nan
    rng = np.random.default_rng(seed);  lo = int(min_shift_s * rate);  out = {'seconds': round(seconds, 1), 'speaking_fraction': round(float(mask.mean()), 2), 'onsets': int(len(onsets(mask, rate)))}
    for name, f in (('ratio', stat_ratio), ('onset', stat_onset)):
        obs = f(mask)
        if not np.isfinite(obs): out[name] = None;  continue
        null = np.array([f(np.roll(mask, int(rng.integers(lo, n - lo)))) for _ in range(shifts)]);  null = null[np.isfinite(null)]
        out[name] = {'observed': round(obs, 3), 'z': round(float((obs - null.mean()) / (null.std() + 1e-12)), 2), 'p': round(float((np.sum(null >= obs) + 1) / (len(null) + 1)), 4)}
    return out

def read_words(path):
    # GENEA tsv: start_seconds <tab> end_seconds <tab> word, no header
    words = []
    with open(path, encoding='utf-8', errors='replace') as f:
        for line in f:
            t = line.rstrip('\n').split('\t')
            if len(t) >= 3:
                try: words.append((float(t[0]), float(t[1]), t[2]))
                except ValueError: pass
    return words

def word_scores(words, speed, rate_s, loud=None, rate_l=None, rate=20, shifts=300, min_shift_s=5, seed=1, window_s=.4):
    """Word-timing tests with a circular-shift null on the hand-speed series (shifting hands against the words).
    speaking_vs_silent: log ratio of mean speed inside word spans (gaps under 0.3 s bridged) vs outside.
    word_onset: mean speed in the 0.4 s after each word onset minus the 0.4 s before, averaged over words.
    word_loudness: rank correlation between a word's loudness and hand speed around it (needs loud)."""
    seconds = len(speed) / rate_s
    if seconds < 4 * min_shift_s: raise ValueError('too short')
    words = [w for w in words if w[1] <= seconds and w[1] > w[0]]
    if len(words) < 20: raise ValueError('too few words')
    v = zscore(smooth(resample(speed, rate_s, rate, seconds), rate, .1));  n = len(v);  w = int(window_s * rate)
    mask = np.zeros(n, bool)
    for a, b, _ in words: mask[int(a * rate):max(int(b * rate), int(a * rate) + 1)] = True
    idx = np.flatnonzero(mask);  gap = int(.3 * rate)
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= gap: mask[a:b] = True
    onset = np.array([int(a * rate) for a, _, _ in words]);  onset = onset[(onset >= w) & (onset < n - w)]
    spans = [(int(a * rate), max(int(b * rate), int(a * rate) + 1)) for a, b, _ in words]
    lw = None
    if loud is not None:
        l = resample(loud, rate_l, rate, seconds);  lw = np.array([l[a:b].mean() for a, b in spans])
    def rank(x): return np.argsort(np.argsort(x)).astype(float)
    def stat(vv):
        out = {}
        if .1 < mask.mean() < .9: out['speaking_vs_silent'] = float(np.log(np.exp(vv[mask]).mean() / np.exp(vv[~mask]).mean()))
        c = np.concatenate([[0], np.cumsum(vv)])
        before = (c[onset] - c[onset - w]) / w;  after = (c[onset + w] - c[onset]) / w
        out['word_onset'] = float((after - before).mean())
        if lw is not None and lw.std() > 0:
            hs = np.array([vv[max(0, a - 2):min(n, b + 4)].mean() for a, b in spans]);  r = np.corrcoef(rank(lw), rank(hs))[0, 1]
            if np.isfinite(r): out['word_loudness'] = float(r)
        return out
    obs = stat(v);  rng = np.random.default_rng(seed);  lo = int(min_shift_s * rate)
    nulls = [stat(np.roll(v, int(rng.integers(lo, n - lo)))) for _ in range(shifts)]
    res = {'seconds': round(seconds, 1), 'words': len(words), 'speaking_fraction': round(float(mask.mean()), 2)}
    for k, o in obs.items():
        nl = np.array([d[k] for d in nulls if k in d])
        res[k] = {'observed': round(o, 3), 'z': round(float((o - nl.mean()) / (nl.std() + 1e-12)), 2), 'p': round(float((np.sum(nl >= o) + 1) / (len(nl) + 1)), 4)}
    return res

def selftest():
    rng = np.random.default_rng(7);  rate = 20;  n = 20 * 120  # 2 minutes
    def envelope():  # own random slow rhythm per signal, so independent signals share nothing
        f, ph = rng.uniform(.3, 1.2), rng.uniform(0, 6.28)
        return smooth(np.abs(rng.normal(size=n)) * (1.2 + np.sin(np.arange(n) / rate * f + ph)), rate, .4)
    loud = envelope()
    synced = np.roll(loud, int(.25 * rate)) * .8 + smooth(rng.normal(size=n), rate) * .5          # hands follow speech 0.25 s later, plus noise
    assert sync_score(loud, rate, synced, rate)['p'] < .01, 'planted sync must be detected'
    false_alarms = 0
    for _ in range(20):                                                                           # independent signals with the same kind of rhythm
        other = envelope()
        false_alarms += sync_score(loud, rate, other, rate, shifts=200)['p'] < .05
    assert false_alarms <= 4, f'too many false alarms: {false_alarms}/20 at p<.05 (expected about 1)'
    try: sync_score(loud[:100], rate, synced[:100], rate); raise SystemExit('short input must be rejected')
    except ValueError: pass
    # activity tests: hands more active while speaking and at speech onsets
    burst = (np.convolve(rng.normal(size=n), np.ones(10) / 10, 'same'))
    on = np.zeros(n);  k = 0
    while k < n:  # alternate speech and pauses of random length
        L = int(rng.uniform(2, 6) * rate);  on[k:k + L] = 1 if (k // 1) >= 0 and rng.random() < .5 else 0;  k += L + int(rng.uniform(1, 3) * rate)
    loud2 = smooth(on * (1 + .3 * np.abs(rng.normal(size=n))), rate, .1)
    hands_sync = np.abs(burst) * (.2 + 1.5 * smooth(on, rate, .3));  hands_flat = np.abs(burst)
    r1 = activity_score(loud2, rate, hands_sync, rate, shifts=200);  r2 = activity_score(loud2, rate, hands_flat, rate, shifts=200)
    assert r1['ratio'] and r1['ratio']['p'] < .01, r1
    assert r2['ratio'] is None or r2['ratio']['p'] > .01, r2
    # word tests: planted = hands bump after each word onset and more so on loud words; control = same words, independent hands
    rate2 = 20;  m = rate2 * 150;  t = 0.0;  words = [];  loud3 = np.zeros(m);  bumps = np.zeros(m)
    while t < 145:
        d = rng.uniform(.15, .5);  a = int(t * rate2);  b = max(a + 1, int((t + d) * rate2));  amp = rng.uniform(.3, 1.5)
        loud3[a:b] = amp;  bumps[a:min(m, a + 8)] += amp * rng.uniform(.5, 1.5);  words.append((t, t + d, 'w'));  t += d + rng.uniform(.02, .5)
    hands_w = np.abs(np.convolve(rng.normal(size=m), np.ones(6) / 6, 'same')) * .3 + smooth(bumps, rate2, .1);  hands_i = np.abs(np.convolve(rng.normal(size=m), np.ones(6) / 6, 'same')) * .3
    w1 = word_scores(words, hands_w, rate2, loud3, rate2, shifts=200);  w0 = word_scores(words, hands_i, rate2, loud3, rate2, shifts=200)
    assert w1['word_onset']['p'] < .02 and w1['word_loudness']['p'] < .05, w1
    assert w0['word_onset']['p'] > .02, w0
    print(f'word selftest ok: planted onset z {w1["word_onset"]["z"]}, loudness-rank z {w1["word_loudness"]["z"]}; control onset p {w0["word_onset"]["p"]}')
    print(f'activity selftest ok: planted speaking/silent ratio z {r1["ratio"]["z"]} (p {r1["ratio"]["p"]}); no-effect control p {r2["ratio"]["p"] if r2["ratio"] else None}')
    print(f'selftest ok: planted sync detected (p<.01); independent signals flagged {false_alarms}/20 at p<.05; short input rejected')

if __name__ == '__main__':
    if sys.argv[1:] == ['--selftest']: selftest()
    elif len(sys.argv) == 3:
        L = json.load(open(sys.argv[1]));  S = json.load(open(sys.argv[2]))
        print(json.dumps(sync_score(np.array(L['values'], float), 1 / L['hop_seconds'], np.array(S['values'], float), S['fps']), indent=1))
    else: print(__doc__)