"""Experimental palm support for shared proximal finger-web vertices."""
import re


def support_hand_webs(body):
    original = [{group.group: group.weight for group in vertex.groups if group.weight > 1e-8}
                for vertex in body.data.vertices]
    names = {group.index: group.name for group in body.vertex_groups}
    neighbors = [set() for vertex in body.data.vertices]
    for edge in body.data.edges:
        first, second = edge.vertices
        neighbors[first].add(second)
        neighbors[second].add(first)
    changed = set()
    for side in ['l', 'r']:
        palm = body.vertex_groups[f'Hand_{side}'].index
        allowed = {index for index, name in names.items() if re.fullmatch(f'Finger[1-5]_1_{side}', name)}
        eligible = {index for index, weights in enumerate(original) if weights and set(weights).issubset(allowed | {palm})}
        dominant = {index: max(original[index], key=original[index].get) for index in eligible}
        seeds = {index for index in eligible if dominant[index] != palm and any(
            other in eligible and dominant[other] != palm and dominant[other] != dominant[index]
            for other in neighbors[index])}
        region = {index: .5 for index in seeds}
        for index in seeds:
            for other in neighbors[index]:
                if other in eligible and other not in region:
                    region[other] = .25
        for index, amount in region.items():
            weights = {group: weight * (1 - amount) for group, weight in original[index].items()}
            weights[palm] = weights.get(palm, 0) + amount
            if len(weights) > 4:
                continue
            for group, weight in weights.items():
                body.vertex_groups[group].add([index], weight, 'REPLACE')
            changed.add(index)
    return {'modifiedVertices': len(changed), 'method': 'shared-web-palm-support'}
