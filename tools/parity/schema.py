"""Portable replay v1. Each step has exactly the fields listed for its variant."""
import math

FIELDS = {
    "open": {"file": str},
    "snapshot": {"name": str},
    "viewport": {"width": int, "height": int, "scale": int},
    "export": {"format": str},
    "rectangle": {"name": str, "x": int, "y": int, "width": int, "height": int, "rgba": list},
    "move": {"dx": int, "dy": int},
    "rename": {"name": str},
}


def validate(trace, fixture):
    if set(trace) != {"session", "steps"} or type(trace["session"]) != int:
        raise ValueError("expected a seeded trace")
    steps = trace["steps"]
    if not isinstance(steps, list) or not steps or steps[0] != {"op": "open", "file": fixture}:
        raise ValueError("first step must open the pinned fixture")
    seen = set()
    for i, step in enumerate(steps):
        op = step["op"]
        action = op == "action"
        key = step["kind"] if action else op
        fields = FIELDS[key]
        if action != (key in ("rectangle", "move", "rename")):
            raise ValueError(f"invalid action at step {i}")
        keys = {"op", "kind"} if action else {"op"}
        if set(step) != keys | fields.keys() or any(type(step[k]) != t for k, t in fields.items()):
            raise ValueError(f"invalid {key} fields at step {i}")
        if key == "open" and i:
            raise ValueError("only one open is supported")
        if key == "rectangle":
            color = step["rgba"]
            if len(color) != 4 or not all(type(c) in (int, float) and math.isfinite(c)
                                          and 0 <= c <= 1 for c in color):
                raise ValueError("invalid RGBA color")
        if key == "export" and step["format"] not in ("rgba", "fig"):
            raise ValueError("unknown export")
        if key == "viewport" and min(step[k] for k in fields) <= 0:
            raise ValueError("invalid viewport")
        if key == "snapshot":
            if step["name"] in seen:
                raise ValueError("duplicate snapshot")
            seen.add(step["name"])
    if not seen or {"op": "export", "format": "fig"} not in steps:
        raise ValueError("a replay needs snapshots and FIG output")
