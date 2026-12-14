"""Read-only audit: blender --background female-lab.blend --python this_script."""

from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


ROOT = Path(__file__).resolve().parent


def xyz(point):
    return [round(float(value), 9) for value in point]


def bounds(points):
    points = list(points)
    if not points:
        return None
    return {"min": xyz(Vector(tuple(min(point[axis] for point in points) for axis in range(3)))),
            "max": xyz(Vector(tuple(max(point[axis] for point in points) for axis in range(3))))}


def read_source():
    positions, faces = [], defaultdict(list)
    group = ""
    for line in (ROOT / "source/base.obj").read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == "v":
            positions.append(Vector(tuple(map(float, fields[1:4]))))
        elif fields[0] == "g":
            group = fields[1]
        elif fields[0] == "f":
            faces[group].append(tuple(int(item.split("/")[0]) - 1 for item in fields[1:]))
    for line in (ROOT / "source/female/female.target").read_text().splitlines():
        fields = line.split()
        if len(fields) == 4 and not fields[0].startswith("#"):
            positions[int(fields[0])] += Vector(tuple(map(float, fields[1:])))
    used = sorted({index for face in faces["body"] for index in face})
    floor = min(positions[index].y for index in used)
    scale = 1.67 / (max(positions[index].y for index in used) - floor)
    fitted = [Vector((point.x * scale, -point.z * scale, (point.y - floor) * scale))
              for point in positions]
    return fitted, faces, used, scale, positions, floor


def weights_report(obj):
    totals, counts = defaultdict(float), Counter()
    sums, influence_counts = [], []
    for vertex in obj.data.vertices:
        entries = [entry for entry in vertex.groups if entry.weight > 0]
        sums.append(sum(entry.weight for entry in entries))
        influence_counts.append(len(entries))
        for entry in entries:
            name = obj.vertex_groups[entry.group].name
            totals[name] += entry.weight
            counts[name] += 1
    return {"weight_sum_range": [min(sums), max(sums)],
            "unweighted_vertices": sum(value == 0 for value in sums),
            "max_influences": max(influence_counts),
            "groups": {name: {"vertices": counts[name], "mean_weight_all_vertices": total / len(sums)}
                       for name, total in sorted(totals.items())}}


