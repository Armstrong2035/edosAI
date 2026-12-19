# The handover between two instances of Edos. start.sh and serve.sh source this file after env.sh.
#
# On a deploy or a restart, Render starts the new instance before it stops the old instance. If
# both instances ran the app, both would write to the database and to the same backup. Thus the
# instance that runs the app keeps a lease in the bucket. A new instance that finds a live lease
# asks the old instance to stop:
#   1. The new instance writes a request, and waits.
#   2. The old instance sees the request. It stops the app and sends its last files. Litestream
#      sends the last database changes. Then the old instance deletes its lease, and it shows a
#      "restarting" page until Render stops it.
#   3. The new instance sees that the lease is gone. It restores the data and starts the app.
# When the free service wakes after a sleep, there is no lease, so the new instance starts at once.
#
# Each note in the bucket holds "<instance> <unix time>".

handover_remote="supabase:${SUPABASE_BUCKET}/handover"
instance_id="${RENDER_INSTANCE_ID:-$HOSTNAME}"
# start.sh reads this file to know that serve.sh stopped for a handover.
HANDOVER_FLAG=/tmp/edos-handover

# The instance that runs the app renews its lease at this interval.
LEASE_RENEW_SECONDS=30
# A lease or a request older than this belongs to an instance that stopped with no handover,
# for example after a crash.
LEASE_STALE_SECONDS=90
# The old instance looks for a request at this interval. Each look is one small Supabase call.
REQUEST_CHECK_SECONDS=15
# The longest time that a new instance waits for the old instance to stop.
HANDOVER_WAIT_SECONDS=180

note_args=(--s3-no-check-bucket --log-level ERROR)

# Prints the note, or nothing when there is no note. Returns 1 when Supabase does not answer.
read_note() {
  local text status=0
  text="$(bin/rclone cat "$handover_remote/$1" "${note_args[@]}" 2>/dev/null)" || status=$?
  case "$status" in
    0) printf '%s' "$text" ;;
    3 | 4) ;; # rclone: the folder or the file does not exist.
    *) return 1 ;;
  esac
}

write_note() {
  printf '%s %s\n' "$instance_id" "$(date +%s)" | bin/rclone rcat "$handover_remote/$1" "${note_args[@]}"
}

delete_note() {
  bin/rclone deletefile "$handover_remote/$1" "${note_args[@]}" 2>/dev/null || true
}

# True when another instance wrote the note less than LEASE_STALE_SECONDS ago.
note_is_live_from_other() {
  local owner written
  read -r owner written <<<"$1" || true
  [ -n "${owner:-}" ] && [ "$owner" != "$instance_id" ] || return 1
  [[ "${written:-}" =~ ^[0-9]+$ ]] || return 1
  [ $(($(date +%s) - written)) -lt "$LEASE_STALE_SECONDS" ]
}

# Deletes the note only when this instance wrote it.
delete_own_note() {
  local note owner
  note="$(read_note "$1")" || return 0
  read -r owner _ <<<"$note" || true
  if [ "${owner:-}" = "$instance_id" ]; then delete_note "$1"; fi
}

# start.sh: if another instance runs the app, ask it to stop, and wait until it deleted its lease.
wait_for_old_instance() {
  local lease deadline
  if ! lease="$(read_note lease)"; then
    echo "[handover] Supabase does not answer." >&2
    return 1
  fi
  note_is_live_from_other "$lease" || return 0

  echo "[handover] Instance ${lease%% *} runs the app. Ask it to stop and to send its last changes."
  write_note request
  deadline=$(($(date +%s) + HANDOVER_WAIT_SECONDS))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    sleep 3
    lease="$(read_note lease)" || continue
    if ! note_is_live_from_other "$lease"; then
      echo "[handover] The old instance stopped."
      return 0
    fi
  done
  delete_own_note request
  echo "[handover] The old instance did not stop in $HANDOVER_WAIT_SECONDS seconds." >&2
  return 1
}

# serve.sh: true when a new instance asks this instance to stop.
handover_requested() {
  note_is_live_from_other "$(read_note request 2>/dev/null || true)"
}

# start.sh, after a handover: show the "restarting" page until Render stops this instance. If no
# other instance holds a live lease for HANDOVER_WAIT_SECONDS, the new instance failed. Then this
# instance stops with an error, and Render starts it again with the data in Supabase.
show_restarting_page() {
  local page lost_since
  echo "[handover] Show the restarting page until Render stops this instance."
  node scripts/render/restarting.mjs &
  page=$!
  trap 'kill "$page" 2>/dev/null; exit 0' TERM INT
  lost_since=$(date +%s)
  while true; do
    sleep "$REQUEST_CHECK_SECONDS" &
    wait $!
    if note_is_live_from_other "$(read_note lease 2>/dev/null || true)"; then
      lost_since=$(date +%s)
    elif [ $(($(date +%s) - lost_since)) -ge "$HANDOVER_WAIT_SECONDS" ]; then
      echo "[handover] No new instance took over. Stop, so that Render starts this instance again." >&2
      kill "$page" 2>/dev/null
      exit 1
    fi
  done
}
