#!/usr/bin/env bash
# Litestream runs this script (see start.sh). The script starts the server. A loop in the
# background renews the lease, looks for a handover request (see handover.sh), and sends the files
# to Supabase Storage each minute. When Render stops the service, or when a new instance asks for a
# handover, the script stops the server and sends the files a last time. Then Litestream sends the
# last database changes.
set -uo pipefail
cd "$(dirname "$0")/../.."
source scripts/render/env.sh
source scripts/render/handover.sh

file_sync_seconds="${FILE_SYNC_SECONDS:-60}"

# A small heap makes Node free memory sooner. The free service has 512 MB for Node and Chromium together.
node --max-old-space-size=256 dist/server/index.js &
app=$!

(
  last_renew=$(date +%s)
  last_sync=$(date +%s)
  while true; do
    sleep "$REQUEST_CHECK_SECONDS"
    if handover_requested; then
      echo "[handover] A new instance asks to take over. Stop the server."
      touch "$HANDOVER_FLAG"
      kill -TERM "$app" 2>/dev/null
      exit 0
    fi
    now=$(date +%s)
    if [ $((now - last_renew)) -ge "$LEASE_RENEW_SECONDS" ]; then
      write_note lease || echo "[handover] The lease renewal failed. The next renewal tries again."
      last_renew=$now
    fi
    if [ $((now - last_sync)) -ge "$file_sync_seconds" ]; then
      bash scripts/render/files.sh up || echo "[files] The copy to Supabase failed. The next copy tries again."
      last_sync=$now
    fi
  done
) &
loop=$!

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
