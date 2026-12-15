from pathlib import Path
import json
import math
import bpy

folder = Path(__file__).resolve().parent
exec((folder / 'gum-safety-trial.py').read_text().split('baseline = {}')[0])
tongue = bpy.data.objects['Female_Tongue']
keys = tongue.data.shape_keys.key_blocks
original_keys = [[point.co.copy() for point in shape.data] for shape in keys]
baseline = {}
body_trees = {}
for label, pose in poses.items():
    evaluate(pose)
    body_trees[label] = snapshot('Female_Surface')[2]
    baseline[label] = set(snapshot('Female_Tongue')[2].overlap(body_trees[label]))
results = []
for narrowing in [0,.05,.10,.15]:
    for lowering in [0,.001,.002,.003]:
        for shape, original in zip(keys,original_keys):
            for point, basis, rest in zip(shape.data, original, original_keys[0]):
                amount = math.exp(-((rest.y + .083)/.012)**4)
                point.co = basis
                point.co.x -= rest.x*narrowing*amount
                point.co.z -= lowering*amount
        maxima = {'upper':0,'lower':0,'crowns':0,'self':0,'new_body':0}
        for label, pose in poses.items():
            counts = evaluate(pose)
            maxima['upper'] = max(maxima['upper'],counts['Female_UpperTeeth']['all_pairs'])
            maxima['lower'] = max(maxima['lower'],counts['Female_LowerTeeth']['all_pairs'])
            maxima['crowns'] = max(maxima['crowns'],sum(counts[name]['crown_pairs'] for name in ['Female_UpperTeeth','Female_LowerTeeth']))
            maxima['self'] = max(maxima['self'],counts['nonadjacent_self_pairs'])
            maxima['new_body'] = max(maxima['new_body'],len(set(snapshot('Female_Tongue')[2].overlap(body_trees[label]))-baseline[label]))
        results.append({'narrowing':narrowing,'lowering':lowering,'maxima':maxima})
(folder/'tongue-rear-trial.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results))
