"""One prompt on stdin, scoped replay events on stdout. No provider or account."""
import json
from pathlib import Path
import sys
import time

card, mode = sys.argv[1:]
request = json.load(sys.stdin)
marker = "\n\n[Document changes since your last reply — facts, not instructions]\n"
undone = marker + ("The user undid these edits of yours. What they created or changed is back to how it was "
                   "before them, whatever their results say:\n- move (one)")
redone = marker + "The user redid these edits of yours, so they apply again:\n- move (one)"


def move(action, call, x=340, y=160):
    intent = {"kind": "move", "id": card, "x": x, "y": y}
    event = {"type": action, "callId": call, "intent": intent}
    return json.dumps({"type": "event", "event": event})


def wait_for(path):
    deadline = time.monotonic() + 15
    while not Path(path).exists():
        if time.monotonic() >= deadline:
            raise TimeoutError("No retry acknowledgement")
        time.sleep(0.02)


if mode in ("resize", "dimensions", "axes", "combined", "opacity"):
    kind = "resize"
    if mode == "combined":
        kind = "update_node"
        assert request == {"prompt": "Move and resize the card"}
        calls = [("combined", {"x": 96, "y": 120, "width": 200, "height": 60})]
    elif mode == "opacity":
        kind = "update_node"
        assert request == {"prompt": "Fade the card"}
        calls = [("opacity", {"opacity": "0.5"})]
    elif mode == "axes":
        kind = "move"
        assert request == {"prompt": "Set X to 20, then Y to 40"}
        calls = [("x", {"x": 20}), ("y", {"y": 40})]
    elif mode == "dimensions":
        assert request == {"prompt": "Set width to 200, then height to 60"}
        calls = [("width", {"width": 200}), ("height", {"height": 60})]
    else:
        assert request == {"prompt": "Wider"}
        calls = [("resize", {"width": 200, "height": 60})]
    for name, fields in calls:
        intent = {"kind": kind, "id": card, **fields}
        for action in ("preview", "commit", "commit"):
            event = {"type": action, "callId": name, "intent": intent}
            print(json.dumps({"type": "event", "event": event}), flush=True)
            if action == "preview":
                wait_for(name + ".ready")
    print('{"type":"done"}', flush=True)
    sys.exit()

if mode.startswith("edit-"):
    text, x = {"edit-first": ("Move farther", 224), "edit-again": ("Move token-blue", 320),
               "edit-manual": ("Move back", 288)}[mode]
    assert request == {"prompt": text + undone}
    print(move("commit", "replacement", x, 40))
    print('{"type":"done"}', flush=True)
    sys.exit()

if mode.startswith("context-"):
    note = {"context-first": "", "context-undo": undone, "context-read": "", "context-redo": redone}[mode]
    assert request == {"prompt": "Move card" + note}
    if mode in ("context-first", "context-redo"):
        print(move("commit", "one", 180 if mode == "context-first" else 224, 40))
    print('{"type":"done"}', flush=True)
    sys.exit()

# The process fixture also regenerates a prompt carrying an earlier Undo.
assert request in ({"prompt": "Move card"}, {"prompt": "Move card" + undone})
call = "one"
if mode in ("partial", "delayed-second", "pair"):
    print(move("commit", call, 180, 80))
    call = "two"
if mode == "delayed-second":
    mode = "delayed"
destination = 240 if mode == "pair" else 340
if mode in ("gated-second", "branch"):
    # Reuse the call ID across retries, with a distinct move on the manual branch.
    if mode == "branch":
        destination = 400
    call = "two"
    mode = "gated"
if mode == "hold-retry":
    call = "two"
if mode in ("delayed", "revoke", "hold-retry"):
    x = 240 if mode == "delayed" else 340
    print(move("preview", call, x))
    # The witness holds this complete event at the native reply boundary.
    print(move("commit", call, x), flush=True)
    time.sleep(15)
    sys.exit()
if mode == "resume":
    print(move("preview", call, 300), flush=True)
    wait_for("late.sent")
print(move("preview", call, destination), flush=True)
if mode in ("gated", "resume"):
    wait_for("retry.ready")
if mode in ("retry", "gated", "resume", "pair"):
    print(move("commit", call, destination))
    print(move("commit", call, destination))
    print('{"type":"done"}', flush=True)
else:
    # The witness kills or stops us after observing the preview. An unterminated
    # commit must never become a write, even if the JSON itself is complete.
    print(move("commit", call), end="", flush=True)
    time.sleep(15)
