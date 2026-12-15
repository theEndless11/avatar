#!/usr/bin/env python3
"""Speech-gesture sync on GENEA-style folders (main-agent/{bvh,wav}/*.bvh|*.wav, matching file stems).

For each recording: hand speed from the wrist joints (forward kinematics of the BVH) against the loudness envelope of its own
speech, using measure_sync.sync_score. Control: the SAME hands against the loudness of a DIFFERENT recording (mismatched pair).
Real, matched mocap should be significant far more often than the mismatched control (which should sit near the 5% false-alarm rate).

  python3 -I genea_sync.py <extracted_folder> [--limit N] [--out results.json]
  python3 -I genea_sync.py --selftest
Data: GENEA Challenge 2023, https://zenodo.org/records/8199133 (genea2023_val.zip is 331 MB; CC BY-NC 4.0, non-commercial).
"""
import json, os, re, sys, wave, glob
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_sync import sync_score, activity_score, word_scores, read_words

def parse_bvh(path):
    joints, stack, channels, frames, ftime, i = [], [], [], 0, 1 / 30, 0
    with open(path) as f: lines = f.read().split('\n')
    while i < len(lines):
        t = lines[i].split();  i += 1
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'): joints.append({'name': t[1], 'parent': stack[-1] if stack else -1, 'offset': None, 'channels': []}); stack.append(len(joints) - 1)
        elif t[0] == 'End': stack.append(None)
        elif t[0] == 'OFFSET' and stack[-1] is not None: joints[stack[-1]]['offset'] = np.array(t[1:4], float)
        elif t[0] == 'CHANNELS': joints[stack[-1]]['channels'] = t[2:2 + int(t[1])]
        elif t[0] == '}': stack.pop()
        elif t[0] == 'MOTION': break
    for k in range(i, len(lines)):
        t = lines[k].split()
        if t[:1] == ['Frames:']: frames = int(t[1])
        elif t[:2] == ['Frame', 'Time:']: ftime = float(t[2]); i = k + 1; break
    data = np.array([[float(x) for x in l.split()] for l in lines[i:i + frames] if l.strip()])
    if len(data) != frames: raise ValueError(f'{path}: expected {frames} frames, found {len(data)}')
    return joints, data, 1 / ftime

def rot(axis, deg):
    a = np.radians(deg);  c, s = np.cos(a), np.sin(a);  n = len(a)
    R = np.zeros((n, 3, 3));  R[:, 0, 0] = R[:, 1, 1] = R[:, 2, 2] = 1
    i, j = {'X': (1, 2), 'Y': (2, 0), 'Z': (0, 1)}[axis]
    R[:, i, i] = c;  R[:, i, j] = -s;  R[:, j, i] = s;  R[:, j, j] = c
    return R

def world_positions(joints, data):
    """(frames, joints, 3) world positions by forward kinematics, channel order as written in the file."""
    n = len(data);  col = 0;  W = [None] * len(joints);  P = np.zeros((n, len(joints), 3))
    for k, j in enumerate(joints):
        pos = np.tile(j['offset'], (n, 1));  R = np.tile(np.eye(3), (n, 1, 1))
        for ch in j['channels']:
            v = data[:, col];  col += 1
            if ch.endswith('position'): pos[:, 'XYZ'.index(ch[0])] += v
            else: R = R @ rot(ch[0], v)
        if j['parent'] < 0: W[k] = (pos, R)
        else:
            pp, pR = W[j['parent']];  W[k] = (pp + np.einsum('nij,nj->ni', pR, pos), pR @ R)
        P[:, k] = W[k][0]
    return P

def hand_speed(path):
    joints, data, fps = parse_bvh(path)
    names = [j['name'].lower() for j in joints]
    wrists = [k for k, nm in enumerate(names) if 'wrist' in nm or nm in ('lefthand', 'righthand')]
    if not wrists: raise ValueError(f'{path}: no wrist joints in {names[:10]}...')
    P = world_positions(joints, data)[:, wrists]
    speed = np.linalg.norm(np.diff(P, axis=0), axis=2).max(axis=1) * fps  # fastest wrist per frame (units/s; scale is irrelevant here)
    return np.concatenate([[speed[0]], speed]), fps

