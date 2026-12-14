"""Keep distal finger weights on their nearest anatomical finger chain."""

def segment_distance(point, head, tail):
    direction = tail - head
    fraction = max(0, min(1, (point - head).dot(direction) / direction.length_squared))
    return (point - head - direction * fraction).length


def distal_finger(body, rig, vertex, side):
    candidates = []
    for finger in range(1, 6):
        chain = [rig.data.bones[f'Finger{finger}_{segment}_{side}'] for segment in range(1, 4)]
        distance = min(segment_distance(vertex.co, bone.head_local, bone.tail_local) for bone in chain)
        candidates.append((distance, finger, chain))
    distance, finger, chain = min(candidates, key=lambda candidate: candidate[0])
    forward = (chain[0].tail_local - chain[0].head_local).normalized()
    progress = (vertex.co - chain[0].head_local).dot(forward)
    weight = sum(group.weight for group in vertex.groups
                 if body.vertex_groups[group.group].name.startswith('Finger')
                 and body.vertex_groups[group.group].name.endswith('_' + side))
    if progress < .008 or distance > .025 or weight < .5:
        return None
    return finger, chain


def isolate_finger_weights(body, rig):
    corrected = 0
    for side in ['l', 'r']:
        for vertex in body.data.vertices:
            candidate = distal_finger(body, rig, vertex, side)
            if candidate is None:
                continue
            finger, chain = candidate
            owned = []
            removed = []
            for group in vertex.groups:
                name = body.vertex_groups[group.group].name
                if name.startswith('Finger') and name.endswith('_' + side):
                    if name.startswith(f'Finger{finger}_'):
                        owned.append((group.group, group.weight))
                    else:
                        removed.append((group.group, group.weight))
            if not removed:
                continue
            transfer = sum(weight for _, weight in removed)
            for index, _ in removed:
                body.vertex_groups[index].remove([vertex.index])
            total = sum(weight for _, weight in owned)
            if total > 1e-8:
                for index, weight in owned:
                    body.vertex_groups[index].add([vertex.index], weight * (total + transfer) / total, 'REPLACE')
            else:
                nearest = min(chain, key=lambda bone: segment_distance(vertex.co, bone.head_local, bone.tail_local))
                body.vertex_groups[nearest.name].add([vertex.index], transfer, 'ADD')
            corrected += 1
    return corrected
