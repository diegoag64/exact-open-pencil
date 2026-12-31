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


call = "one"
if mode == "partial":
    print(move("commit", call, 180, 80))
    call = "two"
print(move("preview", call), flush=True)
if mode == "parked":
    # Let AppKit observe regeneration's undo before the replacement commit.
    deadline = time.monotonic() + 15
    while not Path("retry.ready").exists():
        if time.monotonic() >= deadline:
            raise TimeoutError("No parked retry acknowledgement")
        time.sleep(0.02)
if mode in ("retry", "parked"):
    print(move("commit", call))
    print(move("commit", call))
    print('{"type":"done"}', flush=True)
else:
    # The witness kills or stops us after observing the preview. An unterminated
    # commit must never become a write, even if the JSON itself is complete.
    print(move("commit", call), end="", flush=True)
    time.sleep(15)
