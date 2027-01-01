"""Check the port record and show the next plans. Never execute commands from prose."""
import argparse
from collections import Counter, namedtuple
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
import re
import subprocess
import sys
from xml.sax.saxutils import escape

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
                 ROOT / "AGENTS.md", ROOT / "llp/AGENTS.md", ROOT / "evidence/README.md",
                 ROOT / "tools/guide.md"]:
        for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
            if path == ROOT / "README.md" and target == "evidence/port-status.svg":
                continue  # Checked after optional regeneration.
            if "://" not in target:
                require((path.parent / target.split("#")[0]).exists(), f"{path} → {target}")
    return docs


def check_plans(docs):
    plans = {i for i, (_, h, _) in docs.items() if h["Type"] == "Plan"}
    rows = re.findall(rf"^\| \[({ID})\]\(([^)]+)\) \| [^|]+ \| ([^|]+) \|$",
                      docs["0000"][2], re.M)
    require(Counter(i for i, _, _ in rows) == Counter(docs.keys()), "Map mismatch")
    edges, states, properties = {}, {}, {}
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
        properties[i] = Counter()
        for row in table[2:]:
            cells = [c.strip() for c in row.strip("|").split("|")]
            require(len(cells) == 4, f"Malformed property {row}")
            key, rule, command, result = cells
            require(key not in ids and re.fullmatch(rf"`{re.escape(i)}/[a-z0-9-]+`", key)
                    and rule and result in {"holds", "fails", "unmeasured"}, row)
            ids.add(key)
            properties[i][result] += 1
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
    return properties


Area = namedtuple("Area", "number name passed total links status")

AREAS = {
    "0100": "Baseline", "0101": "Host spike", "0102": "Sessions", "0103": "Web FIG",
    "0104": "Native engine", "0200": "FIG archives", "0201": "Workspace", "0202": "Storage",
    "0203": "Viewport", "0204": "Authoring", "0205": "Paint", "0206": "Text",
    "0207": "Layout", "0208": "Vectors", "0209": "Clipboard",
    "0300": "Variables", "0301": "Components", "0302": "Boards + specs", "0303": "Motion",
    "0304": "Formats", "0305": "Exports", "0306": "Review", "0400": "Automation",
    "0401": "Agents", "0402": "Rooms", "0404": "Diagnostics",
    "0500": "Desktop", "0501": "Performance", "0502": "Release",
}


def rectangles(items, x, y, width, height):
    """Bisect along the long side, keeping a minimum weight for readable labels."""
    if len(items) == 1:
        yield items[0], x, y, width, height
        return
    weights = [max(50, item.links) for item in items]
    total = sum(weights)
    split = min(range(1, len(items)), key=lambda i: abs(total - 2 * sum(weights[:i])))
    fraction = sum(weights[:split]) / total
    if width >= height and (width >= 260 or height < 110):
        cut = round(width * fraction)
        yield from rectangles(items[:split], x, y, cut, height)
        yield from rectangles(items[split:], x + cut, y, width - cut, height)
    else:
        cut = round(height * fraction)
        yield from rectangles(items[:split], x, y, width, cut)
        yield from rectangles(items[split:], x, y + cut, width, height - cut)


