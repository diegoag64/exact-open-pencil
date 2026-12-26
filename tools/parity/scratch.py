"""Run an LLP check in an automatically reclaimed copy on macOS or Linux."""
import argparse
from contextlib import contextmanager, ExitStack
import fcntl
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
MARK = ".port-scratch-v1"


def workspace(root):
    base = root / ".parity"
    for path in (base, base / "scratch"):
        path.mkdir(exist_ok=True)
        if path.is_symlink():
            raise ValueError(f"Refusing redirected scratch storage: {path}")
    return base / "scratch"


def remove_run(path):
    # An interrupted removal must leave the ownership proof in place
    # until the last potentially large payload is gone.
    for child in path.iterdir():
        if child.name == MARK:
            continue
        if not child.is_symlink() and child.is_dir():
            shutil.rmtree(child)
        else:
            child.unlink()
    (path / MARK).unlink()
    path.rmdir()


def clean(root):
    removed = 0
    for path in workspace(root).iterdir():
        try:
            if not re.fullmatch(r"run-[a-z0-9_]{8}", path.name) or path.is_symlink() or not path.is_dir():
                continue
            marker = path / MARK
            if marker.is_symlink() or not marker.is_file():
                continue
            with marker.open("rb") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if lock.read(len(path.name) + 1) == path.name.encode("ascii") and path.exists():
                    remove_run(path)
                    removed += 1
        except (FileNotFoundError, BlockingIOError):
            continue  # Already removed or still in use.
        except OSError as error:
            print(f"Could not reclaim {path}: {error}", file=sys.stderr)
    return removed


@contextmanager
def checkout(root):
    clean(root)
    # Keep the lock until the last file is gone, including on exceptions.
    with ExitStack() as stack:
        path = Path(tempfile.mkdtemp(prefix="run-", dir=workspace(root)))
        lock = stack.enter_context((path / MARK).open("x"))
        stack.callback(remove_run, path)
        fcntl.flock(lock, fcntl.LOCK_EX)
        lock.write(path.name)
        lock.flush()
        for name in ("app", "engine", "tools", "llp", "evidence", "cases", "spike"):
            shutil.copytree(root / name, path / name, symlinks=True,
                            ignore=shutil.ignore_patterns("__pycache__"))
        for name in ("AGENTS.md", "README.md", ".gitignore"):
            shutil.copy2(root / name, path / name)
        work = path / ".parity"
        work.mkdir()
        for name in ("source", "runtime"):
            (work / name).symlink_to(root / ".parity" / name, target_is_directory=True)
        yield path, lock.fileno()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["run", "clean"])
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.action == "clean" and not args.command:
        print("Removed inactive scratch runs:", clean(ROOT))
        return 0
    if args.action != "run" or not args.command:
        parser.error("use clean or run COMMAND [ARGS...]")
    with checkout(ROOT) as (path, fd):
        print("Disposable checkout", path, flush=True)
        return subprocess.run(args.command, cwd=path, pass_fds=(fd,),
                              env=dict(os.environ, PORT_ROOT=str(ROOT))).returncode


if __name__ == "__main__":
    raise SystemExit(main())
