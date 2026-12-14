"""Blend abrupt proximal finger boundaries without touching distal joint weights."""
import re


def blend_hand_web_weights(body):
    original = [{group.group: group.weight for group in vertex.groups if group.weight > 1e-8}
                for vertex in body.data.vertices]
    neighbors = [set() for vertex in body.data.vertices]
    for edge in body.data.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    names = {group.index: group.name for group in body.vertex_groups}
    updated = [dict(weights) for weights in original]
    changed = set()
    for side in ['l', 'r']:
        allowed = {index for index, name in names.items()
                   if name == f'Hand_{side}' or re.fullmatch(f'Finger[1-5]_1_{side}', name)}
        eligible = {index for index, weights in enumerate(original)
                    if weights and set(weights).issubset(allowed)}
        dominant = {index: max(original[index], key=original[index].get) for index in eligible}
        seeds = {index for index in eligible if names[dominant[index]].startswith('Finger') and
                 any(other in eligible and names[dominant[other]].startswith('Finger') and
                     dominant[other] != dominant[index] for other in neighbors[index])}
        region = set(seeds)
        for iteration in range(2):
            region.update({other for index in list(region) for other in neighbors[index] if other in eligible})
        for iteration in range(1):
            previous = [dict(weights) for weights in updated]
            for index in region:
                adjacent = [other for other in neighbors[index] if other in eligible]
                if not adjacent:
                    continue
                weights = {group: .8 * previous[index].get(group, 0) +
                           .2 * sum(previous[other].get(group, 0) for other in adjacent) / len(adjacent)
                           for group in allowed}
                kept = sorted(weights.items(), key=lambda item: (-item[1], item[0]))[:4]
                total = sum(value for group, value in kept)
                updated[index] = {group: value / total for group, value in kept if value > 1e-8}
        changed.update(index for index in region if updated[index] != original[index])
    for index in changed:
        for group in original[index]:
            body.vertex_groups[group].remove([index])
        for group, weight in updated[index].items():
            body.vertex_groups[group].add([index], weight, 'REPLACE')
    return {'modifiedVertices': len(changed), 'method': 'proximal-cross-finger-boundary-diffusion',
            'iterations': 1, 'distalWeightsUntouched': all(updated[index] == weights
                for index, weights in enumerate(original)
                if any(re.fullmatch(r'Finger[1-5]_[23]_[lr]', names[group]) for group in weights))}
