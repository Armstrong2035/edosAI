#!/usr/bin/env bash
# Render runs this script to start Edos (see render.yaml).
# 1. It restores the database and the files from Supabase Storage.
# 2. It starts Litestream, which copies each database change to Supabase and runs serve.sh.
# If Supabase does not answer, the script stops. The server never starts with an empty database.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/render/env.sh

mkdir -p "$(dirname "$DB_PATH")" "$STORAGE_DIR"

echo "[start] Restore the database from Supabase."
# On the first start there is no copy in Supabase yet, so the app makes a new database.
bin/litestream restore -config scripts/render/litestream.yml -if-db-not-exists -if-replica-exists "$DB_PATH"

echo "[start] Restore the files from Supabase."
bash scripts/render/files.sh down

echo "[start] Start Litestream and the server."
exec bin/litestream replicate -config scripts/render/litestream.yml -exec "bash scripts/render/serve.sh"
