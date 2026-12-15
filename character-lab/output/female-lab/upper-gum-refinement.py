from pathlib import Path
import json
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

folder = Path(__file__).resolve().parent
exec((folder / 'gum-safety-trial.py').read_text().split('baseline = {}')[0])
name = 'Female_UpperTeeth'
obj = bpy.data.objects[name]
original = originals[name]
crown_faces = scope['crown_indices'][name]
crown_tree = BVHTree.FromPolygons(original, [list(face.vertices) for face in obj.data.polygons if face.index in crown_faces])
crown_vertices = {index for face in obj.data.polygons if face.index in crown_faces for index in face.vertices}
distances = [float('inf')] * len(original)
baseline = {}
body_trees = {}
for label, pose in poses.items():
    counts = evaluate(pose)
    tree = snapshot('Female_Surface')[2]
    body_trees[label] = tree
    baseline[label] = inspect(name, tree)
    for index, point in enumerate(snapshot(name)[0]):
        distances[index] = min(distances[index], tree.find_nearest(point)[3])


def smooth(low, high, value):
    amount = max(0., min(1., (value-low)/(high-low)))
    return amount * amount * (3-2*amount)


results = []
for margin in [.001, .002, .003]:
    for direction in [(0,0,1), (0,1,1), (0,-1,1), (0,0,-1)]:
        for cap in [.002, .004]:
            for vertex, point in zip(obj.data.vertices, original):
                weight = 0 if vertex.index in crown_vertices else smooth(margin, margin+.004, crown_tree.find_nearest(point)[3])
                weight *= smooth(.003,.007,distances[vertex.index])
                weight *= 1-smooth(.095,.115,-point.y)
                vertex.co = point + Vector(direction).normalized()*cap*weight
            obj.data.update()
            maximum = new_pairs = 0
            for label, pose in poses.items():
                count = evaluate(pose)[name]['all_pairs']
                current = inspect(name, body_trees[label])
                maximum = max(maximum, count)
                new_pairs = max(new_pairs, sum(len(current[kind]-baseline[label][kind]) for kind in current))
            results.append({'margin':margin,'direction':direction,'cap':cap,'max_tongue':maximum,'new_pairs':new_pairs})
(folder/'upper-gum-refinement.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results))
