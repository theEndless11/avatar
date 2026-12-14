"""Topology-guided corrective shapes for the Aster diagnostic fixture."""
import math
import heapq
import bmesh
from mathutils import Vector


def lip_loop(mesh):
    topology = bmesh.new()
    topology.from_mesh(mesh)
    topology.verts.ensure_lookup_table()
    start = min(topology.verts, key=lambda vertex: (vertex.co - Vector((0, -.156757, .391576))).length)
    loops = []
    for initial_edge in start.link_edges:
        current, edge = start, initial_edge
        indices = [start.index]
        for _ in range(600):
            current = edge.other_vert(current)
            if current == start:
                loops.append(indices)
                break
            indices.append(current.index)
            candidates = [candidate for candidate in current.link_edges if candidate != edge and not any(face in edge.link_faces for face in candidate.link_faces)]
            if len(candidates) != 1:
                break
            edge = candidates[0]
    topology.free()
    candidates = [indices for indices in loops if 40 < len(indices) < 120]
    if not candidates:
        raise ValueError('Expected continuous Aster lip loop is missing; do not fit arbitrary nearby vertices.')
    indices = min(candidates, key=len)
    left = min(range(len(indices)), key=lambda position: mesh.vertices[indices[position]].co.x)
    indices = indices[left:] + indices[:left]
    right = max(range(len(indices)), key=lambda position: mesh.vertices[indices[position]].co.x)
    first, second = indices[:right + 1], [indices[0]] + list(reversed(indices[right:]))
    upper, lower = sorted([first, second], key=lambda arc: sum(mesh.vertices[index].co.z for index in arc) / len(arc), reverse=True)
    return upper, lower


def spread_constraints(points, adjacency, region, constraints, iterations=240, anchors=()):
    constraints = dict(constraints)
    rim = set(constraints)
    distances = {index: 0. for index in constraints}
    sources = {index: index for index in constraints}
    queue = [(0., index) for index in constraints]
    heapq.heapify(queue)
    while queue:
        distance, index = heapq.heappop(queue)
        if distance != distances[index]:
            continue
        for neighbor in adjacency[index]:
            candidate = distance + (points[index] - points[neighbor]).length
            if neighbor in region and candidate < min(.004, distances.get(neighbor, math.inf)):
                distances[neighbor] = candidate
                sources[neighbor] = sources[index]
                heapq.heappush(queue, (candidate, neighbor))
    constraints.update({index: constraints[source].copy() for index, source in sources.items()})
    targets = dict(constraints)
    for _ in range(40):
        previous = constraints
        constraints = dict(previous)
        for index in set(previous) - rim:
            connected = adjacency[index] & previous.keys()
            if connected:
                average = sum((previous[neighbor] for neighbor in connected), Vector()) / len(connected)
                constraints[index] = targets[index] * .08 + average * .92
    constraints.update({index: Vector() for index in anchors if index not in rim})
    displacement = {index: constraints.get(index, Vector()).copy() for index in region}
    weights = {index: [(neighbor, 1 / max((points[index] - points[neighbor]).length, .0001)) for neighbor in adjacency[index]] for index in region}
    for _ in range(iterations):
        previous = displacement
        displacement = {}
        for index in region:
            if index in constraints:
                displacement[index] = constraints[index]
            elif weights[index]:
                displacement[index] = sum((previous.get(neighbor, Vector()) * weight for neighbor, weight in weights[index]), Vector()) / sum(weight for _, weight in weights[index])
            else:
                displacement[index] = Vector()
    fixed = rim | set(anchors)
    for _ in range(24):
        previous = displacement
        displacement = dict(previous)
        for index in region - fixed:
            if weights[index]:
                average = sum((previous.get(neighbor, Vector()) * weight for neighbor, weight in weights[index]), Vector()) / sum(weight for _, weight in weights[index])
                displacement[index] = previous[index].lerp(average, .4)
    return displacement