def loudness(path, hop=.02):
    with wave.open(path) as w:
        rate, ch, width, n = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()
        raw = w.readframes(n)
    x = np.frombuffer(raw, {1: np.uint8, 2: np.int16, 4: np.int32}[width]).astype(float)
    if width == 1: x -= 128
    x = x.reshape(-1, ch).mean(axis=1) / float(2 ** (8 * width - 1))
    step = int(rate * hop);  m = len(x) // step
    rms = np.sqrt((x[:m * step].reshape(m, step) ** 2).mean(axis=1))
    return rms, 1 / hop

def run(folder, limit=None, shifts=300):
    bvh = sorted(glob.glob(os.path.join(folder, '**', 'bvh', '*.bvh'), recursive=True))
    items = []
    for b in bvh:
        w = os.path.join(os.path.dirname(os.path.dirname(b)), 'wav', os.path.splitext(os.path.basename(b))[0] + '.wav')
        if os.path.exists(w): items.append((b, w))
    if limit: items = items[:limit]
    if len(items) < 3: raise SystemExit(f'found {len(items)} matching bvh/wav pairs under {folder}; need at least 3')
    cache = [(hand_speed(b), loudness(w)) for b, w in items]
    words = []
    for b, _ in items:
        tsv = os.path.join(os.path.dirname(os.path.dirname(b)), 'tsv', os.path.splitext(os.path.basename(b))[0] + '.tsv')
        words.append(read_words(tsv) if os.path.exists(tsv) else [])
    tests = {'correlation': lambda l, fl, s, fs: sync_score(l, fl, s, fs, shifts=shifts),
             'speaking_vs_silent': lambda l, fl, s, fs: (activity_score(l, fl, s, fs, shifts=shifts) or {}).get('ratio'),
             'speech_onset': lambda l, fl, s, fs: (activity_score(l, fl, s, fs, shifts=shifts) or {}).get('onset')}
    have_words = sum(1 for w in words if len(w) >= 20)
    out = {'files': len(items), 'files_with_word_timing': have_words, 'per_file': [], 'summary': {}}
    rows = {name: {'matched': [], 'mismatched': []} for name in tests}
    for k, ((speed, fs), (loud, fl)) in enumerate(cache):
        (_, _), (other, fo) = cache[(k + 1) % len(cache)]
        entry = {'file': os.path.basename(items[k][0]), 'seconds': round(len(speed) / fs, 1)}
        for name, f in tests.items():
            try: m = f(loud, fl, speed, fs);  x = f(other, fo, speed, fs)
            except ValueError: m = x = None
            entry[name] = {'matched': m, 'mismatched': x}
            if m and x: rows[name]['matched'].append(m);  rows[name]['mismatched'].append(x)
        # word-timing tests (own transcript vs another file's transcript on the same hands)
        if len(words[k]) >= 20 and len(words[(k + 1) % len(cache)]) >= 20:
            try:
                wm = word_scores(words[k], speed, fs, loud, fl, shifts=shifts);  wx = word_scores(words[(k + 1) % len(cache)], speed, fs, other, fo, shifts=shifts)
                for key in ('speaking_vs_silent', 'word_onset', 'word_loudness'):
                    name = 'words_' + key;  rows.setdefault(name, {'matched': [], 'mismatched': []});  entry[name] = {'matched': wm.get(key), 'mismatched': wx.get(key)}
                    if wm.get(key) and wx.get(key): rows[name]['matched'].append(wm[key]);  rows[name]['mismatched'].append(wx[key])
                entry['speaking_fraction'] = wm['speaking_fraction']
            except ValueError: pass
        out['per_file'].append(entry)
    rng = np.random.default_rng(0)
    for name in list(rows):
        m, x = rows[name]['matched'], rows[name]['mismatched'];  n = len(m)
        if n < 3: out['summary'][name] = {'n': n};  continue
        zm, zx = np.array([r['z'] for r in m]), np.array([r['z'] for r in x]);  pm, px = np.array([r['p'] for r in m]), np.array([r['p'] for r in x])
        diffs = [(zm[ix] - zx[ix]).mean() for ix in (rng.integers(0, n, n) for _ in range(2000))]
        out['summary'][name] = {'n': n, 'matched': {'fraction_p_below_.05': round(float((pm < .05).mean()), 3), 'mean_z': round(float(zm.mean()), 2)},
            'mismatched': {'fraction_p_below_.05': round(float((px < .05).mean()), 3), 'mean_z': round(float(zx.mean()), 2)},
            'mean_z_gain_matched_minus_mismatched': {'value': round(float((zm - zx).mean()), 2), 'ci95': [round(float(np.quantile(diffs, .025)), 2), round(float(np.quantile(diffs, .975)), 2)]}}
    return out

