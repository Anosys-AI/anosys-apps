#!/usr/bin/env bash
# Builds the app and installs it on a BUSY Bar, then launches it.
#
#   tools/install.sh                     # over the USB cable (10.0.4.20, no password needed)
#   BAR=192.168.1.50 tools/install.sh    # over Wi-Fi (needs the bar's HTTP API password, see below)
#
# Optional local files, never committed (~/.config/anosys-apps/busy-bar/):
#   mcp-key     an Anosys MCP key; if present, it is written into the app's settings
#   bar-token   the bar's HTTP API password, for Wi-Fi installs
#   local.env   KEY=value lines for the rest of the settings: PIXEL_KEY, EXCLUDE_IPS, SKIN, LAYOUT, DEMO
set -euo pipefail
cd "$(dirname "$0")/.."

BAR="${BAR:-10.0.4.20}"
CONF="$HOME/.config/anosys-apps/busy-bar"
AUTH=()
if [ "$BAR" != "10.0.4.20" ]; then
  [ -s "$CONF/bar-token" ] || { echo "Wi-Fi install needs the bar's API password in $CONF/bar-token" >&2; exit 1; }
  AUTH=(-H "X-API-Token: $(tr -d '\n' < "$CONF/bar-token")")
fi
api() { curl -sS -f ${AUTH[@]+"${AUTH[@]}"} "$@"; }

pkg=$(tools/pack.sh)
id=$(python3 -I -c 'import json; print(json.load(open("src/appmeta/manifest.json"))["id"])')

key=$(api -X POST -H 'Content-Type: application/octet-stream' --data-binary @"$pkg" "http://$BAR/api/apps/stage" |
  python3 -I -c 'import json, sys; print(json.load(sys.stdin)["install_key"])')
api -X POST "http://$BAR/api/apps/install?install_key=$key" >/dev/null
echo "installed $pkg on $BAR"

if [ -s "$CONF/mcp-key" ]; then
  # Settings for your own bar, from the local files. Anything not set keeps the app's default.
  python3 -I - "$CONF" <<'PY' | api -X PUT -H 'Content-Type: application/json' --data-binary @- \
    "http://$BAR/api/apps/settings?app_id=$id" >/dev/null
import json, os, sys
conf = sys.argv[1]
env = {}
path = os.path.join(conf, "local.env")
if os.path.exists(path):
    for line in open(path):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k] = v
schema = json.load(open("src/appmeta/settings.json"))
values = {k: f["default"] for k, f in schema["fields"].items()}
values["api_key"] = open(os.path.join(conf, "mcp-key")).read().strip()
for name, field in (("PIXEL_KEY", "pixel_key"), ("EXCLUDE_IPS", "exclude_ips"), ("SKIN", "skin"), ("LAYOUT", "layout"),
                    ("DEMO", "demo")):
    value = os.environ.get(name, env.get(name))
    if value is not None:
        values[field] = value in ("1", "true", "yes") if field == "demo" else value
print(json.dumps({"version": schema["version"], "values": values}))
PY
  echo "settings written"
fi

api -X POST "http://$BAR/api/apps/launch?app_id=$id" >/dev/null
echo "launched $id"
