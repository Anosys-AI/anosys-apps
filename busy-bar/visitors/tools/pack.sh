#!/usr/bin/env bash
# Packs the app into dist/<id>-<version>.tgz with the layout the bar expects: <id>/appmeta and <id>/scripts.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r id version < <(python3 -I -c 'import json; m = json.load(open("app/appmeta/manifest.json")); print(m["id"], m["version"])')
stage=$(mktemp -d)
mkdir -p "$stage/$id" dist
cp -R app/appmeta app/scripts "$stage/$id/"
COPYFILE_DISABLE=1 tar -czf "dist/$id-$version.tgz" -C "$stage" "$id"
rm -rf "$stage"
echo "dist/$id-$version.tgz"
