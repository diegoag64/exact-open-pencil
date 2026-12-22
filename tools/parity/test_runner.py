"""Exercise CLI failure exits without regenerating the reference."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

RUN = Path(__file__).with_name("run.py")
BASE = RUN.parents[2] / "evidence/parity.json"


class RunnerTests(unittest.TestCase):
    def cli(self, *args, code):
        result = subprocess.run([sys.executable, RUN, *args], capture_output=True, text=True)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return json.loads(result.stdout.splitlines()[-1])

    def test_selection(self):
        self.assertEqual(self.cli("verify", "--case", "missing", code=1)["failed"], 1)
        self.assertEqual(self.cli("verify", "--case", "pointer.cancel", code=1)["executed"], 0)

    def test_stale_capture(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "capture"
            select = ["--case", "file.edit-copy"]
            self.cli("capture", out, *select, code=0)
            path = out / "file.edit-copy/provenance.json"
            inputs = json.loads(path.read_text())
            for field in ("trace", "source", "bun", "fixture", "sha256"):
                with self.subTest(field=field):
                    path.write_text(json.dumps({**inputs, field: "stale"}))
                    self.assertEqual(self.cli("compare", out, *select, code=1)["failed"], 1)
            path.unlink()
            self.assertEqual(self.cli("compare", out, *select, code=1)["blocked"], 1)

    def test_read_only_comparison(self):
        original = BASE.read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "capture"
            select = ["--case", "file.edit-copy"]
            self.assertEqual(self.cli("compare", out, *select, code=1)["blocked"], 1)
            self.cli("capture", out, *select, code=0)
            self.cli("compare", out, *select, code=0)
            graph = out / "file.edit-copy/graph.json"
            data = json.loads(graph.read_text())
            data["reopened"]["layer"]["x"] += 1
            graph.write_text(json.dumps(data))
            self.assertEqual(self.cli("compare", out, *select, code=1)["mismatched"], 1)
            self.assertEqual(json.loads(graph.read_text()), data)
            self.cli("capture", out, *select, code=1)
        self.assertEqual(original, BASE.read_bytes())


if __name__ == "__main__":
    unittest.main()
