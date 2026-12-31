"""One prompt on stdin, scoped replay events on stdout. No provider or account."""
import json
import sys
import time

card, mode = sys.argv[1:]
assert json.load(sys.stdin) == {"prompt": "Move card"}
intent = {"kind": "move", "id": card, "x": 340, "y": 160}


def move(action):
    event = {"type": action, "callId": "one", "intent": intent}
    return json.dumps({"type": "event", "event": event})


print(move("preview"), flush=True)
if mode == "retry":
    print(move("commit"))
    print(move("commit"))
    print('{"type":"done"}', flush=True)
else:
    # The witness kills or stops us after observing the preview. An unterminated
    # commit must never become a write, even if the JSON itself is complete.
    print(move("commit"), end="", flush=True)
    time.sleep(15)
