import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

import numpy as np
from scipy.spatial.transform import Rotation

from kaggle_extract_motion import (
    ASSETS, BODY_ASSETS, PUBLIC_ASSETS, validate_assets, write_bvh,
    find_attached_assets, download_public_assets, valid_download,
)


class MotionExportTests(unittest.TestCase):
    def test_original_smplify_filename(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "SMPLX_NEUTRAL.npz").write_bytes(b"fixture")
            legacy = root / "basicModel_neutral_lbs_10_207_0_v1.0.0.pkl"
            legacy.write_bytes(b"fixture")
            found = find_attached_assets(root)
            self.assertEqual(found[BODY_ASSETS[1]], legacy.resolve())
            (root / "SMPL_NEUTRAL.pkl").write_bytes(b"duplicate")
            with self.assertRaisesRegex(ValueError, "Multiple copies"):
                find_attached_assets(root)

    def test_auto_discovery(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaisesRegex(ValueError, "account-download"):
                find_attached_assets(root)
            for name in BODY_ASSETS:
                target = root / "dataset" / Path(name).name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b"fixture")
            self.assertEqual(set(find_attached_assets(root)), set(BODY_ASSETS))
            (root / Path(BODY_ASSETS[0]).name).write_bytes(b"duplicate")
            with self.assertRaisesRegex(ValueError, "Multiple copies"):
                find_attached_assets(root)

    def test_download_selection_cache_and_corruption(self):
        calls = []
        entries = [SimpleNamespace(id=str(index), path=name) for index, name in enumerate(PUBLIC_ASSETS)]

        def download(**kwargs):
            calls.append(kwargs["id"])
            Path(kwargs["output"]).write_bytes(b"binary fixture" * 200)
            return kwargs["output"]

        fake = SimpleNamespace(download_folder=lambda *args, **kwargs: entries, download=download)
        with tempfile.TemporaryDirectory() as directory, patch.dict("sys.modules", {"gdown": fake}):
            root = Path(directory)
            download_public_assets(root, PUBLIC_ASSETS[:1])
            self.assertEqual(calls, ["0"])
            self.assertFalse((root / PUBLIC_ASSETS[1]).exists())
            download_public_assets(root, PUBLIC_ASSETS[:1])
            self.assertEqual(calls, ["0"])
            (root / PUBLIC_ASSETS[0]).write_bytes(b"corrupt")
            download_public_assets(root, PUBLIC_ASSETS[:1])
            self.assertEqual(calls, ["0", "0"])

    def test_download_errors_are_not_cached_as_success(self):
        name = PUBLIC_ASSETS[0]
        entries = [SimpleNamespace(id="fixture", path=name)]

        def html_download(**kwargs):
            Path(kwargs["output"]).write_bytes(b"<!doctype html>" + b"quota" * 300)
            return kwargs["output"]

        fake = SimpleNamespace(download_folder=lambda *args, **kwargs: entries, download=html_download)
        with tempfile.TemporaryDirectory() as directory, patch.dict("sys.modules", {"gdown": fake}):
            root = Path(directory)
            with self.assertRaisesRegex(RuntimeError, "Public checkpoint download failed"):
                download_public_assets(root, [name])
            self.assertFalse((root / name).exists())
            self.assertFalse(valid_download(root / name))
            fake.download_folder = lambda *args, **kwargs: None
            with self.assertRaisesRegex(RuntimeError, "listing is empty"):
                download_public_assets(root, [name])

    def test_assets_preflight(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaisesRegex(ValueError, "Missing checkpoint"):
                validate_assets(root)
            for name in ASSETS:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(b"fixture")
            validate_assets(root)

    def test_roundtrip_and_avatar_import(self):
        parents = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19]
        offsets = np.array([
            [0, 1, 0], [.1, 0, 0], [-.1, 0, 0], [0, .1, 0], [0, -.4, 0], [0, -.4, 0],
            [0, .1, 0], [0, -.4, 0], [0, -.4, 0], [0, .1, 0], [0, 0, .1], [0, 0, .1],
            [0, .15, 0], [.08, .05, 0], [-.08, .05, 0], [0, .15, 0], [.1, 0, 0], [-.1, 0, 0],
            [.25, 0, 0], [-.25, 0, 0], [.2, 0, 0], [-.2, 0, 0],
        ], dtype=float)
        rest = offsets.copy()
        for index in range(1, 22):
            rest[index] += rest[parents[index]]
        rotations = np.random.default_rng(27).normal(0, .2, (8, 22, 3))
        rotations[0] = 0
        rotations[1, 16] = [0, np.pi / 2, 0]
        translation = np.zeros((8, 3))
        translation[:, 0] = np.arange(8) / 100
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "motion.bvh"
            write_bvh(path, rest, parents, rotations, translation)
            expected = Path(directory) / "expected.json"
            expected.write_text(json.dumps({
                "quaternions": Rotation.from_rotvec(rotations.reshape(-1, 3)).as_quat().reshape(8, 22, 4).tolist(),
                "translation": translation.tolist(),
            }), encoding="utf-8")
            subprocess.run(["node", str(Path(__file__).with_name("check_gvhmr_export.mjs")),
                            str(path), str(expected)], check=True)
            with self.assertRaisesRegex(ValueError, "Non-finite"):
                rotations[0, 0, 0] = np.nan
                write_bvh(path, rest, parents, rotations, translation)


if __name__ == "__main__":
    unittest.main()
