"""Run with Blender in background mode. Does not save any project."""
import hashlib
import json
from pathlib import Path
import bpy

root = Path(__file__).resolve().parents[1] / 'editable'
manifest = json.loads((root / 'scenes.json').read_text(encoding='utf8'))
for name, entry in manifest.items():
    path = root / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != entry['portable_sha256']:
        raise RuntimeError('Modified scene: ' + name)
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    if not meshes:
        raise RuntimeError('Empty scene: ' + name)
    missing = [p for p in bpy.utils.blend_paths(absolute=True, packed=False)
               if p and not Path(p).exists()]
    if missing:
        raise RuntimeError(f'{name} unresolved paths: {missing}')
    print('Verified', name, len(meshes), 'meshes,', len(bpy.data.armatures), 'armatures')
print('All', len(manifest), 'portable scenes verified')
