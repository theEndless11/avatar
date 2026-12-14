"""Experimental within-finger weight smoothing; never mixes separate fingers."""
import re


def blend_finger_joint_weights(body):
    original = [{group.group: group.weight for group in vertex.groups if group.weight > 1e-8}
                for vertex in body.data.vertices]
    names = {group.index: group.name for group in body.vertex_groups}
    chains = {}
    for index, weights in enumerate(original):
        matches = [re.fullmatch(r'Finger([1-5])_([1-3])_([lr])', names[group]) for group in weights]
        if matches and all(matches):
            owners = {(match[1], match[3]) for match in matches}
            if len(owners) == 1:
                chains[index] = owners.pop()
    neighbors = [set() for vertex in body.data.vertices]
    for edge in body.data.edges:
        first, second = edge.vertices
        if first in chains and chains.get(second) == chains[first]:
            neighbors[first].add(second)
            neighbors[second].add(first)
    changed = set()
    for index in chains:
        if len(original[index]) < 2 or not neighbors[index]:
            continue
        groups = set(original[index])
        for other in neighbors[index]:
            groups.update(original[other])
        weights = {group: .5 * original[index].get(group, 0) +
                   .5 * sum(original[other].get(group, 0) for other in neighbors[index]) / len(neighbors[index])
                   for group in groups}
        for group, weight in weights.items():
            body.vertex_groups[group].add([index], weight, 'REPLACE')
        changed.add(index)
    for index, vertex in enumerate(body.data.vertices):
        weights = {group.group: group.weight for group in vertex.groups if group.weight > 1e-8}
        if index not in changed:
            assert weights == original[index], 'Unselected weights changed'
        else:
            assert len(weights) <= 3 and abs(sum(weights.values()) - 1) < 1e-5
            assert all((match[1], match[3]) == chains[index] for group in weights
                       if (match := re.fullmatch(r'Finger([1-5])_([1-3])_([lr])', names[group])))
    return {'modifiedVertices': len(changed), 'method': 'within-finger-joint-smoothing',
            'neighborBlend': .5, 'singleBoneVerticesPreserved': True, 'fingerOwnershipPreserved': True}
