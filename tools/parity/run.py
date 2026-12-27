"""Capture OpenPencil in fresh Bun processes and compare read-only projections."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile, BadZipFile

from schema import validate

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = ROOT / ".parity"
SOURCE = WORK / "source"
LEDGER = json.loads((HERE / "ledger.json").read_text())
BASE = ROOT / "evidence/parity.json"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_asset(path, expected):
    if not path.is_file():
        raise FileNotFoundError(f"missing asset {path.name}")
    data = path.read_bytes()
    if data.startswith(b"version https://git-lfs.github.com/spec/v1"):
        raise FileNotFoundError(f"LFS pointer for {path.name}")
    if digest(data) != expected:
        raise ValueError(f"wrong digest for {path.name}")


def pinned_bun():
    local = WORK / "runtime/node_modules/@oven/bun-darwin-aarch64/bin/bun"
    bun = os.environ.get("BUN") or (str(local) if local.exists() else "bun")
    if subprocess.check_output([bun, "--version"], text=True).strip() != LEDGER["bun"]:
        raise ValueError("expected Bun " + LEDGER["bun"])
    return bun


def prepare_source():
    fixtures = sorted({r["fixture"] for r in LEDGER["tests"] if r["mode"] == "replay"})

    def validate_source():
        check_revision()
        for name in fixtures:
            check_asset(SOURCE / name, LEDGER["sha256"][name])

    if SOURCE.exists():
        try:
            validate_source()
            return
        except (FileNotFoundError, ValueError):
            # The fixture tool only repairs a recognized export of the pinned revision.
            pass
    args = [sys.executable, ROOT / "tools/fixtures.py", ROOT.parent / "open-pencil",
            "--repair" if SOURCE.exists() else "--export", SOURCE, "--fetch"]
    for name in fixtures:
        args.extend(["--only", name])
    subprocess.run(args, check=True)
    validate_source()


def prepare():
    bun = Path(shutil.which(pinned_bun())).resolve()
    WORK.mkdir(exist_ok=True)
    prepare_source()
    env = dict(os.environ, PATH=str(bun.parent) + os.pathsep + os.environ["PATH"])
    for args in (["install", "--ignore-scripts", "--frozen-lockfile"],
                 ["run", "build:packages", "@open-pencil/core", "@open-pencil/comark", "@open-pencil/collab"]):
        subprocess.run([bun, *args], cwd=SOURCE, env=env, check=True)
    runtime()


def check_revision():
    if (SOURCE / ".reference-revision").read_text().strip() != LEDGER["source"]:
        raise ValueError("source revision mismatch")


def runtime():
    bun = pinned_bun()
    check_revision()
    for path, expected in LEDGER["sha256"].items():
        if not path.startswith("tests/"):
            check_asset(SOURCE / path, expected)
    return bun


def provenance(row, trace):
    return {"case": row["id"], "trace": digest(trace), "source": LEDGER["source"],
            "bun": LEDGER["bun"], "fixture": row["fixture"],
            "sha256": LEDGER["sha256"][row["fixture"]]}


def capture(row, folder):
    trace = (ROOT / "cases" / (row["id"] + ".json")).read_bytes()
    validate(json.loads(trace), row["fixture"])
    inputs = provenance(row, trace)
    check_asset(SOURCE / row["fixture"], inputs["sha256"])
    bun = runtime()
    folder.mkdir()
    subprocess.run([bun, "-e", (HERE / "replay.mjs").read_text()], cwd=SOURCE,
                   env=dict(os.environ, TRACE=trace.decode(), CAPTURE=str(folder.resolve()), TZ="UTC",
                            LANG="en_US.UTF-8"), check=True, timeout=90)
    (folder / "provenance.json").write_text(json.dumps(inputs, indent=2) + "\n")


def projection(row, folder):
    trace = (ROOT / "cases" / (row["id"] + ".json")).read_bytes()
    validate(json.loads(trace), row["fixture"])
    inputs = json.loads((folder / "provenance.json").read_text())
    stale = list(differences(provenance(row, trace), inputs))
    if stale:
        raise ValueError(f"stale capture {row['id']} ({', '.join(stale)})")
    graph = json.loads((folder / "graph.json").read_text())
    members = {}
    with ZipFile(folder / "copy.fig") as archive:
        for info in archive.infolist():
            if info.filename in members:
                raise ValueError("duplicate archive member " + info.filename)
            members[info.filename] = digest(archive.read(info))
    if not {"canvas.fig", "meta.json"} <= members.keys():
        raise ValueError("incomplete FIG archive")
    result = {"provenance": inputs, "graph": graph, "archive": members}
    pixels = folder / "layer.rgba"
    steps = json.loads(trace)["steps"]
    if any(s.get("format") == "rgba" for s in steps) and not pixels.exists():
        raise FileNotFoundError("missing layer.rgba")
    if pixels.exists():
        rgba = pixels.read_bytes()
        view, = [s for s in steps if s["op"] == "viewport"]
        if len(rgba) != view["width"] * view["height"] * 4:
            raise ValueError("RGBA length differs from viewport")
        result["rgba"] = digest(rgba)
    return result


def check_audit(summary):
    audit = json.loads((ROOT / "evidence/reference.json").read_text())
    reopened = summary["file.edit-copy"]["graph"]["reopened"]
    if (reopened["layer"] != audit["actual"] or reopened["nodes"] != audit["reopenedNodes"]
            or reopened["children"] != audit["before"]["children"] + [audit["actual"]["id"]]):
        raise ValueError("baseline contradicts the audited rectangle")
    rename = summary["file.schema-rename"]["graph"]
    if (rename["before"]["schemaBytes"] != audit["schema"]["beforeBytes"]
            or rename["reopened"]["schemaBytes"] != audit["schema"]["editedBytes"]):
        raise ValueError("baseline contradicts the audited schema")


def differences(expected, actual, prefix=""):
    if isinstance(expected, dict) and isinstance(actual, dict):
        for key in sorted(expected.keys() | actual.keys()):
            name = f"{prefix}.{key}" if prefix else key
            if key not in expected or key not in actual:
                yield name
            else:
                yield from differences(expected[key], actual[key], name)
    elif type(expected) != type(actual) or expected != actual:
        yield prefix


def controls(row, original, expected, work):
    # Mutate actual artifacts and read them back through the same projection as compare.
    for kind, field in [("move", "graph.reopened.layer.x"), ("order", "graph.reopened.children"),
                        ("color", "rgba"), ("drop", "archive.opaque.bin")]:
        copy = work / kind
        shutil.copytree(original, copy)
        reference = expected
        if kind in ("move", "order"):
            path = copy / "graph.json"
            graph = json.loads(path.read_text())
            if kind == "move":
                graph["reopened"]["layer"]["x"] += 1
            else:
                graph["reopened"]["children"].reverse()
            path.write_text(json.dumps(graph))
        elif kind == "color":
            with (copy / "layer.rgba").open("r+b") as pixels:
                red = pixels.read(1)[0]
                pixels.seek(0)
                pixels.write(bytes([red ^ 1]))
        else:
            with ZipFile(copy / "copy.fig", "a") as z:
                z.writestr("opaque.bin", b"retained extension")
            reference = projection(row, copy)
            shutil.copyfile(original / "copy.fig", copy / "copy.fig")
        found = list(differences(reference, projection(row, copy)))
        if found != [field]:
            raise ValueError(f"{kind} control expected {field}, got {found}")
        print("detected", field)
    pointer = work / "font.ttf"
    pointer.write_text("version https://git-lfs.github.com/spec/v1\n")
    try:
        check_asset(pointer, LEDGER["sha256"]["tests/fixtures/fonts/SmallCapsTest.ttf"])
    except FileNotFoundError:
        print("detected font pointer")
    else:
        raise ValueError("pointer passed preflight")


def backlog():
    names = subprocess.check_output(["git", "-C", ROOT.parent / "open-pencil", "ls-tree",
                                     "-r", "--name-only", LEDGER["source"]], text=True).splitlines()
    selected = {r["selector"].split("::")[0] for r in LEDGER["tests"]}
    files = [f for f in names if f.endswith((".test.ts", ".spec.ts")) and f not in selected]
    print(json.dumps({"source": LEDGER["source"], "unmapped": files}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["prepare", "verify", "capture", "compare", "backlog"])
    parser.add_argument("directory", nargs="?", type=Path)
    parser.add_argument("--case", action="append", dest="cases")
    args = parser.parse_args()
    if args.mode == "prepare":
        prepare()
        return 0
    if args.mode == "backlog":
        backlog()
        return 0
    if (args.mode in ("capture", "compare")) != bool(args.directory):
        parser.error("only capture and compare require a directory")
    counts = dict(executed=0, skipped=0, mismatched=0, blocked=0, failed=0)
    rows = {r["id"]: r for r in LEDGER["tests"]}
    chosen = args.cases or list(rows)
    required_blocked = False
    try:
        if len(rows) != len(LEDGER["tests"]):
            raise ValueError("duplicate ledger ID")
        if set(chosen) - rows.keys() or len(set(chosen)) != len(chosen):
            raise ValueError("unknown or duplicate case")
        if args.mode == "capture":
            args.directory.mkdir()
            expected = {}
        else:
            expected = json.loads(BASE.read_text())
            check_audit(expected)
            if {key for key, row in rows.items() if row["mode"] == "replay"} != expected.keys():
                raise ValueError("baseline and replay ledger disagree")
        WORK.mkdir(exist_ok=True)
        for key in chosen:
            row = rows[key]
            try:
                if args.mode != "compare" and row["mode"] != "replay" and "fixture" in row:
                    name = row["fixture"]
                    check_asset(SOURCE / name, LEDGER["sha256"][name])
                if row["mode"] != "replay":
                    counts["skipped"] += 1
                    print("skipped", key, row["mode"])
                    continue
                with tempfile.TemporaryDirectory(dir=WORK) as tmp:
                    work = Path(tmp)
                    folder = (args.directory or work) / key
                    if args.mode != "compare":
                        capture(row, folder)
                    actual = projection(row, folder)
                    counts["executed"] += 1
                    if args.mode == "capture":
                        expected[key] = actual
                        continue
                    diff = list(differences(expected[key], actual))
                    if args.mode == "verify":
                        capture(row, work / "repeat")
                        diff.extend(differences(actual, projection(row, work / "repeat")))
                        if key == "file.edit-copy":
                            controls(row, folder, actual, work)
                    if diff:
                        print("mismatch", key, sorted(set(diff)))
                        counts["mismatched"] += 1
                    else:
                        print("matched", key)
            except FileNotFoundError as error:
                counts["blocked"] += 1
                required_blocked |= row["mode"] == "replay" or bool(args.cases)
                print("blocked", key, error)
        if args.mode == "capture":
            (args.directory / "summary.json").write_text(json.dumps(expected, indent=2, sort_keys=True)+"\n")
    except (OSError, ValueError, KeyError, BadZipFile, subprocess.SubprocessError) as error:
        counts["failed"] += 1
        print("failed", error if not isinstance(error, subprocess.CalledProcessError) else f"adapter exit {error.returncode}", file=sys.stderr)
    print(json.dumps(counts))
    return int(not counts["executed"] or counts["failed"] or counts["mismatched"]
               or required_blocked)


if __name__ == "__main__":
    sys.exit(main())
