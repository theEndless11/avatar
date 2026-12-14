"""Strict JSON identity inputs; no executable expressions or asset overrides."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re


DEFAULT_PROFILE = {
    'schema_version': 1,
    'id': 'canonical-female',
    'female_target_strength': 1.0,
    'height_metres': 1.67,
}


def validate_profile(value):
    if not isinstance(value, dict) or set(value) != set(DEFAULT_PROFILE):
        raise ValueError('Profile must contain exactly: ' + ', '.join(DEFAULT_PROFILE))
    if type(value['schema_version']) is not int or value['schema_version'] != 1:
        raise ValueError('schema_version must be integer 1')
    if not isinstance(value['id'], str) or not re.fullmatch(r'[a-z][a-z0-9-]{0,63}', value['id']):
        raise ValueError('id must be a lowercase slug of 1 to 64 characters')
    result = dict(value)
    for name, low, high in [('female_target_strength', 0., 1.), ('height_metres', 1.4, 2.)]:
        number = value[name]
        if type(number) not in (int, float) or not low <= number <= high or not math.isfinite(number):
            raise ValueError(f'{name} must be a finite number in [{low}, {high}]')
        result[name] = float(number)
    return result


def unique_fields(pairs):
    result = {}
    for name, value in pairs:
        if name in result:
            raise ValueError(f'Duplicate profile field: {name}')
        result[name] = value
    return result


def load_profile(path=None):
    if path is None:
        return dict(DEFAULT_PROFILE)
    return validate_profile(json.loads(Path(path).read_text(encoding='utf-8'), object_pairs_hook=unique_fields))


def identity_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def build_options(arguments, root):
    parser = argparse.ArgumentParser(description='Build female-lab with a strict JSON identity profile')
    parser.add_argument('--profile', type=Path)
    parser.add_argument('--output', type=Path, help='Output directory; basenames remain female-lab')
    options = parser.parse_args(arguments)
    profile = load_profile(options.profile)
    canonical_output = (Path(root) / 'output/female-lab').resolve()
    output = options.output.resolve() if options.output is not None else canonical_output
    if profile != DEFAULT_PROFILE:
        if options.output is None or output == canonical_output or canonical_output in output.parents:
            raise ValueError('A non-default profile requires --output outside output/female-lab')
    if output.exists() and not output.is_dir():
        raise ValueError('--output must be a directory')
    return profile, output
