"""One prompt on stdin, scoped replay events on stdout. No provider or account."""
import json
from pathlib import Path
import sys
import time

card, mode = sys.argv[1:]
assert json.load(sys.stdin) == {"prompt": "Move card"}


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


call = "one"
if mode in ("partial", "delayed-second"):
    print(move("commit", call, 180, 80))
    call = "two"
if mode == "delayed-second":
    mode = "delayed"
if mode == "gated-second":
    # Reuse the discarded call ID on the new document's first move.
    call = "two"
    mode = "gated"
if mode in ("delayed", "revoke"):
    x = 240 if mode == "delayed" else 340
    print(move("preview", call, x))
    # The witness holds this complete event at the native reply boundary.
    print(move("commit", call, x), flush=True)
    time.sleep(15)
    sys.exit()
if mode == "resume":
    print(move("preview", call, 300), flush=True)
    wait_for("late.sent")
print(move("preview", call), flush=True)
if mode in ("gated", "resume"):
    wait_for("retry.ready")
if mode in ("retry", "gated", "resume"):
    print(move("commit", call))
    print(move("commit", call))
    print('{"type":"done"}', flush=True)
else:
    # The witness kills or stops us after observing the preview. An unterminated
    # commit must never become a write, even if the JSON itself is complete.
    print(move("commit", call), end="", flush=True)
    time.sleep(15)
