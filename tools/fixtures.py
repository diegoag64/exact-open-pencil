"""Check the reference corpus, optionally hydrating a disposable export."""
import argparse
import hashlib
from http.client import IncompleteRead
from pathlib import Path
import re
import subprocess
import tempfile
import urllib.request

REV = "e76454ceba1fbba3806c263e2c212b8e3ec929c7"


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, *args]).decode()


def matches(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest() == digest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="OpenPencil Git checkout")
    destination = parser.add_mutually_exclusive_group()
    destination.add_argument("--export", type=Path, help="new directory for a clean source snapshot")
    destination.add_argument("--repair", type=Path, help="retry fixtures in a pinned disposable export")
    parser.add_argument("--fetch", action="store_true", help="fetch missing LFS objects into export")
    parser.add_argument("--only", action="append", help="specific pinned fixture path (repeatable)")
    args = parser.parse_args()
    output = args.export or args.repair
    if args.fetch and not output:
        parser.error("--fetch requires --export or --repair")
    source = args.reference.resolve()
    if git(source, "rev-parse", "HEAD").strip() != REV:
        parser.error("reference HEAD differs from " + REV)
    root = output.resolve() if output else source
    paths = git(source, "grep", "-Il", "^version https://git-lfs.github.com/spec/v1",
                REV, "--", "tests/fixtures").splitlines()
    if len(paths) != 13:
        parser.error("expected 13 pinned LFS objects")
    if args.only:
        names = {spec.split(":", 1)[1] for spec in paths}
        if not set(args.only) <= names:
            parser.error("unknown fixture")
        paths = [spec for spec in paths if spec.split(":", 1)[1] in args.only]
    pending = root / ".reference-pending"
    ready = root / ".reference-revision"
    if args.export:
        root.mkdir()
        with tempfile.TemporaryDirectory() as tmp:
            archive = str(Path(tmp) / "source.tar")
            git(source, "archive", "--output=" + archive, REV)
            subprocess.run(["tar", "-xf", archive, "-C", root], check=True)
        pending.write_text(REV + "\n")
    elif args.repair:
        marker = ready if ready.exists() else pending
        if (root == source or marker.is_symlink() or not marker.is_file()
                or marker.read_text().strip() != REV):
            parser.error("repair requires a disposable export of " + REV)
        if marker == ready:
            ready.replace(pending)
    failed = 0
    for spec in paths:
        name = spec.split(":", 1)[1]
        pointer = git(source, "show", spec)
        digest, length = re.search(r'oid sha256:([0-9a-f]{64})\nsize (\d+)', pointer).groups()
        size = int(length)
        path = root / name
        if output and path.resolve() != path:
            parser.error("refusing to repair a symlinked fixture")
        data = None
        valid = matches(path, size, digest)
        if not valid and output and matches(source / name, size, digest):
            data = (source / name).read_bytes()
        elif args.fetch and not valid:
            url = f"https://media.githubusercontent.com/media/open-pencil/open-pencil/{REV}/{name}"
            try:
                with urllib.request.urlopen(url, timeout=90) as remote:
                    data = remote.read(size + 1)
            except (OSError, IncompleteRead) as exc:
                print(name, exc)
        if data is not None and len(data) == size and hashlib.sha256(data).hexdigest() == digest:
            path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
                staged = Path(tmp) / "fixture"
                staged.write_bytes(data)
                staged.replace(path)
        ok = valid or matches(path, size, digest)
        print("ok" if ok else "missing or mismatched", name, size, flush=True)
        failed += int(not ok)
    if output and not failed:
        pending.replace(ready)
    return int(failed > 0)


if __name__ == "__main__":
    raise SystemExit(main())
