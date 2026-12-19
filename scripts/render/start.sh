#!/usr/bin/env bash
# Render runs this script to start Edos (see render.yaml).
# 1. If another instance runs the app, it asks that instance to stop, and waits for its last
#    changes (see handover.sh).
# 2. It restores the database and the files from Supabase Storage.
# 3. It starts Litestream, which copies each database change to Supabase and runs serve.sh.
# If Supabase does not answer, the script stops. The server never starts with an empty database.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/render/env.sh
source scripts/render/handover.sh

mkdir -p "$(dirname "$DB_PATH")" "$STORAGE_DIR"
rm -f "$HANDOVER_FLAG"

wait_for_old_instance

echo "[start] Restore the database from Supabase."
# On the first start there is no copy in Supabase yet, so the app makes a new database.
bin/litestream restore -config scripts/render/litestream.yml -if-db-not-exists -if-replica-exists "$DB_PATH"

echo "[start] Restore the files from Supabase."
bash scripts/render/files.sh down

write_note lease
delete_own_note request

echo "[start] Start Litestream and the server."
bin/litestream replicate -config scripts/render/litestream.yml -exec "bash scripts/render/serve.sh" &
litestream=$!
# Render can send its stop signal to this script only. Litestream must get the signal, so that it
# stops the server and sends the last database changes.
trap 'kill -TERM "$litestream" 2>/dev/null || true' TERM INT
status=0
while true; do
  wait "$litestream" && status=0 || status=$?
  # "wait" returns early when a signal arrives. Then wait again until Litestream stops.
  kill -0 "$litestream" 2>/dev/null || break
done
trap - TERM INT

# Litestream sent the last changes, so the next instance can restore them.
delete_own_note lease
if [ -f "$HANDOVER_FLAG" ]; then
  show_restarting_page
fi
exit "$status"