def build_lip_surfaces(body, points, adjacency, jaw_weights, skin_matrix):
    upper, lower = lip_loop(body.data)
    width = max(abs(points[index].x) for index in upper + lower)
    region = {index for index, point in enumerate(points) if abs(point.x) < .047 and .358 < point.z < .421 and point.y < -.125}
    anchors = {index for index in region if body.data.vertices[index].normal.y > .5 and (points[index].z > .402 or points[index].z < .378)}

    def sample_arc(arc, horizontal):
        for first, second in zip(arc, arc[1:]):
            if points[first].x <= horizontal <= points[second].x:
                fraction = (horizontal - points[first].x) / max(points[second].x - points[first].x, 1e-12)
                return points[first].lerp(points[second], fraction)
        raise ValueError('Lip contour sample lies outside the source arc.')

    for step, angle in enumerate([0, .09, .18]):
        shape = body.shape_key_add(name='LipSeal_' + str(step))
        constraints = {}
        for index in set(upper + lower):
            horizontal = points[index].x / width
            upper_point = sample_arc(upper, points[index].x)
            lower_point = sample_arc(lower, points[index].x)
            neutral_contact = (upper_point + lower_point) / 2
            neutral_contact.y -= .0012 * (1 - horizontal ** 2) ** 2
            contact = skin_matrix(.3, angle) @ neutral_contact
            constraints[index] = contact - skin_matrix(jaw_weights[index], angle) @ points[index]
        displacements = spread_constraints(points, adjacency, region, constraints, anchors=anchors)
        resting_pose = {index: skin_matrix(jaw_weights[index], angle) @ points[index] for index in range(len(points))}
        posed = {index: resting_pose[index] + displacements.get(index, Vector()) for index in range(len(points))}
        for _ in range(6):
            previous = posed.copy()
            for index in region - constraints.keys() - anchors:
                distance = min((points[index] - points[corner]).length for corner in [upper[0], upper[-1]])
                influence = .35 * max(0, 1 - (distance / .009) ** 2)
                if influence and adjacency[index]:
                    average = resting_pose[index] + sum((previous[neighbor] - resting_pose[neighbor] for neighbor in adjacency[index]), Vector()) / len(adjacency[index])
                    posed[index] = previous[index].lerp(average, influence)
        for index in region:
            transform = skin_matrix(jaw_weights[index], angle)
            shape.data[index].co = transform.inverted() @ posed[index]
        smile = body.shape_key_add(name='LipSealSmile_' + str(step))
        for index in region - anchors:
            point = posed[index]
            horizontal = point.x / width
            influence = math.exp(-((horizontal / 1.3) ** 6) - (((point.z - .391) / .016) ** 4))
            depth = max(0, min(1, (-point.y - .125) / .02))
            offset = Vector((point.x * .08, 0, .003 * horizontal ** 2)) * influence * depth
            transform = skin_matrix(jaw_weights[index], angle)
            smile.data[index].co = points[index] + transform.inverted().to_3x3() @ offset
    for step, angle in enumerate([0, .09, .18]):
        shape = body.shape_key_add(name='LipPucker' + ('_' + str(step) if step else ''))
        constraints = {}
        for arc, direction in [(upper, 1), (lower, -1)]:
            for index in arc:
                horizontal = points[index].x / width
                height = math.sqrt(max(0, 1 - horizontal ** 2))
                aperture = (.0022 if direction > 0 else .0032) + .012 * angle
                depth = (sample_arc(upper, points[index].x).y + sample_arc(lower, points[index].x).y) / 2
                depth -= .0045 + .003 * horizontal ** 2
                depth -= .003 * (angle / .18) ** 2 * horizontal ** 2
                width_ratio = .52 + .18 * (angle / .18) ** 2
                neutral = Vector((points[index].x * width_ratio, depth, .3935 + direction * aperture * height))
                target = skin_matrix(.5 - direction * .2 * height, angle) @ neutral
                constraints[index] = target - skin_matrix(jaw_weights[index], angle) @ points[index]
        for index, offset in spread_constraints(points, adjacency, region, constraints, anchors=anchors).items():
            transform = skin_matrix(jaw_weights[index], angle)
            shape.data[index].co = transform.inverted() @ (transform @ points[index] + offset)
    return upper, lower, anchors


def edge_contact_checks(upper, lower, posed):
    def sample(arc, horizontal):
        for first, second in zip(arc, arc[1:]):
            start, end = posed[first], posed[second]
            if start.x <= horizontal <= end.x:
                amount = (horizontal - start.x) / max(end.x - start.x, 1e-12)
                return start.lerp(end, amount)
        raise ValueError('Lip arc is not monotonic across the requested sample.')
    left = max(posed[upper[0]].x, posed[lower[0]].x)
    right = min(posed[upper[-1]].x, posed[lower[-1]].x)
    gaps = [(sample(upper, left + (right - left) * (position + .5) / 200) - sample(lower, left + (right - left) * (position + .5) / 200)).length * 1000 for position in range(200)]
    return {'maximum_edge_gap_mm': max(gaps), 'mean_edge_gap_mm': sum(gaps) / len(gaps), 'samples': len(gaps)}
