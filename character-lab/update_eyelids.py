from pathlib import Path
import json
import sys
import bpy

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
from eyelid_shapes import add_eyelid_shapes
OUTPUT=ROOT/'output/articulation'
bpy.ops.wm.open_mainfile(filepath=str(OUTPUT/'articulation.blend'))
body=bpy.data.objects['Aster_Bust']
for shape in list(body.data.shape_keys.key_blocks):
    if shape.name.startswith('Blink_'): body.shape_key_remove(shape)
report=json.loads((OUTPUT/'rig.json').read_text())
report['eyelids']=add_eyelid_shapes(body,[bpy.data.objects['Eye_L'],bpy.data.objects['Eye_R']])
report['shape_names']=[shape.name for shape in body.data.shape_keys.key_blocks][1:]
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT/'articulation.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUTPUT/'articulation.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_skins=True,export_yup=True)
(OUTPUT/'rig.json').write_text(json.dumps(report,indent=2))
