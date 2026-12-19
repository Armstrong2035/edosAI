#!/usr/bin/env bash
# Copies the files of Edos between this server and Supabase Storage with rclone.
#   files.sh down   Before the server starts: gets every file from Supabase.
#   files.sh up     While the server runs: sends the new and the changed files, and removes the deleted files.
# The files are the slide images, the brand files, the style previews and the styles that people made.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/render/env.sh

remote="supabase:${SUPABASE_BUCKET}"
# --s3-no-check-bucket: the bucket exists, so rclone does not try to make it.
common=(--s3-no-check-bucket --fast-list --transfers 4 --checkers 8 --log-level NOTICE)
builtin=(--exclude-from bin/builtin-templates.txt)

# rclone exits with 3 when a folder is not in Supabase yet, as on the first start. Other codes are errors.
copy_down() {
  local status=0
  bin/rclone copy "$@" "${common[@]}" || status=$?
  if [ "$status" -ne 0 ] && [ "$status" -ne 3 ]; then
    return "$status"
  fi
}

case "${1:-}" in
  down)
    copy_down "$remote/storage" "$STORAGE_DIR"
    copy_down "$remote/templates" templates "${builtin[@]}"
    ;;
  up)
    # "down" ran before the server started, so the local folders hold every file. Thus a sync
    # removes only the files that the app deleted. --max-delete stops a mass delete after a fault.
    bin/rclone sync "$STORAGE_DIR" "$remote/storage" --exclude "/_preview/**" --max-delete 500 "${common[@]}"
    bin/rclone sync templates "$remote/templates" "${builtin[@]}" --max-delete 100 "${common[@]}"
    ;;
  *)
    echo "usage: files.sh down|up" >&2
    exit 2
    ;;
esac
