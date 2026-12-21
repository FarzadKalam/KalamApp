#!/usr/bin/env bash
set -euo pipefail
cd /opt/kalamapp/supabase/docker/volumes/functions/instagram-boxapi
[[ $1 =~ ^[a-f0-9]{40}$ && $2 =~ ^[a-f0-9]{64}$ ]]
current=$(sha256sum managed.ts | cut -c1-64)
if [[ $current == "$2" ]]; then cat >/dev/null; exit 0; fi
[[ $current == 64fcc4a257589974c2d3ba2f33bcc3e2ba8880752ab0528054599fb37963edc3 ]]
backup="$HOME/instagram-handler-backups/$1"
mkdir -p -m 700 "$backup"
cp -p managed.ts "$backup/managed.ts"
temp=$(mktemp .managed-XXXXXXXX)
cat > "$temp"
echo "$2  $temp" | sha256sum -c -
chmod 644 "$temp"
rollback() {
  cp -p "$backup/managed.ts" managed.ts
  docker restart supabase-edge-functions >/dev/null
}
trap rollback ERR
mv "$temp" managed.ts
docker restart supabase-edge-functions >/dev/null
sleep 5
docker ps --format "{{.Names}}" | grep -qx supabase-edge-functions
echo "$2  managed.ts" | sha256sum -c -
trap - ERR
