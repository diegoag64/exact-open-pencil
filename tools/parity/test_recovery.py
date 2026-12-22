"""Exercise partial exports without fetching data or touching the prepared source."""
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import run

sys.path.insert(0, str(run.HERE.parent))
import fixtures

NAME = "tests/fixtures/gold-preview.fig"
REV = run.LEDGER["source"]
POINTER = f"""version https://git-lfs.github.com/spec/v1
oid sha256:{run.LEDGER["sha256"][NAME]}
size 550091
"""


class RecoveryTests(unittest.TestCase):
    def test_interrupted_download(self):
        payload = (run.SOURCE / NAME).read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "upstream"
            export = root / "export"
            export.mkdir()
            ready = export / ".reference-revision"
            ready.write_text(REV)
            path = export / NAME
            path.parent.mkdir(parents=True)
            path.write_text(POINTER)
            args = ["fixtures.py", str(source), "--repair", str(export), "--fetch", "--only", NAME]
            specs = [REV + ":" + NAME] + [REV + ":other" + str(i) for i in range(12)]
            with patch.object(sys, "argv", args), patch.object(fixtures, "git",
                    side_effect=[REV, "\n".join(specs), POINTER] * 2), patch.object(
                    fixtures.urllib.request, "urlopen", side_effect=[OSError("offline"), io.BytesIO(payload)]):
                self.assertEqual(fixtures.main(), 1)
                self.assertFalse(ready.exists())
                self.assertEqual(path.read_text(), POINTER)
                self.assertEqual(fixtures.main(), 0)
                self.assertEqual(ready.read_text().strip(), REV)
                self.assertEqual(path.read_bytes(), payload)
                self.assertFalse((export / ".reference-pending").exists())

    def test_prepare_rechecks_required_files(self):
        payload = (run.SOURCE / NAME).read_bytes()
        with tempfile.TemporaryDirectory() as tmp, patch.object(run, "SOURCE", Path(tmp)):
            (run.SOURCE / ".reference-revision").write_text(REV)
            path = run.SOURCE / NAME
            path.parent.mkdir(parents=True)
            for data in (None, POINTER.encode(), b"corrupt"):
                with self.subTest(data=data), patch.object(run.subprocess, "run") as repair:
                    path.unlink(missing_ok=True)
                    if data is not None:
                        path.write_bytes(data)
                    with self.assertRaises((FileNotFoundError, ValueError)):
                        run.prepare_source()
                    self.assertIn("--repair", repair.call_args.args[0])
                    self.assertIn(NAME, repair.call_args.args[0])
                    repair.side_effect = lambda *a, **kw: path.write_bytes(payload)
                    run.prepare_source()
                    run.prepare_source()
                    self.assertEqual(repair.call_count, 2)


if __name__ == "__main__":
    unittest.main()
