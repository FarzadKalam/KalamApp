#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Automated retention script for Supabase internal log tables (_supabase._analytics.log_events_*).
# Safe by default: runs in DRY-RUN mode unless --execute is explicitly passed.

EXECUTE=0
if [[ "${1:-}" == "--execute" ]]; then
  EXECUTE=1
elif [[ -n "${1:-}" && "${1:-}" != "--dry-run" ]]; then
  echo "Usage: $0 [--dry-run|--execute]" >&2
  exit 1
fi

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

DB_CONTAINER="${BACKUP_DB_CONTAINER:-supabase-db}"
DB_USER="${BACKUP_DB_USER:-postgres}"
RETENTION_DAYS="${ANALYTICS_RETENTION_DAYS:-60}"
LOCK_DIR="/var/lib/kalamapp-monitor/analytics-retention.lock"

if [[ ! "$RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Invalid ANALYTICS_RETENTION_DAYS: $RETENTION_DAYS" >&2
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

LOCK_FILE="/var/lib/kalamapp-monitor/analytics-retention.lockfile"
mkdir -p "$(dirname "$LOCK_FILE")"
if [[ -d "$LOCK_DIR" ]] && find "$LOCK_DIR" -maxdepth 0 -mmin +120 2>/dev/null | grep -q .; then
  rmdir "$LOCK_DIR" 2>/dev/null || rm -rf "$LOCK_DIR"
fi
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "Analytics retention job already running." >&2
    exit 0
  fi
else
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    echo "Analytics retention job already running." >&2
    exit 0
  fi
  trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
fi

# List all log_events_* tables in _supabase._analytics that contain a timestamp column.
tables="$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d _supabase -tAc \
  "SELECT c.table_name
     FROM information_schema.columns c
     JOIN information_schema.tables t
       ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = '_analytics'
      AND t.table_type = 'BASE TABLE'
      AND c.table_name LIKE 'log_events_%'
      AND c.column_name = 'timestamp'
    ORDER BY c.table_name;")"

if [[ -z "$tables" ]]; then
  echo "No _analytics.log_events_* tables with a timestamp column found."
  exit 0
fi

cutoff_sql="now() - interval '${RETENTION_DAYS} days'"
mode_label="DRY-RUN"
(( EXECUTE == 1 )) && mode_label="EXECUTE"
echo "Analytics log retention (${mode_label}), retention_days=${RETENTION_DAYS}"

while IFS= read -r tbl; do
  [[ -n "$tbl" ]] || continue
  # Validate identifier strictly before interpolating into SQL.
  if [[ ! "$tbl" =~ ^[a-zA-Z0-9_]+$ ]]; then
    echo "Skipping unexpected table identifier: $tbl" >&2
    continue
  fi

  # Handle timestamp stored as either epoch microseconds (bigint) or timestamptz/timestamp.
  data_type="$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d _supabase -tAc \
    "SELECT data_type FROM information_schema.columns WHERE table_schema = '_analytics' AND table_name = '${tbl}' AND column_name = 'timestamp';" \
    | tr -d '[:space:]')"

  where_clause=""
  case "$data_type" in
    bigint|integer|numeric)
      where_clause="\"timestamp\" < (extract(epoch from (${cutoff_sql})) * 1000000)::bigint"
      ;;
    "timestamp with time zone"|"timestamp without time zone")
      where_clause="\"timestamp\" < (${cutoff_sql})"
      ;;
    *)
      echo "Skipping ${tbl}: unsupported timestamp column type '${data_type}'"
      continue
      ;;
  esac

  old_count="$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d _supabase -tAc \
    "SELECT count(*) FROM _analytics.\"${tbl}\" WHERE ${where_clause};" | tr -d '[:space:]')"
  echo "Table _analytics.${tbl} (${data_type}): ${old_count} rows older than ${RETENTION_DAYS}d"

  if (( EXECUTE == 1 )) && [[ "$old_count" =~ ^[1-9][0-9]*$ ]]; then
    if ! docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d _supabase -v ON_ERROR_STOP=1 \
      -c "DELETE FROM _analytics.\"${tbl}\" WHERE ${where_clause};" \
      -c "VACUUM (ANALYZE) _analytics.\"${tbl}\";"; then
      send_bale_alert "⚠️ Kalamapp analytics retention failed\nپاک‌سازی لاگ‌های قدیمی جدول _analytics.${tbl} ناموفق بود.\nزمان: $(date -Is)"
      exit 1
    fi
  fi
done <<< "$tables"

echo "Analytics log retention finished (${mode_label})."
