#!/bin/sh
# Compile and package a disposable app against the proposed SDK.
set -eu
pin=157af20c08833b8efd1b3dde1fe82d6dff16691c
sdk=${EXACT_ROOT:-"$HOME/.exact/sdk/$pin"}
sdk=$(cd "$sdk" && pwd)
cli=$sdk/target/release/exact
rev=$(git -C "$sdk" rev-parse HEAD)
echo "Exact $rev ($cli)"
if [ "$rev" != "$pin" ] && [ "${EXACT_UNPINNED:-}" != 1 ]; then
  echo 'Use EXACT_UNPINNED=1 only for a comparison.' >&2
  exit 1
fi
export EXACT_ROOT="$sdk"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir modules
cp -R "$sdk/apps/shop/modules/item-entry" modules/
cat > app.json <<'JSON'
{"name":"PortProbe","app":{"id":"dev.example.portprobe","name":"PortProbe"},"packages":["local/item-entry"]}
JSON
cat > app.contract <<'CONTRACT'
use item-entry from "local/item-entry"

component App:
  state selection = "none"
  action selectLayer(value: string):
    selection = value
  view:
    column:
      item-entry(prompt="Layer", entered=selectLayer, width="100%", height=44)
      text selection
CONTRACT
"$cli" check app.contract
for host in web macos linux android ios; do
  "$cli" check "$host"
done
for host in web macos ios android; do
  "$cli" module inspect "$host"
done
"$cli" --static-web build . --out dist
test -s dist/index.html
grep -q 'autocapitalize' dist/exact-pkg/local/item-entry/*.mjs

# Record the current refusals. A change here calls for a new assessment.
expect_refusal() {
  pattern=$1
  shift
  if "$cli" "$@" > receipt 2>&1 || ! grep -F "$pattern" receipt; then
    cat receipt >&2
    exit 1
  fi
}
for host in linux windows; do
  expect_refusal "No app-owned provider host for \"$host\"" module inspect "$host"
done
echo '{"name":"PortProbe","app":{"id":"dev.example.portprobe","name":"PortProbe"},"packages":["@exact/clipboard"],"grants":["clipboard.write"]}' > app.json
cat > app.contract <<'CONTRACT'
use writePng from "@exact/clipboard"

component App:
  view:
    text "Clipboard"
CONTRACT
expect_refusal '[contract-module-bytes]' check app.contract
