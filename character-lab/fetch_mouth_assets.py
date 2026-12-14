"""Fetch selected CC0 mouth assets, or --hair assets, from the official ZIP."""
from pathlib import Path, PurePosixPath
import hashlib
import json
import struct
import sys
import urllib.request
import zlib

URL = 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip'
HAIR = '--hair' in sys.argv
ROOT = Path(__file__).resolve().parent / 'source' / ('hair' if HAIR else 'mouth')
ASSETS = {'short01', 'short02', 'short03', 'short04'} if HAIR else {'teeth_base', 'tongue01'}


def download(byte_range):
    request = urllib.request.Request(URL, headers={'Range': 'bytes=' + byte_range})
    with urllib.request.urlopen(request, timeout=90) as response:
        if response.status != 206:
            raise RuntimeError('Server did not honor bounded range request')
        return response.read()


tail = download('-65536')
end = tail.rfind(b'PK\x05\x06')
if end < 0:
    raise RuntimeError('ZIP directory not found')
_, _, _, _, count, directory_size, directory_offset, _ = struct.unpack_from('<4s4H2IH', tail, end)
directory = download(f'{directory_offset}-{directory_offset + directory_size - 1}')
cursor = 0
manifest = {'source': URL, 'license': 'CC0; see ../LICENSE.ASSETS.md', 'files': []}
for _ in range(count):
    fields = struct.unpack_from('<4s6H3I5H2I', directory, cursor)
    if fields[0] != b'PK\x01\x02':
        raise RuntimeError('Invalid ZIP directory')
    name_size, extra_size, comment_size = fields[10:13]
    name = directory[cursor + 46:cursor + 46 + name_size].decode('utf-8')
    cursor += 46 + name_size + extra_size + comment_size
    parts = PurePosixPath(name).parts
    category = next((part for part in parts if part in ASSETS), None)
    if not category or not name.endswith(('.obj', '.mhclo', '.mhmat', '.png')):
        continue
    compression, expected_crc, compressed_size, uncompressed_size, offset = fields[4], fields[7], fields[8], fields[9], fields[16]
    header = download(f'{offset}-{offset + 29}')
    filename_size, local_extra_size = struct.unpack_from('<HH', header, 26)
    data_start = offset + 30 + filename_size + local_extra_size
    data = download(f'{data_start}-{data_start + compressed_size - 1}')
    if compression == 8:
        data = zlib.decompress(data, -15)
    elif compression != 0:
        raise RuntimeError('Unsupported compression')
    if len(data) != uncompressed_size or zlib.crc32(data) != expected_crc:
        raise RuntimeError('Asset ZIP integrity check failed')
    destination = ROOT / category / parts[-1]
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(data)
    manifest['files'].append({'path': str(destination.relative_to(ROOT)), 'archive_path': name, 'sha256': hashlib.sha256(data).hexdigest()})
    print('Fetched', name, len(data), flush=True)
if not manifest['files']:
    raise RuntimeError('No matching assets found')
(ROOT / 'manifest.json').write_text(json.dumps(manifest, indent=2))
