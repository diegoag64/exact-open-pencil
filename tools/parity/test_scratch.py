import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from scratch import checkout, clean, MARK, workspace


class ScratchTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.base = workspace(self.root)
        for name in ("app", "engine", "tools", "llp", "evidence", "cases", "spike", ".parity/source"):
            (self.root / name).mkdir()
        for name in ("AGENTS.md", "README.md", ".gitignore", ".parity/source/pin"):
            (self.root / name).touch()

    def test_failure_and_concurrent_cleanup(self):
        with self.assertRaisesRegex(RuntimeError, "failed check"):
            with checkout(self.root) as (path, _):
                (path / ".parity/build").mkdir()
                self.assertEqual(clean(self.root), 0)
                self.assertTrue((path / ".parity/source/pin").exists())
                raise RuntimeError("failed check")
        self.assertFalse(path.exists())
        self.assertTrue((self.root / ".parity/source/pin").exists())

    def test_only_abandoned_owned_directories(self):
        target = self.root / ".parity/source"
        (self.base / "run-00000000").symlink_to(target)
        for i in range(1, 4):
            path = self.base / f"run-{i:08}"
            path.mkdir()
            if i == 2:
                (path / MARK).write_bytes(path.name.encode() + b"\xff")
            if i == 3:
                (path / MARK).write_text(path.name)
                (path / "source").symlink_to(target)
        with checkout(self.root):
            self.assertFalse(path.exists())
        self.assertEqual(len(list(self.base.iterdir())), 3)
        self.assertTrue((target / "pin").exists())

    def test_interrupted_removal_is_retried(self):
        with self.assertRaises(KeyboardInterrupt):
            with patch("scratch.shutil.rmtree", side_effect=KeyboardInterrupt):
                with checkout(self.root) as (path, _):
                    (path / ".parity/build").mkdir()
        self.assertEqual((path / MARK).read_text(), path.name)
        self.assertEqual(clean(self.root), 1)
        self.assertFalse(path.exists())

    def test_cleanup_warns_and_continues(self):
        path = self.base / "run-00000001"
        path.mkdir()
        (path / MARK).write_text(path.name)
        with patch("scratch.remove_run", side_effect=PermissionError), patch("sys.stderr") as errors:
            self.assertEqual(clean(self.root), 0)
            self.assertIn(str(path), str(errors.write.call_args_list))
        self.assertEqual(clean(self.root), 1)

    def test_unreadable_marker_does_not_block_checkout(self):
        path = self.base / "run-00000001"
        path.mkdir()
        marker = path / MARK
        marker.write_text(path.name)
        original = Path.lstat

        def denied(file):
            if file == marker:
                raise PermissionError("marker inaccessible")
            return original(file)

        with patch.object(Path, "lstat", denied), patch("sys.stderr") as errors:
            with checkout(self.root) as (other, _):
                self.assertTrue(other.is_dir())
            self.assertIn("marker inaccessible", str(errors.write.call_args_list))
        self.assertEqual(clean(self.root), 1)

    def test_redirected_scratch(self):
        self.base.rmdir()
        self.base.symlink_to(self.root)
        with self.assertRaises(ValueError):
            clean(self.root)
