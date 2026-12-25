#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

BACKUP_CONFIG_FILE="${BACKUP_CONFIG_FILE:-/etc/kalamapp-backup.env}"
if [[ -r "$BACKUP_CONFIG_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$BACKUP_CONFIG_FILE"
  set +a
fi

MONITOR_CONFIG_FILE="${MONITOR_CONFIG_FILE:-/etc/kalamapp-monitor.env}"
if [[ -r "$MONITOR_CONFIG_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$MONITOR_CONFIG_FILE"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-/opt/kalamapp/backups/postgres}"
BACKUP_DB_CONTAINER="${BACKUP_DB_CONTAINER:-supabase-db}"
BACKUP_DB_USER="${BACKUP_DB_USER:-postgres}"
BACKUP_DB_NAME="${BACKUP_DB_NAME:-postgres}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_MIN_SIZE_BYTES="${BACKUP_MIN_SIZE_BYTES:-10240}"
BACKUP_STATUS_FILE="${BACKUP_STATUS_FILE:-/var/lib/kalamapp-monitor/last-backup.status}"
BACKUP_HEARTBEAT_URL="${BACKUP_HEARTBEAT_URL:-}"
BACKUP_S3_URI="${BACKUP_S3_URI:-}"
BACKUP_S3_ENDPOINT_URL="${BACKUP_S3_ENDPOINT_URL:-}"
BACKUP_RCLONE_DEST="${BACKUP_RCLONE_DEST:-}"

send_bale_alert() {
  local message="$1"
  [[ -n "${MONITOR_BALE_BOT_TOKEN:-}" && -n "${MONITOR_BALE_CHAT_ID:-}" ]] || return 0
  local escaped
  escaped="${message//\\/\\\\}"
  escaped="${escaped//\"/\\\"}"
  escaped="${escaped//$'\n'/\\n}"
  curl --fail --silent --show-error --max-time 10 \
    --request POST "https://tapi.bale.ai/bot${MONITOR_BALE_BOT_TOKEN}/sendMessage" \
    --header 'Content-Type: application/json' \
    --data "{\"chat_id\":\"${MONITOR_BALE_CHAT_ID}\",\"text\":\"${escaped}\"}" >/dev/null || true
}

on_error() {
  local code="$?"
  local line="${1:-unknown}"
  send_bale_alert "⚠️ Kalamapp backup failed\nبکاپ دیتابیس PostgreSQL ناموفق بود (line: ${line}, exit: ${code}).\nزمان: $(date -Is)"
  exit "$code"
}
trap 'on_error $LINENO' ERR

mkdir -p "$BACKUP_DIR" "$(dirname "$BACKUP_STATUS_FILE")"
chmod 700 "$BACKUP_DIR"

LOCK_DIR="${BACKUP_DIR}/.backup.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "Backup is already running (lock exists: $LOCK_DIR)." >&2
  exit 0
fi
trap 'rm -f "${tmp_file:-}" 2>/dev/null || true; rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="${BACKUP_DIR}/${BACKUP_DB_NAME}_${timestamp}.dump"
tmp_file="${backup_file}.partial"
checksum_file="${backup_file}.sha256"

# Create PostgreSQL custom-format dump inside compressed archive (ideal for pg_restore).
docker exec "$BACKUP_DB_CONTAINER" \
  pg_dump -U "$BACKUP_DB_USER" -d "$BACKUP_DB_NAME" -Fc --no-owner --no-acl \
  > "$tmp_file"

file_size="$(stat -c%s "$tmp_file")"
if (( file_size < BACKUP_MIN_SIZE_BYTES )); then
  rm -f "$tmp_file"
  echo "Backup archive is suspiciously small (${file_size} bytes < ${BACKUP_MIN_SIZE_BYTES})." >&2
  exit 1
fi

mv -f "$tmp_file" "$backup_file"
chmod 600 "$backup_file"

sha256sum "$backup_file" > "$checksum_file"
chmod 600 "$checksum_file"

# Optional off-site upload via AWS CLI (S3-compatible)
if [[ -n "$BACKUP_S3_URI" ]]; then
  if ! command -v aws >/dev/null 2>&1; then
    echo "aws CLI not found but BACKUP_S3_URI is configured." >&2
    exit 1
  fi
  s3_args=()
  if [[ -n "$BACKUP_S3_ENDPOINT_URL" ]]; then
    s3_args+=(--endpoint-url "$BACKUP_S3_ENDPOINT_URL")
  fi
  aws "${s3_args[@]}" s3 cp "$backup_file" "${BACKUP_S3_URI%/}/$(basename "$backup_file")"
  aws "${s3_args[@]}" s3 cp "$checksum_file" "${BACKUP_S3_URI%/}/$(basename "$checksum_file")"
fi

# Optional off-site upload via rclone
if [[ -n "$BACKUP_RCLONE_DEST" ]]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "rclone not found but BACKUP_RCLONE_DEST is configured." >&2
    exit 1
  fi
  rclone copyto "$backup_file" "${BACKUP_RCLONE_DEST%/}/$(basename "$backup_file")"
  rclone copyto "$checksum_file" "${BACKUP_RCLONE_DEST%/}/$(basename "$checksum_file")"
fi

# Local retention cleanup (only removes our timestamped dumps & checksums).
if [[ "$BACKUP_RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "${BACKUP_DB_NAME}_*.dump" -o -name "${BACKUP_DB_NAME}_*.dump.sha256" \) -mtime +"$BACKUP_RETENTION_DAYS" -delete
fi

now_epoch="$(date +%s)"
printf '%s\t%s\t%s\n' "$now_epoch" "$(basename "$backup_file")" "$file_size" > "$BACKUP_STATUS_FILE"
chmod 600 "$BACKUP_STATUS_FILE"

if [[ -n "$BACKUP_HEARTBEAT_URL" ]]; then
  curl --fail --silent --show-error --max-time 15 "$BACKUP_HEARTBEAT_URL" >/dev/null
fi

echo "Backup completed: ${backup_file} (${file_size} bytes)"
