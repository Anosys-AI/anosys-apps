#!/usr/bin/env bash
# Builds the app with BUSY's own CLI (the same build the catalog runs) and prints the package path.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null
npx --no-install busy-cli build >/dev/null
ls dist/*.tgz
