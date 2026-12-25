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
MIN_EXPECTED_TABLES="${RESTORE_MIN_EXPECTED_TABLES:-10}"

target_dump="${1:-}"
if [[ -z "$target_dump" ]]; then
  target_dump="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${BACKUP_DB_NAME}_*.dump" | sort | tail -n 1 || true)"
fi

if [[ -z "$target_dump" || ! -r "$target_dump" ]]; then
  echo "No readable backup dump found to verify." >&2
  exit 1
fi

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

temp_db="kalamapp_restore_verify_$(date -u +%Y%m%d%H%M%S)_$$"

cleanup() {
  local exit_code="$?"
  docker exec "$BACKUP_DB_CONTAINER" \
    psql -U "$BACKUP_DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${temp_db}' AND pid <> pg_backend_pid();" \
    >/dev/null 2>&1 || true
  docker exec "$BACKUP_DB_CONTAINER" \
    dropdb -U "$BACKUP_DB_USER" --if-exists "$temp_db" >/dev/null 2>&1 || true
  if (( exit_code != 0 )); then
    send_bale_alert "⚠️ Kalamapp restore test failed\nآزمایش بازیابی بکاپ $(basename "$target_dump") ناموفق بود (exit: ${exit_code}).\nزمان: $(date -Is)"
  fi
}
trap cleanup EXIT

# 1. Verify SHA-256 checksum if present.
checksum_file="${target_dump}.sha256"
if [[ -r "$checksum_file" ]]; then
  (cd "$(dirname "$target_dump")" && sha256sum -c "$(basename "$checksum_file")")
fi

# 2. Verify archive TOC integrity.
toc_count="$(docker exec -i "$BACKUP_DB_CONTAINER" pg_restore --list < "$target_dump" | wc -l | tr -d '[:space:]')"
if [[ ! "$toc_count" =~ ^[0-9]+$ ]] || (( toc_count < 10 )); then
  echo "Backup archive TOC check failed (entries: ${toc_count})." >&2
  exit 1
fi

# 3. Restore into isolated temporary database.
docker exec "$BACKUP_DB_CONTAINER" createdb -U "$BACKUP_DB_USER" "$temp_db"
# Note: extensions/roles from Supabase internal schemas may emit non-fatal warnings;
# inspect restored public schema count below to confirm application tables are intact.
docker exec -i "$BACKUP_DB_CONTAINER" \
  pg_restore -U "$BACKUP_DB_USER" -d "$temp_db" --no-owner --no-acl \
  < "$target_dump" || true

table_count="$(docker exec "$BACKUP_DB_CONTAINER" \
  psql -U "$BACKUP_DB_USER" -d "$temp_db" -tAc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';" \
  | tr -d '[:space:]')"

if [[ ! "$table_count" =~ ^[0-9]+$ ]] || (( table_count < MIN_EXPECTED_TABLES )); then
  echo "Restore verification failed: expected >= ${MIN_EXPECTED_TABLES} public tables, found ${table_count}." >&2
  exit 1
fi

echo "Restore verification succeeded for $(basename "$target_dump"): toc_entries=${toc_count}, public_tables=${table_count}"
