"""Dependency-free profile validation tests: python check_character_profile.py."""

import json
from pathlib import Path
import runpy
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

from character_profile import DEFAULT_PROFILE, build_options, identity_digest, load_profile, validate_profile


ROOT = Path(__file__).resolve().parent


class CharacterProfileTests(unittest.TestCase):
    def test_canonical_defaults(self):
        profile, output = build_options([], ROOT)
        self.assertEqual(profile, load_profile(ROOT / 'characters/canonical-female.json'))
        self.assertEqual(profile['female_target_strength'], 1.)
        self.assertEqual(profile['height_metres'], 1.67)
        self.assertEqual(output, ROOT / 'output/female-lab')
        profile['height_metres'] = 1.8
        self.assertEqual(load_profile(), DEFAULT_PROFILE)

    def test_variant_geometry_parameters(self):
        profile, output = build_options(['--profile', str(ROOT / 'characters/identity-variant.json'),
                                         '--output', str(ROOT / 'output/identity-variant')], ROOT)
        self.assertEqual(profile['female_target_strength'], .45)
        self.assertEqual(profile['height_metres'], 1.72)
        self.assertNotEqual(identity_digest(profile), identity_digest(DEFAULT_PROFILE))
        self.assertEqual(output.name, 'identity-variant')

    def test_strict_fields(self):
        for value in [None, [], 'code', {}, dict(DEFAULT_PROFILE, code='print(1)')]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_profile(value)
        for field in DEFAULT_PROFILE:
            value = dict(DEFAULT_PROFILE)
            del value[field]
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate_profile(value)

    def test_strict_values(self):
        cases = {
            'schema_version': [True, 1., 2, '1'],
            'id': ['', '../escape', 'Capital', 'a' * 65, 1, None],
            'female_target_strength': [True, '0.45', None, [], {}, -.01, 1.01, float('nan'), float('inf')],
            'height_metres': [False, '1.72', None, 0, 1.39, 2.01, float('-inf'), float('nan')],
        }
        for field, values in cases.items():
            for value in values:
                with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                    validate_profile(dict(DEFAULT_PROFILE, **{field: value}))

    def test_numeric_boundaries(self):
        for strength in [0, 1]:
            for height in [1.4, 2]:
                self.assertEqual(validate_profile(dict(DEFAULT_PROFILE, female_target_strength=strength,
                                                       height_metres=height))['height_metres'], height)

    def test_invalid_json(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / 'profile.json'
            for raw in ['{', '{"id":"a","id":"b"}', json.dumps(dict(DEFAULT_PROFILE, height_metres=float('nan')))]:
                path.write_text(raw, encoding='utf-8')
                with self.subTest(raw=raw), self.assertRaises(ValueError):
                    load_profile(path)
            with self.assertRaises(FileNotFoundError):
                load_profile(Path(temporary) / 'missing.json')

    def test_variant_output_isolation(self):
        args = ['--profile', str(ROOT / 'characters/identity-variant.json')]
        for extra in [[], ['--output', str(ROOT / 'output/female-lab')],
                      ['--output', str(ROOT / 'output/female-lab/nested')]]:
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                build_options(args + extra, ROOT)
        with self.assertRaises(ValueError):
            build_options(['--output', str(Path(__file__))], ROOT)

    def test_digest_stable_and_sensitive(self):
        self.assertEqual(identity_digest(DEFAULT_PROFILE), identity_digest(dict(reversed(list(DEFAULT_PROFILE.items())))))
        self.assertNotEqual(identity_digest(DEFAULT_PROFILE), identity_digest(dict(DEFAULT_PROFILE, height_metres=1.72)))

    def test_validation_precedes_scene_access(self):
        fake_mathutils = types.ModuleType('mathutils')
        fake_mathutils.Vector = object
        fake_gum = types.ModuleType('female_gum_fit')
        fake_gum.fit_lower_gum = object
        modules = {'bpy': types.ModuleType('bpy'), 'mathutils': fake_mathutils, 'female_gum_fit': fake_gum}
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / 'invalid.json'
            path.write_text('{"execute":"anything"}', encoding='utf-8')
            output = Path(temporary) / 'output'
            with patch.dict(sys.modules, modules), patch.object(sys, 'argv', ['blender', '--', '--profile', str(path), '--output', str(output)]):
                with self.assertRaises(ValueError):
                    runpy.run_path(str(ROOT / 'build_female_lab.py'))
            self.assertFalse(output.exists())


if __name__ == '__main__':
    unittest.main()
