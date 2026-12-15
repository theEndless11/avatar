from pathlib import Path

folder = Path(__file__).resolve().parent
exec((folder / 'gum-safety-speech.py').read_text().split('sequence = json.loads')[0])
apply_candidate(.004, 0, (0, 0, 1))
name = 'Female_LowerTeeth'
obj = bpy.data.objects[name]
offsets = [[vertex.index, list(vertex.co - original)] for vertex, original in zip(obj.data.vertices, originals[name]) if (vertex.co - original).length > 1e-9]
report = {'blend_sha256': scope['before'], 'object': name, 'units': 'object-local metres', 'candidate': label,
          'body_distance': 'Minimum evaluated vertex-to-body-surface distance over the 22 diagnostic poses; smoothstep 3 to 7 mm.',
          'crown_distance': 'Rest vertex-to-crown-surface distance; smoothstep 1 to 4 mm; crown vertices fixed.',
          'direction': 'normalize((clamp(x/0.005,-1,1),0,-0.5)); 4mm maximum times both masks',
          'changed_vertices': len(offsets), 'maximum_displacement_mm': max(Vector(offset).length * 1000 for index, offset in offsets),
          'vertex_offsets': offsets}
(folder / 'gum-candidate-offsets.json').write_text(json.dumps(report, indent=2))
print('EXPORTED', report['changed_vertices'], report['maximum_displacement_mm'], flush=True)
