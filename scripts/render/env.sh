# The settings that the Render scripts share. The other scripts source this file from the repo root.
# render.yaml sets the SUPABASE_* values.

: "${SUPABASE_S3_ENDPOINT:?SUPABASE_S3_ENDPOINT is not set}"
: "${SUPABASE_S3_REGION:?SUPABASE_S3_REGION is not set}"
: "${SUPABASE_S3_ACCESS_KEY_ID:?SUPABASE_S3_ACCESS_KEY_ID is not set}"
: "${SUPABASE_S3_SECRET_ACCESS_KEY:?SUPABASE_S3_SECRET_ACCESS_KEY is not set}"
: "${SUPABASE_BUCKET:?SUPABASE_BUCKET is not set}"

# The database is outside the storage folder, so that the file sync never copies it. Litestream copies it.
export DB_PATH="${DB_PATH:-$PWD/data/carousel.db}"
export STORAGE_DIR="${STORAGE_DIR:-$PWD/storage}"
# build.sh put Chromium in node_modules. Playwright finds it there only with this value.
export PLAYWRIGHT_BROWSERS_PATH=0
# chromium-libs.sh writes this file only when it had to download libraries for Chromium.
if [ -s bin/chromium-ld-path ]; then
  export LD_LIBRARY_PATH="$(cat bin/chromium-ld-path)${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
# Render gives the public address of the service in RENDER_EXTERNAL_URL.
export BETTER_AUTH_URL="${BETTER_AUTH_URL:-${RENDER_EXTERNAL_URL:-}}"

# rclone reads its remote "supabase" from these variables, so it needs no config file.
export RCLONE_CONFIG_SUPABASE_TYPE=s3
export RCLONE_CONFIG_SUPABASE_PROVIDER=Other
export RCLONE_CONFIG_SUPABASE_ENDPOINT="$SUPABASE_S3_ENDPOINT"
export RCLONE_CONFIG_SUPABASE_REGION="$SUPABASE_S3_REGION"
export RCLONE_CONFIG_SUPABASE_ACCESS_KEY_ID="$SUPABASE_S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_SUPABASE_SECRET_ACCESS_KEY="$SUPABASE_S3_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_SUPABASE_FORCE_PATH_STYLE=true