def main():
    blend = Path(bpy.data.filepath)
    before = hashlib.sha256(blend.read_bytes()).hexdigest()
    rig = bpy.data.objects["FemaleRig"]
    body = bpy.data.objects["Female_Surface"]
    fitted, source_faces, used, scale, source_positions, floor = read_source()
    source_to_body = {original: index for index, original in enumerate(used)}
    basis = body.data.shape_keys.key_blocks["Basis"]
    points = [body.matrix_world @ vertex.co for vertex in basis.data]
    topology_matches = len(points) == len(used) and [tuple(used[index] for index in polygon.vertices)
                        for polygon in body.data.polygons] == source_faces["body"]
    if not topology_matches:
        raise RuntimeError("Source/body topology differs; cannot safely identify source landmarks")
    definitions = json.loads((ROOT / "source/female/rig.default.json").read_text())
    report = {
        "blend": str(blend), "units": "Blender world coordinates; build targets 1.67 m height",
        "axes": "X lateral, Y depth (negative is forward), Z up",
        "method": "Rest mesh and shape-key coordinates; analytic local-X jaw rotations. No scene mutation or save.",
        "source_mapping": {"topology_matches": topology_matches, "source_scale": scale,
                           "max_basis_error": max((points[index] - fitted[original]).length
                                                  for index, original in enumerate(used))},
        "landmarks": {}, "shapes": {}, "teeth": {}, "findings": [],
    }
    landmark_indices = {}
    for name in ("oris01", "oris05", "jaw"):
        bone = rig.data.bones[name]
        entry = {"head": xyz(rig.matrix_world @ bone.head_local),
                 "tail": xyz(rig.matrix_world @ bone.tail_local),
                 "parent": bone.parent.name if bone.parent else None,
                 "local_x_world": xyz((rig.matrix_world.to_3x3() @ bone.matrix_local.to_3x3()).col[0])}
        for endpoint in ("head", "tail"):
            specification = definitions[name][endpoint]
            entry[endpoint + "_source"] = specification
            if specification["strategy"] == "VERTEX":
                original = specification["vertex_index"]
                if original in source_to_body:
                    landmark_indices[name + "." + endpoint] = source_to_body[original]
        report["landmarks"][name] = entry
    for shape in body.data.shape_keys.key_blocks:
        deltas = [body.matrix_world.to_3x3() @ (vertex.co - basis.data[index].co)
                  for index, vertex in enumerate(shape.data)]
        changed = [delta for delta in deltas if delta.length > 1e-8]
        report["shapes"][shape.name] = {
            "saved_value": shape.value, "slider_range": [shape.slider_min, shape.slider_max],
            "relative_key": shape.relative_key.name,
            "changed_vertices": len(changed), "max_displacement": max((delta.length for delta in changed), default=0),
            "delta_bounds": bounds(changed),
            "landmark_deltas": {name: xyz(deltas[index]) for name, index in landmark_indices.items()},
        }
    lower_index, upper_index = landmark_indices["oris01.tail"], landmark_indices["oris05.tail"]
    lower, upper = points[lower_index], points[upper_index]
    seal = body.data.shape_keys.key_blocks["LipSeal"]
    lower_delta = body.matrix_world.to_3x3() @ (seal.data[lower_index].co - basis.data[lower_index].co)
    upper_delta = body.matrix_world.to_3x3() @ (seal.data[upper_index].co - basis.data[upper_index].co)
    gap = upper.z - lower.z
    reduction = lower_delta.z - upper_delta.z
    report["closure"] = {
        "definition": "Signed Z separation of oris05.tail minus oris01.tail source vertices; not a whole-lip contact test",
        "basis_gap": gap, "seal_1_gap": gap - reduction,
        "gap_reduction": reduction, "fraction_closed": reduction / gap if gap else None,
        "linear_value_for_zero_z_gap": gap / reduction if reduction else None,
        "basis_pair_distance": (upper - lower).length,
        "seal_1_pair_distance": (upper + upper_delta - lower - lower_delta).length,
        "seal_1_pair_delta": xyz(upper + upper_delta - lower - lower_delta),
    }
    source_center = (source_positions[used[lower_index]] + source_positions[used[upper_index]]) / 2
    report["mouth_mask"] = {
        "fitted_source_tail_midpoint": xyz(source_center),
        "hardcoded_source_y": 6.23, "source_y_half_width": .16,
        "center_offset_source_y": source_center.y - 6.23,
        "center_offset_world_z": (source_center.y - 6.23) * scale,
        "hardcoded_center_world_z": (6.23 - floor) * scale,
        "vertical_mask_at_fitted_center": math.exp(-((source_center.y - 6.23) / .16) ** 4),
        "tail_vertical_masks": {name: math.exp(-((source_positions[used[index]].y - 6.23) / .16) ** 4)
                                for name, index in landmark_indices.items() if name.startswith("oris")},
    }
    report["findings"].append({"issue": "LipSeal only changes vertical coordinates",
                               "evidence": {"remaining_tail_depth_separation": abs(upper.y - lower.y),
                                            "seal_1_signed_vertical_gap": gap - reduction},
                               "recommendation": "The central tails cross vertically at full seal but remain separated in depth. This proves no coincident contact for this pair, not a whole-mouth opening; inspect opposing lip surfaces before increasing seal amplitude."})
    if gap - reduction > 1e-5:
        report["findings"].append({"issue": "LipSeal at 1 leaves the central landmark pair open",
                                   "evidence": report["closure"],
                                   "recommendation": "Author contact-based upper/lower lip corrections using measured gaps, including depth; do not blindly multiply the global shape by the zero-Z estimate."})
    jaw = rig.data.bones["jaw"]
    jaw_frame = rig.matrix_world @ jaw.matrix_local
    report["jaw"] = {"samples": [], "definition": "Rigid local-X rotation about rest jaw head; no pose/action evaluation"}
    for angle in (-0.12, 0.0, 0.12):
        transform = jaw_frame @ Matrix.Rotation(angle, 4, "X") @ jaw_frame.inverted()
        sample = {"radians": angle, "jaw_tail_delta": xyz(transform @ (rig.matrix_world @ jaw.tail_local)
                                                          - rig.matrix_world @ jaw.tail_local)}
        for name in ("Female_UpperTeeth", "Female_LowerTeeth"):
            obj = bpy.data.objects[name]
            vertices = [obj.matrix_world @ vertex.co for vertex in obj.data.vertices]
            moved = [transform @ point for point in vertices] if name.endswith("LowerTeeth") else vertices
            sample[name] = {"bounds": bounds(moved), "centroid_delta": xyz(sum(moved, Vector()) / len(moved)
                                                                                       - sum(vertices, Vector()) / len(vertices))}
            if angle == 0:
                report["teeth"][name] = {"bounds": bounds(vertices), "vertices": len(vertices),
                                        "faces": len(obj.data.polygons), "weights": weights_report(obj)}
        report["jaw"]["samples"].append(sample)
    positive = report["jaw"]["samples"][-1]["Female_LowerTeeth"]["centroid_delta"][2]
    report["jaw"]["positive_x_moves_lower_teeth"] = "down" if positive < 0 else "up"
    tongue = bpy.data.objects["Female_Tongue"]
    report["tongue"] = weights_report(tongue)
    report["tongue"]["bounds"] = bounds(tongue.matrix_world @ vertex.co for vertex in tongue.data.vertices)
    tongue_points = [tongue.matrix_world @ vertex.co for vertex in tongue.data.vertices]
    tip = min(tongue_points, key=lambda point: point.y)
    report["tongue"]["frontmost_vertex"] = xyz(tip)
    report["tongue"]["frontmost_depth_behind_lower_tail"] = tip.y - lower.y
    report["tongue"]["proposed_3mm_tip_cues"] = {
        "world_lift_direction": [0, 0, 1], "world_retract_direction": [0, 1, 0],
        "local_lift_delta": xyz(tongue.matrix_world.to_3x3().inverted() @ Vector((0, 0, .003))),
        "local_retract_delta": xyz(tongue.matrix_world.to_3x3().inverted() @ Vector((0, .003, 0))),
        "tip_after_lift": xyz(tip + Vector((0, 0, .003))),
        "tip_after_retract": xyz(tip + Vector((0, .003, 0))),
        "recommendation": "Existing tongue weights support bone cues. A front-ramped local morph is also possible; 3 mm is a proposed control amplitude, not validated clearance. Test combined jaw/pucker/seal poses against dental and lip surfaces before choosing it.",
    }
    report["tongue"]["bone_ancestry"] = {}
    for name in report["tongue"]["groups"]:
        bone = rig.data.bones.get(name)
        report["tongue"]["bone_ancestry"][name] = [parent.name for parent in bone.parent_recursive] if bone else None
    tongue_groups = report["tongue"]["groups"]
    if not any(name.startswith("tongue") for name in tongue_groups):
        report["findings"].append({"issue": "Tongue mesh has no tongue-bone influence",
                                   "evidence": report["tongue"],
                                   "recommendation": "Bind the tongue to its existing tongue chain if independent tongue motion is required; current skin weights cannot respond to those bones."})
    mouth_center = (lower + upper) / 2

    def near_mouth(point):
        return abs(point.x - mouth_center.x) < .05 and abs(point.z - mouth_center.z) < .04 and abs(point.y - mouth_center.y) < .10

    edge_counts = Counter(tuple(sorted((face[index], face[(index + 1) % len(face)])))
                          for face in source_faces["body"] for index in range(len(face)))
    mouth_edges = [edge for edge, count in edge_counts.items() if count == 1
                   and all(near_mouth(fitted[index]) for index in edge)]
    interior_candidates = [face for face in source_faces["body"]
                           if near_mouth(sum((fitted[index] for index in face), Vector()) / len(face))
                           and sum(fitted[index].y for index in face) / len(face) > mouth_center.y + .005]
    group_report = {}
    for name, faces in source_faces.items():
        indices = {index for face in faces for index in face}
        nearby = sum(near_mouth(sum((fitted[index] for index in face), Vector()) / len(face)) for face in faces)
        if nearby or any(word in name for word in ("mouth", "tongue", "teeth")):
            group_report[name] = {"faces": len(faces), "near_mouth_faces": nearby,
                                  "bounds": bounds(fitted[index] for index in indices), "included_in_body": name == "body"}
    report["source_topology"] = {
        "roi_center": xyz(mouth_center), "roi_half_extents": [.05, .10, .04],
        "groups": group_report, "body_faces": len(source_faces["body"]),
        "body_boundary_edges_total": sum(count == 1 for count in edge_counts.values()),
        "mouth_boundary_edges": len(mouth_edges),
        "mouth_boundary_source_vertex_ids": sorted({index for edge in mouth_edges for index in edge}),
        "mouth_boundary_bounds": bounds(fitted[index] for edge in mouth_edges for index in edge),
        "retained_faces_at_least_5mm_behind_lip_midpoint_in_roi": len(interior_candidates),
        "interpretation": "Depth-selected faces are geometric candidates, not a semantic cavity classification. Helper groups and joint cubes are not automatically missing render surfaces.",
    }
    report["findings"].append({"issue": "Interior omission check",
                               "evidence": {"source_body_faces": len(source_faces["body"]),
                                            "built_body_faces": len(body.data.polygons),
                                            "mouth_boundary_edges": len(mouth_edges),
                                            "retained_depth_candidates": len(interior_candidates)},
                               "recommendation": "All source body faces are retained. Do not add helper/joint groups as cavity lining based on their exclusion alone; inspect the reported boundary and depth region before claiming missing interior faces."})
    report["limitations"] = ["Rest geometry audit; no anatomical-realism claims, collision solver or render visibility test.",
                             "Jaw samples assume rigid head/ jaw dental binding, recorded separately for verification.",
                             "Central landmark closure does not establish closure along the entire lip seam."]
    after = hashlib.sha256(blend.read_bytes()).hexdigest()
    report["read_only_verification"] = {"sha256_before": before, "sha256_after": after, "unchanged": before == after}
    if before != after:
        raise RuntimeError("Blend changed during audit")
    destination = ROOT / "output/female-lab/mouth-audit.json"
    destination.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"report": str(destination), "closure": report["closure"],
                      "jaw_positive_x": report["jaw"]["positive_x_moves_lower_teeth"],
                      "tongue_groups": tongue_groups, "topology": report["source_topology"],
                      "blend_unchanged": before == after}, indent=2))


if __name__ == "__main__":
    main()
