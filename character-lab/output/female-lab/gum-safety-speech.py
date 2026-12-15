from pathlib import Path
import sys

folder = Path(__file__).resolve().parent
sys.argv.append('--protected')
exec((folder / 'gum-safety-trial.py').read_text().split('baseline = {}')[0])
body_distances = {name: [float('inf')] * len(original) for name, original in originals.items()}
for pose in poses.values():
    evaluate(pose)
    body_tree = snapshot('Female_Surface')[2]
    for name in originals:
        for index, point in enumerate(snapshot(name)[0]):
            body_distances[name][index] = min(body_distances[name][index], body_tree.find_nearest(point)[3])
label = 'protected_3to7'
sequence = json.loads((folder / 'mouth-sequence.json').read_text())
results = []
for index, frame in enumerate(sequence['frames']):
    apply_candidate(0, 0, (0, 0, 1))
    before_counts = evaluate((0, 0, 0, 0, 0), frame)
    body_tree = snapshot('Female_Surface')[2]
    name = 'Female_LowerTeeth'
    baseline = inspect(name, body_tree)
    apply_candidate(.004, 0, (0, 0, 1))
    after_counts = evaluate((0, 0, 0, 0, 0), frame)
    current = inspect(name, body_tree)
    result = {'frame': index, 'time': frame['time'], 'before_tongue_pairs': before_counts[name]['all_pairs'],
              'tongue_pairs': after_counts[name]['all_pairs'], 'tongue_crown_pairs': after_counts[name]['crown_pairs'],
              'tongue_self_pairs': after_counts['nonadjacent_self_pairs'], 'gum_self_pairs': len(current['self']),
              'body_pairs': len(current['body']), 'baseline_body_pairs': len(baseline['body'])}
    for kind in current:
        result['new_' + kind + '_pairs'] = len(current[kind] - baseline[kind])
    result['new_lip_pairs'] = sum(second in lip_faces for first, second in current['body'] - baseline['body'])
    results.append(result)
    if index % 100 == 0:
        print('FRAME', index, json.dumps(result), flush=True)
summary = {key: max(result[key] for result in results) for key in results[0] if key not in ['frame', 'time']}
report = {'candidate': label, 'blend_sha256': scope['before'], 'sequence_model_sha256': sequence['model_sha256'],
          'sequence_matches_glb': sequence['model_sha256'] == hashlib.sha256((folder / 'female-lab.glb').read_bytes()).hexdigest(),
          'frames': len(results), 'maxima': summary, 'results': results,
          'blend_unchanged': scope['before'] == hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}
(folder / 'gum-safety-speech.json').write_text(json.dumps(report, indent=2))
print('SUMMARY', json.dumps(summary), flush=True)