def status_map(docs, properties):
    plans = []
    for number, (path, info, body) in docs.items():
        if info["Type"] != "Plan" or info["Status"] == "Deferred":
            continue
        results = properties[number]
        proof = body.partition("\n## Proof\n")[2].partition("\n## ")[0]
        links = set(re.findall(r"\]\((\.\./evidence/[^)]+)\)", proof))
        name = AREAS.get(number, path.name.split("-", 1)[1].split(".")[0].replace("-", " ").title())
        plans.append(Area(number, name, results["holds"], sum(results.values()), len(links),
                          info["Status"]))

    def score(items):
        passed = sum(item.passed for item in items)
        total = sum(item.total for item in items)
        return f"{passed / total:.2%} ({passed}/{total})" if total else "—"

    svg = [
        '<title>OpenPencil port status by verified plan properties</title>',
        '<rect width="100%" height="100%" fill="#0e1117"/>',
        '<path stroke="#30363d" stroke-width="2" d="M25 113H1701"/>',
        '<defs>',
    ]
    for pitch in (3, 5, 7, 16):
        svg.append(f'<pattern id="grid{pitch}" width="{pitch}" height="{pitch}" '
                   f'patternUnits="userSpaceOnUse"><path d="M0 {pitch}V0H{pitch}" '
                   f'fill="none" stroke="#0e1117" stroke-width="2"/></pattern>')
    svg.append('</defs>')

    def label(x, y, value, size=27, style=""):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" {style}>{escape(value)}</text>')

    label(25, 85, "Status", 48, 'font-weight="700"')
    badges = [
        (25, 160, 104, "properties*", score(plans).split()[0], "#dfb317"),
        (297, 230, 146, "plans complete", f"{sum(p.status == 'Complete' for p in plans)}/{len(plans)}", "#6dc643"),
        (682, 258, 146, "properties verified", f"{sum(p.passed for p in plans)}/{sum(p.total for p in plans)}", "#6dc643"),
        (1094, 314, 244, "linked evidence", f"{sum(p.links for p in plans):,} references", "#497ee8"),
    ]
    for x, left, right, title, value, color in badges:
        for start, width, text, fill in ((x, left, title, "#555"), (x + left, right, value, color)):
            svg.append(f'<rect x="{start}" y="146" width="{width}" height="40" fill="{fill}"/>')
            label(start + width // 2, 174, text, 23, 'text-anchor="middle" font-weight="600"')

    def tile(item, x, y, width, height, pitch):
        width -= 4
        height -= 4
        svg.append(f'<g transform="translate({x + 2} {y + 2})">')
        svg.append(f'<title>{escape(item.name)} · {item.status} · {score([item])} · {item.links} links</title>')
        svg.append(f'<rect width="{width}" height="{height}" fill="#72767e"/>')
        green = round(height * item.passed / item.total)
        svg.append(f'<rect width="{width}" height="{green}" fill="#509c4c"/>')
        svg.append(f'<rect width="{width}" height="{height}" fill="url(#grid{pitch})"/>')
        style = ('paint-order="stroke" stroke="#0e1117" stroke-width="4" '
                 'stroke-linejoin="round" font-weight="600"')
        if len(item.name) * 12 > width - 14:
            style += f' textLength="{width - 14}" lengthAdjust="spacingAndGlyphs"'
        label(7, 25, item.name, 20, style)
        svg.append('</g>')

    label(32, 265, f"Verified properties*: {score(plans)}")
    for x, title, prefixes, pitch in [(25, "Local editor", ("02",), 3),
                                      (871, "Design systems & integrations", ("03", "04"), 7)]:
        items = [p for p in plans if p.number.startswith(prefixes)]
        label(x + 7, 315, f"{title}: {score(items)}")
        items.sort(key=lambda p: -p.links)
        for item, left, top, width, height in rectangles(items, x, 330, 830, 470):
            tile(item, left, top, width, height, pitch if width > 240 else 5)

    other = [p for p in plans if not p.number.startswith(("02", "03", "04"))]
    label(32, 852, f"Foundations & distribution: {score(other)}")
    for i, item in enumerate(other):
        row, col = divmod(i, 8)
        tile(item, 25 + col * 209, 867 + row * 54, 209, 54, 16)
    height = 890 + 54 * ((len(other) + 7) // 8)
    svg.insert(0, f'<svg xmlns="http://www.w3.org/2000/svg" width="1720" height="{height}" '
                  f'viewBox="0 0 1720 {height}" font-family="Arial, sans-serif" fill="#f0f6fc">')
    return "\n".join([*svg, "</svg>", ""])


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
    parser.add_argument("--update-status", action="store_true", help="refresh the README progress map")
    args = parser.parse_args()
    record = documents()
    properties = check_plans(record)
    if args.source:
        source_check(args.source, record)
    graphic = ROOT / "evidence/port-status.svg"
    require(re.search(r"!\[[^\]]+\]\(evidence/port-status\.svg\)", (ROOT / "README.md").read_text()),
            "Embed the port progress map in README.md")
    expected = status_map(record, properties)
    if args.update_status:
        graphic.write_text(expected)
    require(graphic.is_file() and graphic.read_text() == expected,
            "Refresh the README map with python3 tools/record.py --update-status")