def selftest():
    import tempfile
    rng = np.random.default_rng(3);  fps = 30;  n = fps * 120
    with tempfile.TemporaryDirectory() as d:
        os.makedirs(f'{d}/main-agent/bvh');  os.makedirs(f'{d}/main-agent/wav');  os.makedirs(f'{d}/main-agent/tsv')
        # FK check: a 2-joint arm, wrist 10 units along x from an elbow rotated 90 deg about Z -> wrist at (0, 10) from the elbow.
        open(f'{d}/fk.bvh', 'w').write("HIERARCHY\nROOT Hips\n{\nOFFSET 0 0 0\nCHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\nJOINT RightWrist\n{\nOFFSET 10 0 0\nCHANNELS 3 Zrotation Xrotation Yrotation\nEnd Site\n{\nOFFSET 0 0 0\n}\n}\n}\nMOTION\nFrames: 1\nFrame Time: 0.033333\n0 0 0 90 0 0 0 0 0\n")
        J, D, _ = parse_bvh(f'{d}/fk.bvh');  Pw = world_positions(J, D)[0]
        assert np.allclose(Pw[1], [0, 10, 0], atol=1e-9), Pw
        for idx in range(6):
            env = np.abs(rng.normal(size=n // 1)); env = np.convolve(env, np.ones(20) / 20, 'same') * (1.3 + np.sin(np.arange(n) / fps * rng.uniform(.3, 1.2) + rng.uniform(0, 6)))
            audio = (rng.normal(size=int(16000 * n / fps)) * np.interp(np.arange(int(16000 * n / fps)) / 16000, np.arange(n) / fps, env) * 4000).astype(np.int16)
            with wave.open(f'{d}/main-agent/wav/f{idx}.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(audio.tobytes())
            t0 = 0.0;  tsv = [];  wr = np.random.default_rng(100 + idx)  # own generator so the planted signals above stay unchanged
            while t0 < 110:
                dur = wr.uniform(.15, .5);  tsv.append(f'{t0:.3f}\t{t0 + dur:.3f}\tw');  t0 += dur + wr.uniform(.02, .6)
            open(f'{d}/main-agent/tsv/f{idx}.tsv', 'w').write('\n'.join(tsv) + '\n')
            amp = np.interp(np.arange(n), np.arange(n), env) if idx < 3 else np.convolve(np.abs(rng.normal(size=n)), np.ones(20) / 20, 'same')  # files 0-2 hands follow speech; 3-5 do not
            wrist_x = np.cumsum(amp - amp.mean()) / fps * 5
            rows = [f'0 0 0 {np.degrees(np.arctan2(wrist_x[t] * .05, 1)):.4f} 0 0 0 0 0' for t in range(n)]  # root swings, carrying the wrist 10 units away
            open(f'{d}/main-agent/bvh/f{idx}.bvh', 'w').write(open(f'{d}/fk.bvh').read().split('MOTION')[0] + f'MOTION\nFrames: {n}\nFrame Time: {1 / fps:.6f}\n' + '\n'.join(rows) + '\n')
        r = run(d, shifts=200)
    m, x = r['summary']['correlation']['matched'], r['summary']['correlation']['mismatched']
    assert r['summary']['speaking_vs_silent']['n'] >= 3 and r['summary']['words_word_onset']['n'] >= 3 and r['files_with_word_timing'] == 6, r['summary'].keys()
    assert m['fraction_p_below_.05'] >= .5 and m['mean_z'] > x['mean_z'] + 1.5 and x['fraction_p_below_.05'] <= .5, ('planted sync not separated from the mismatched control', m, x)
    print(f"selftest ok: FK correct; planted: matched p<.05 in {m['fraction_p_below_.05']:.2f} of files (mean z {m['mean_z']}), mismatched control {x['fraction_p_below_.05']:.2f} (mean z {x['mean_z']})")

if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['--selftest']: selftest()
    elif a:
        limit = int(a[a.index('--limit') + 1]) if '--limit' in a else None
        res = run(a[0], limit);  dest = a[a.index('--out') + 1] if '--out' in a else 'genea_sync_results.json'
        json.dump(res, open(dest, 'w'), indent=1);  print(json.dumps({k: res[k] for k in ('files', 'summary')}, indent=1));  print('wrote', dest)
    else: print(__doc__)