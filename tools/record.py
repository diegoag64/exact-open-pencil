"""Check the port record and show the next plans. Never execute commands from prose."""
import argparse
from collections import Counter
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ID = r"[0-9]{4}(?:\.[0-9]{3})*"
PIN = "e76454ceba1fbba3806c263e2c212b8e3ec929c7"


def require(ok, message):
    if not ok:
        sys.exit(message)


def documents():
    docs = {}
    for path in sorted((ROOT / "llp").glob("*.md")):
        if path.name == "AGENTS.md":
            continue
        match = re.fullmatch(rf"({ID})-[a-z0-9-]+\.(\w+)\.md", path.name)
        require(match, f"Bad name {path}")
        number, kind = match.groups()
        body = path.read_text()
        require(number not in docs and body.startswith(f"# LLP {number}: "), path)
        header = body.split("\n## ", 1)[0]
        fields = re.findall(r"^\*\*([A-Za-z ]+):\*\* (.+)$", header, re.M)
        info = dict(fields)
        require(len(info) == len(fields) and info.get("Status") and
                info.get("Type", "").lower() == kind, f"Bad header {path}")
        for target in re.findall(r"`([^`]+)`", info.get("Governs", "")):
            require((ROOT / target).exists(), f"{number} governs missing {target}")
        docs[number] = (path, info, body)
    for path in [*(p for p, _, _ in docs.values()), ROOT / "README.md",
                 ROOT / "AGENTS.md", ROOT / "llp/AGENTS.md", ROOT / "evidence/README.md"]:
        for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
            if "://" not in target:
                require((path.parent / target.split("#")[0]).exists(), f"{path} → {target}")
    return docs


def check_plans(docs):
    plans = {i for i, (_, h, _) in docs.items() if h["Type"] == "Plan"}
    rows = re.findall(rf"^\| \[({ID})\]\(([^)]+)\) \| [^|]+ \| ([^|]+) \|$",
                      docs["0000"][2], re.M)
    require(Counter(i for i, _, _ in rows) == Counter(docs.keys()), "Map mismatch")
    edges, states = {}, {}
    for i, name, deps in rows:
        path, info, body = docs[i]
        require(name == path.name, f"Wrong link for {i}")
        related = set(re.findall(rf"LLP ({ID})", info.get("Related", "")))
        require(related <= docs.keys(), f"Unknown relation in {i}")
        if i not in plans:
            continue
        edges[i] = related & plans
        listed = set() if deps == "Start" else set(deps.split(", "))
        require(listed == edges[i], f"Reconcile {i} prerequisites with map")
        states[i] = info["Status"]
        require(states[i] in {"Planned", "Active", "Blocked", "Complete", "Deferred"},
                f"Bad status {i}")
        require(re.findall(r"`([^`]+)`", info.get("Source", "")), f"Missing source {i}")
        require(body.split("\n## ", 1)[-1].startswith("Properties\n"), f"No properties {i}")
        table = body.split("## Properties\n", 1)[1].split("\n## ", 1)[0].strip().splitlines()
        require(table[:2] == ["| Id | Statement | Check | Status |", "|---|---|---|---|"]
                and len(table) > 2, f"Bad table {i}")
        ids = set()
        for row in table[2:]:
            cells = [c.strip() for c in row.strip("|").split("|")]
            require(len(cells) == 4, f"Malformed property {row}")
            key, rule, command, result = cells
            require(key not in ids and re.fullmatch(rf"`{re.escape(i)}/[a-z0-9-]+`", key)
                    and rule and result in {"holds", "fails", "unmeasured"}, row)
            ids.add(key)
            require(re.fullmatch(r"`[^`]+`(?:, `[^`]+`)*", command) or
                    (command == "—" and result == "unmeasured"), f"Missing check {row}")
            if states[i] == "Complete":
                require(result == "holds" and "## Proof\n" in body and info.get("Governs"),
                        f"Missing implementation proof {i}")
    try:
        order = list(TopologicalSorter(edges).static_order())
    except CycleError as exc:
        sys.exit(str(exc))
    require("0502" in plans, "Missing release gate")
    covered = {"0502"}
    for i in reversed(order):
        if i in covered:
            covered.update(edges[i])
    deferred = {i for i in plans if states[i] == "Deferred"}
    require(not covered & deferred, f"Release depends on deferred plans {covered & deferred}")
    require(covered | deferred == plans, f"Outside the release gate {plans - covered - deferred}")
    ready = []
    for i in sorted(covered):
        waiting = [n for n in edges[i] if states[n] != "Complete"]
        require(not waiting or states[i] != "Complete", f"{i} still needs {waiting}")
        if states[i] in {"Active", "Blocked"} or (not waiting and states[i] == "Planned"):
            ready.append((states[i] if states[i] != "Planned" else "Ready", docs[i][0].name))
    print(f"{len(docs)} LLPs, {len(covered)} initial plans, "
          f"{sum(s == 'Complete' for s in states.values())} complete")
    for i in sorted(deferred):
        print("Deferred", docs[i][0].name)
    for label, path in ready:
        print(label, path)


def group(path):
    parts = path.split("/")
    if parts[0] in {"packages", "tests"}:
        return "/".join(parts[:2])
    if parts[0] in {"src", "desktop", "crates", "vite", "tools", "packaging", "skills"}:
        return parts[0]
    return "other"


def source_check(repo, docs):
    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args], text=True)
    require(git("rev-parse", "HEAD").strip() == PIN, f"Expected {PIN}")
    files = git("ls-tree", "-r", "--name-only", PIN).splitlines()
    paths = set(files)
    paths.update(str(p) for f in files for p in Path(f).parents)
    for i, (_, info, _) in docs.items():
        if info["Type"] == "Plan":
            for anchor in re.findall(r"`([^`]+)`", info["Source"]):
                require(anchor in paths, f"Missing reference path {anchor} in {i}")
    counts = Counter(group(f) for f in files)
    tests = Counter(group(f) for f in files if f.endswith((".test.ts", ".spec.ts")))
    rows = re.findall(r"^\| `([^`]+)` \| (\d+) \| (\d+) \| ([\d. ]+) \|", docs["0005"][2], re.M)
    require(Counter(k for k, *_ in rows) == Counter(counts.keys()), "Census groups changed")
    for key, total, test, owners in rows:
        require((int(total), int(test)) == (counts[key], tests[key]), f"Wrong count {key}")
        for owner in owners.split():
            require(owner in docs and docs[owner][1]["Type"] == "Plan", f"Bad owner {owner}")
    print(f"{len(files)} tracked source files, {sum(tests.values())} test/spec files, {len(rows)} groups")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="pinned OpenPencil checkout")
    args = parser.parse_args()
    record = documents()
    check_plans(record)
    if args.source:
        source_check(args.source, record)
