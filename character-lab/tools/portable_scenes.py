"""Prepare release copies of the local, uncompressed Blender 4.5 scenes."""
import hashlib
import json
import os
from pathlib import Path
import re

LAB = Path(__file__).resolve().parents[1]
SOURCE = LAB / 'output'
DEST = LAB / 'editable'
SCENES = [
    'aster-master', 'head-v2/aster-head-v2', 'articulation/articulation',
    'body-lab/body-lab', 'combined-lab/combined-lab',
    'female-lab/female-lab', 'identity-variant/female-lab', 'upper-lip-baseline/female-lab',
    *['appearance/short0' + str(i) for i in range(1, 5)]
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def portable(data, parent):
    # Only rewrite known null-terminated ASCII path fields. Preserve every
    # block offset, including the unused padding after the new terminator.
    if not data.startswith(b'BLENDER'):
        raise ValueError('Expected an uncompressed .blend file')
    def remap(match):
        old = match.group()
        path = old.decode('ascii').replace('\\', '/')
        if path.endswith('/Documents'):
            relative = '//'
        else:
            suffix = path.split('/character-lab/')[-1]
            if not suffix.startswith(('source/', 'output/')) or '..' in suffix.split('/'):
                raise ValueError('Unexpected local path, inspect before publishing')
            target = (DEST / suffix[7:]) if suffix.startswith('output/') else LAB / suffix
            relative = '//' + Path(os.path.relpath(target, parent)).as_posix()
        new = relative.encode('ascii')
        if len(new) > len(old):
            raise ValueError('Path exceeds available space')
        return new.ljust(len(old), b'\0')
    result, count = re.subn(rb'[A-Za-z]:[\\/]Users[\\/][ -~]+(?=\0)', remap, data)
    if len(result) != len(data) or re.search(rb'(?i)[a-z]:[\\/]Users[\\/]|/home/|/Users/', result):
        raise ValueError('Unrecognized local path or changed size')
    return result, count


if __name__ == '__main__':
    report = {}
    for stem in SCENES:
        name = stem + '.blend'
        original = (SOURCE / name).read_bytes()
        dest = DEST / name
        data, count = portable(original, dest.parent)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open('xb') as f:
            f.write(data)
        report[name] = dict(original_sha256=sha(original), portable_sha256=sha(data), paths=count)
        print(name, count)
    (DEST / 'scenes.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
