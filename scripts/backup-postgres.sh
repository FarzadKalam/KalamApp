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
BACKUP_USE_STORAGE_S3_ENV="${BACKUP_USE_STORAGE_S3_ENV:-true}"
STORAGE_COMPOSE_ENV_FILE="${STORAGE_COMPOSE_ENV_FILE:-/opt/kalamapp/supabase/docker/.env}"
BACKUP_S3_PREFIX="${BACKUP_S3_PREFIX:-_system_backups/postgres}"
BACKUP_ENCRYPTION_KEY_FILE="${BACKUP_ENCRYPTION_KEY_FILE:-/etc/kalamapp-backup.key}"
S3_UPLOADER="${BACKUP_S3_UPLOADER:-/usr/local/sbin/kalamapp-s3-upload}"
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

load_storage_s3_env() {
  local env_file="$1"
  [[ -r "$env_file" ]] || return 0
  local key value
  while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
    raw_line="${raw_line%$'\r'}"
    [[ -z "$raw_line" || "$raw_line" =~ ^[[:space:]]*# ]] && continue
    [[ "$raw_line" == *"="* ]] || continue
    key="${raw_line%%=*}"
    key="$(printf '%s' "$key" | tr -d '[:space:]')"
    case "$key" in
      STORAGE_BACKEND|GLOBAL_S3_BUCKET|GLOBAL_S3_ENDPOINT|GLOBAL_S3_PROTOCOL|GLOBAL_S3_FORCE_PATH_STYLE|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|REGION)
        value="${raw_line#*=}"
        value="${value#\"}"; value="${value%\"}"
        value="${value#\'}"; value="${value%\'}"
        if [[ -z "${!key:-}" ]]; then
          export "${key}=${value}"
        fi
        ;;
    esac
  done < "$env_file"
}

mkdir -p "$BACKUP_DIR" "$(dirname "$BACKUP_STATUS_FILE")"
chmod 700 "$BACKUP_DIR"

LOCK_FILE="${BACKUP_DIR}/.backup.lockfile"
LOCK_DIR="${BACKUP_DIR}/.backup.lock"
USE_MKDIR_LOCK=0
if [[ -d "$LOCK_DIR" ]] && find "$LOCK_DIR" -maxdepth 0 -mmin +120 2>/dev/null | grep -q .; then
  rmdir "$LOCK_DIR" 2>/dev/null || rm -rf "$LOCK_DIR"
fi
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "Backup is already running (lock held: $LOCK_FILE)." >&2
    exit 0
  fi
else
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    echo "Backup is already running (lock exists: $LOCK_DIR)." >&2
    exit 0
  fi
  USE_MKDIR_LOCK=1
fi

tmp_file=""
enc_tmp_file=""
enc_checksum_file=""
cleanup_tmp() {
  rm -f "${tmp_file:-}" "${enc_tmp_file:-}" "${enc_checksum_file:-}" 2>/dev/null || true
  if (( USE_MKDIR_LOCK == 1 )); then
    rmdir "$LOCK_DIR" 2>/dev/null || true
  fi
}
trap cleanup_tmp EXIT

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="${BACKUP_DIR}/${BACKUP_DB_NAME}_${timestamp}.dump"
tmp_file="${backup_file}.partial"
checksum_file="${backup_file}.sha256"

# Create PostgreSQL custom-format dump (ideal for pg_restore).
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
tmp_file=""
chmod 600 "$backup_file"

(cd "$BACKUP_DIR" && sha256sum "$(basename "$backup_file")" > "$(basename "$checksum_file")")
chmod 600 "$checksum_file"

# Load existing Supabase Storage S3 credentials automatically if enabled.
if [[ "$BACKUP_USE_STORAGE_S3_ENV" == "true" && -z "$BACKUP_S3_URI" ]]; then
  load_storage_s3_env "$STORAGE_COMPOSE_ENV_FILE"
  if [[ "${STORAGE_BACKEND:-s3}" == "s3" && -n "${GLOBAL_S3_BUCKET:-}" && -n "${GLOBAL_S3_ENDPOINT:-}" ]]; then
    BACKUP_S3_URI="s3://${GLOBAL_S3_BUCKET}/${BACKUP_S3_PREFIX#/}"
    BACKUP_S3_ENDPOINT_URL="${BACKUP_S3_ENDPOINT_URL:-$GLOBAL_S3_ENDPOINT}"
  fi
fi

# Optional off-site upload to S3-compatible storage (reuses file storage S3 automatically).
if [[ -n "$BACKUP_S3_URI" ]]; then
  # SECURITY: Never upload unencrypted database dumps to a shared bucket.
  upload_file="$backup_file"
  upload_checksum_file="$checksum_file"
  if [[ -r "$BACKUP_ENCRYPTION_KEY_FILE" ]]; then
    enc_tmp_file="${backup_file}.enc"
    enc_checksum_file="${enc_tmp_file}.sha256"
    openssl enc -aes-256-cbc -pbkdf2 -salt -in "$backup_file" -out "$enc_tmp_file" -pass "file:${BACKUP_ENCRYPTION_KEY_FILE}"
    chmod 600 "$enc_tmp_file"
    (cd "$BACKUP_DIR" && sha256sum "$(basename "$enc_tmp_file")" > "$(basename "$enc_checksum_file")")
    chmod 600 "$enc_checksum_file"
    upload_file="$enc_tmp_file"
    upload_checksum_file="$enc_checksum_file"
  else
    echo "Refusing to upload unencrypted backup to S3: encryption key file not readable at ${BACKUP_ENCRYPTION_KEY_FILE}." >&2
    exit 1
  fi

  s3_key_prefix="${BACKUP_S3_URI#s3://}"
  s3_key_prefix="${s3_key_prefix#*/}"
  s3_key_prefix="${s3_key_prefix#/}"
  s3_key_prefix="${s3_key_prefix%/}"
  obj_name="$(basename "$upload_file")"
  sha_name="$(basename "$upload_checksum_file")"
  if [[ -n "$s3_key_prefix" ]]; then
    obj_key="${s3_key_prefix}/${obj_name}"
    sha_key="${s3_key_prefix}/${sha_name}"
  else
    obj_key="${obj_name}"
    sha_key="${sha_name}"
  fi

  if [[ -x "$S3_UPLOADER" ]] && [[ -n "${GLOBAL_S3_BUCKET:-}" && -n "${GLOBAL_S3_ENDPOINT:-}" ]]; then
    "$S3_UPLOADER" "$upload_file" "$obj_key"
    "$S3_UPLOADER" "$upload_checksum_file" "$sha_key"
  elif command -v aws >/dev/null 2>&1; then
    export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
    export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED
    s3_args=(--acl private)
    if [[ -n "$BACKUP_S3_ENDPOINT_URL" ]]; then
      s3_args+=(--endpoint-url "$BACKUP_S3_ENDPOINT_URL")
    fi
    aws "${s3_args[@]}" s3 cp "$upload_file" "${BACKUP_S3_URI%/}/${obj_name}"
    aws "${s3_args[@]}" s3 cp "$upload_checksum_file" "${BACKUP_S3_URI%/}/${sha_name}"
  else
    echo "Neither ${S3_UPLOADER} nor aws CLI is available for S3 upload." >&2
    exit 1
  fi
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
