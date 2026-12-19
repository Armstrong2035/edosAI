#!/usr/bin/env bash
# Litestream runs this script (see start.sh). The script starts the server, and it sends the files
# to Supabase Storage each minute. When Render stops the service, the script stops the server,
# then sends the files a last time. Then Litestream sends the last database changes.
set -uo pipefail
cd "$(dirname "$0")/../.."

sync_seconds="${FILE_SYNC_SECONDS:-60}"

(
  while true; do
    sleep "$sync_seconds"
    bash scripts/render/files.sh up || echo "[files] The copy to Supabase failed. The next copy tries again."
  done
) &
loop=$!

# A small heap makes Node free memory sooner. The free service has 512 MB for Node and Chromium together.
node --max-old-space-size=256 dist/server/index.js &
app=$!

stop() {
  kill -TERM "$app" 2>/dev/null
  wait "$app"
  kill "$loop" 2>/dev/null
  echo "[files] Send the files a last time."
  bash scripts/render/files.sh up
  exit 0
}
trap stop TERM INT

# "wait" returns early when a signal arrives, and then the trap runs.
wait "$app"
status=$?
kill "$loop" 2>/dev/null
echo "[files] The server stopped with status $status. Send the files a last time."
bash scripts/render/files.sh up
exit "$status"
