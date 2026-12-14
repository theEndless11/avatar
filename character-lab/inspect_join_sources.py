from pathlib import Path
import bpy
import json

ROOT = Path(__file__).resolve().parent
for source in ['body-lab/body-lab.blend', 'articulation/articulation.blend']:
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'output' / source))
    results = []
    for obj in bpy.context.scene.objects:
        item = {'name': obj.name, 'type': obj.type, 'parent': obj.parent.name if obj.parent else None,
                'location': list(obj.location), 'scale': list(obj.scale)}
        if obj.type == 'MESH':
            item['z'] = [min((obj.matrix_world @ vertex.co).z for vertex in obj.data.vertices),
                         max((obj.matrix_world @ vertex.co).z for vertex in obj.data.vertices)]
        if obj.type == 'ARMATURE':
            item['bones'] = {bone.name: list(bone.head_local) for bone in obj.data.bones if bone.name in ['Head', 'Neck', 'Jaw']}
        results.append(item)
    print(source, json.dumps(results))
