"""Run with Blender in background mode. Does not save any project."""
import hashlib
import json
import shutil
import sys
from pathlib import Path
import bpy

root = Path(__file__).resolve().parents[1] / 'editable'
# Older scenes link Blender's stock Grease Pencil brush by relative path.
# Restore it locally from the installed distribution without editing the scenes.
if '--prepare-brushes' in sys.argv:
    brush = Path('4.5/datafiles/assets/brushes/essentials_brushes-gp_draw.blend')
    source = Path(bpy.utils.resource_path('LOCAL')).parent / brush
    for platform in ('linux', 'windows'):
        target = root.parent / 'tools' / f'blender-4.5.9-{platform}-x64' / brush
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.open('rb') as src, target.open('xb') as dst:
                shutil.copyfileobj(src, dst)
            print('Prepared', target)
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
