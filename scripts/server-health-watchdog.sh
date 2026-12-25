#!/usr/bin/env bash
set -Eeuo pipefail

CONFIG_FILE="${MONITOR_CONFIG_FILE:-/etc/kalamapp-monitor.env}"
if [[ -r "$CONFIG_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
  set +a
fi

: "${MONITOR_BALE_BOT_TOKEN:?MONITOR_BALE_BOT_TOKEN is required}"
: "${MONITOR_BALE_CHAT_ID:?MONITOR_BALE_CHAT_ID is required}"

STATE_DIR="${MONITOR_STATE_DIR:-/var/lib/kalamapp-monitor}"
ALERT_COOLDOWN_SECONDS="${MONITOR_ALERT_COOLDOWN_SECONDS:-900}"
DISK_PATH="${MONITOR_DISK_PATH:-/var/lib/docker}"
DISK_WARNING_PERCENT="${MONITOR_DISK_WARNING_PERCENT:-0}"
DISK_CRITICAL_PERCENT="${MONITOR_DISK_CRITICAL_PERCENT:-90}"
MEM_CRITICAL_PERCENT="${MONITOR_MEM_CRITICAL_PERCENT:-90}"
LOAD_MULTIPLIER="${MONITOR_LOAD_MULTIPLIER:-0}"
BACKUP_STATUS_FILE="${MONITOR_BACKUP_STATUS_FILE:-}"
BACKUP_MAX_AGE_HOURS="${MONITOR_BACKUP_MAX_AGE_HOURS:-30}"
LOG_WINDOW="${MONITOR_LOG_WINDOW:-5m}"
REQUIRED_CONTAINERS="${MONITOR_REQUIRED_CONTAINERS:-supabase-db,supabase-rest,supabase-auth,supabase-kong,supabase-edge-functions,supabase-storage,kalamapp-gotenberg}"
SSL_HOSTS="${MONITOR_SSL_HOSTS:-kalam.tazesystem.ir,api.tazesystem.ir}"
SSL_REMINDER_DAYS="${MONITOR_SSL_REMINDER_DAYS:-30,14,7,3,1}"
EVENT_LOG="${MONITOR_EVENT_LOG:-$STATE_DIR/events.log}"
EVENT_LOG_MAX_LINES="${MONITOR_EVENT_LOG_MAX_LINES:-1000}"
COMMAND_TIMEOUT_SECONDS="${MONITOR_COMMAND_TIMEOUT_SECONDS:-12}"
NETWORK_RETRY_ATTEMPTS="${MONITOR_NETWORK_RETRY_ATTEMPTS:-3}"
NETWORK_RETRY_DELAY_SECONDS="${MONITOR_NETWORK_RETRY_DELAY_SECONDS:-2}"

if [[ ! "$COMMAND_TIMEOUT_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  COMMAND_TIMEOUT_SECONDS=12
fi
if [[ ! "$NETWORK_RETRY_ATTEMPTS" =~ ^[1-9][0-9]*$ ]]; then
  NETWORK_RETRY_ATTEMPTS=3
fi
if [[ ! "$NETWORK_RETRY_DELAY_SECONDS" =~ ^[0-9]+$ ]]; then
  NETWORK_RETRY_DELAY_SECONDS=2
fi

mkdir -p "$STATE_DIR"
# Clean up legacy stale mkdir lock directory (e.g. left after reboot/SIGKILL).
if [[ -d "$STATE_DIR/run.lock" ]]; then
  if find "$STATE_DIR/run.lock" -maxdepth 0 -mmin +10 2>/dev/null | grep -q .; then
    rmdir "$STATE_DIR/run.lock" 2>/dev/null || rm -rf "$STATE_DIR/run.lock"
  fi
fi
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/run.lockfile"
  if ! flock -n 9; then
    exit 0
  fi
else
  LOCK_DIR="$STATE_DIR/run.lock"
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    exit 0
  fi
  trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
fi

record_monitor_event() {
  local key="$1"
  local message="$2"
  local compact_message
  compact_message="$(printf '%s' "$message" | tr '\r\n' ' ' | sed -E 's/[[:space:]]+/ /g' | cut -c1-500)"
  printf '%s\t%s\t%s\n' "$(date -Is)" "$key" "$compact_message" >> "$EVENT_LOG"
  chmod 600 "$EVENT_LOG" 2>/dev/null || true

  if [[ "$EVENT_LOG_MAX_LINES" =~ ^[0-9]+$ ]] && (( EVENT_LOG_MAX_LINES > 0 )); then
    local event_count
    event_count="$(wc -l < "$EVENT_LOG" 2>/dev/null | tr -d '[:space:]' || echo 0)"
    if [[ "$event_count" =~ ^[0-9]+$ ]] && (( event_count > EVENT_LOG_MAX_LINES )); then
      local event_tmp
      event_tmp="${EVENT_LOG}.tmp.$$"
      tail -n "$EVENT_LOG_MAX_LINES" "$EVENT_LOG" > "$event_tmp"
      chmod 600 "$event_tmp" 2>/dev/null || true
      mv -f "$event_tmp" "$EVENT_LOG"
    fi
  fi
}

send_bale() {
  local message="$1"
  local escaped_message
  escaped_message="${message//\\/\\\\}"
  escaped_message="${escaped_message//\"/\\\"}"
  escaped_message="${escaped_message//$'\n'/\\n}"
  curl --fail --silent --show-error --max-time 10 \
    --request POST "https://tapi.bale.ai/bot${MONITOR_BALE_BOT_TOKEN}/sendMessage" \
    --header 'Content-Type: application/json' \
    --data "{\"chat_id\":\"${MONITOR_BALE_CHAT_ID}\",\"text\":\"${escaped_message}\"}" >/dev/null
}

alert_once() {
  local key="$1"
  local message="$2"
  local state_file="$STATE_DIR/${key//[^A-Za-z0-9_.-]/_}.last"
  local now last=0
  now="$(date +%s)"
  if [[ -r "$state_file" ]]; then
    last="$(cat "$state_file" 2>/dev/null || echo 0)"
  fi
  if [[ "$last" =~ ^[0-9]+$ ]] && (( now - last < ALERT_COOLDOWN_SECONDS )); then
    return 0
  fi
  printf '%s' "$now" > "$state_file"
  record_monitor_event "$key" "$message"
  send_bale "⚠️ Kalamapp server alert\n${message}\nزمان: $(date -Is)" || true
}

alert_reminder_once() {
  local key="$1"
  local message="$2"
  local state_file="$STATE_DIR/${key//[^A-Za-z0-9_.-]/_}.sent"
  [[ -e "$state_file" ]] && return 0

  if send_bale "⏳ یادآوری سامانه\n${message}\nزمان: $(date -Is)"; then
    printf '%s' "$(date +%s)" > "$state_file"
  fi
}

check_ssl_certificate() {
  local host="$1"
  local certificate serial end_date expiry_timestamp now seconds_remaining days_remaining attempt resolved_once=0
  certificate=''
  for ((attempt = 1; attempt <= NETWORK_RETRY_ATTEMPTS; attempt++)); do
    if timeout "$COMMAND_TIMEOUT_SECONDS" getent ahosts "$host" >/dev/null 2>&1; then
      resolved_once=1
      if certificate="$(timeout 20 openssl s_client -connect "${host}:443" -servername "$host" -verify_hostname "$host" -verify_return_error </dev/null 2>/dev/null | openssl x509 2>/dev/null)"; then
        break
      fi
    fi
    certificate=''
    if (( attempt < NETWORK_RETRY_ATTEMPTS )); then
      sleep "$NETWORK_RETRY_DELAY_SECONDS"
    fi
  done
  [[ -n "$certificate" ]] || {
    if (( resolved_once == 0 )); then
      alert_once "dns-${host}-unresolved" "نام دامنه ${host} از روی سرور قابل تبدیل به IP نیست؛ تنظیمات DNS سرور را بررسی کنید."
    else
      alert_once "ssl-${host}-unreadable" "اتصال امن دامنه ${host} برقرار نشد یا گواهی آن معتبر نیست؛ اتصال شبکه و تنظیمات گواهی را بررسی کنید."
    fi
    return
  }

  serial="$(printf '%s' "$certificate" | openssl x509 -noout -serial 2>/dev/null | cut -d= -f2)"
  end_date="$(printf '%s' "$certificate" | openssl x509 -noout -enddate 2>/dev/null | sed 's/^notAfter=//')"
  expiry_timestamp="$(date -d "$end_date" +%s 2>/dev/null || true)"
  if [[ ! "$expiry_timestamp" =~ ^[0-9]+$ ]]; then
    alert_once "ssl-${host}-date-invalid" "تاریخ انقضای گواهی SSL دامنه ${host} قابل خواندن نیست."
    return
  fi

  now="$(date +%s)"
  seconds_remaining=$((expiry_timestamp - now))
  if (( seconds_remaining <= 0 )); then
    alert_once "ssl-${host}-expired-${expiry_timestamp}" "گواهی SSL دامنه ${host} منقضی شده است (تاریخ پایان: ${end_date})."
    return
  fi

  days_remaining=$(((seconds_remaining + 86399) / 86400))
  IFS=',' read -r -a reminder_days <<< "$SSL_REMINDER_DAYS"
  for reminder_day in "${reminder_days[@]}"; do
    reminder_day="${reminder_day//[[:space:]]/}"
    [[ "$reminder_day" =~ ^[0-9]+$ ]] || continue
    if (( days_remaining <= reminder_day )); then
      alert_reminder_once \
        "ssl-${serial:-$host}-expires-${expiry_timestamp}-${reminder_day}d" \
        "گواهی SSL دامنه ${host} تا ${days_remaining} روز دیگر منقضی می‌شود (تاریخ پایان: ${end_date})."
    fi
  done
}

disk_percent="$(timeout "$COMMAND_TIMEOUT_SECONDS" df -P "$DISK_PATH" 2>/dev/null | awk 'NR == 2 { gsub("%", "", $5); print $5 }' || true)"
if [[ "$disk_percent" =~ ^[0-9]+$ ]]; then
  if (( disk_percent >= DISK_CRITICAL_PERCENT )); then
    alert_once 'disk-critical' "فضای دیسک ${DISK_PATH} به ${disk_percent}% رسیده است."
  elif (( DISK_WARNING_PERCENT > 0 && disk_percent >= DISK_WARNING_PERCENT )); then
    alert_once 'disk-warning' "فضای دیسک ${DISK_PATH} به ${disk_percent}% رسیده است."
  fi
else
  alert_once 'disk-check-failed' "خواندن فضای دیسک ${DISK_PATH} ناموفق بود."
fi

IFS=',' read -r -a containers <<< "$REQUIRED_CONTAINERS"
for container in "${containers[@]}"; do
  container="${container//[[:space:]]/}"
  [[ -n "$container" ]] || continue
  running="$(timeout "$COMMAND_TIMEOUT_SECONDS" docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || echo false)"
  if [[ "$running" != 'true' ]]; then
    alert_once "container-${container}-stopped" "کانتینر ${container} در حال اجرا نیست."
    continue
  fi
  health="$(timeout "$COMMAND_TIMEOUT_SECONDS" docker inspect --format '{{if .Config.Healthcheck}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" 2>/dev/null || echo unknown)"
  if [[ "$health" == 'unhealthy' ]]; then
    alert_once "container-${container}-unhealthy" "وضعیت سلامت کانتینر ${container} unhealthy است."
  fi
done

if ! timeout "$COMMAND_TIMEOUT_SECONDS" docker exec supabase-db pg_isready -U postgres -h localhost >/dev/null 2>&1; then
  alert_once 'postgres-not-ready' 'PostgreSQL آمادهٔ پاسخ‌گویی نیست.'
fi

if timeout "$COMMAND_TIMEOUT_SECONDS" docker logs --since "$LOG_WINDOW" supabase-rest 2>&1 | grep -Eq 'PGRST003'; then
  alert_once 'postgrest-pool-exhausted' "در ${LOG_WINDOW} اخیر، pool اتصال PostgREST پر شده است."
fi

if timeout "$COMMAND_TIMEOUT_SECONDS" docker logs --since "$LOG_WINDOW" supabase-rest 2>&1 | grep -Eq '57014'; then
  alert_once 'postgrest-statement-timeout' "در ${LOG_WINDOW} اخیر، query دیتابیس از سقف زمان PostgREST عبور کرده است."
fi

if timeout "$COMMAND_TIMEOUT_SECONDS" docker logs --since "$LOG_WINDOW" supabase-storage 2>&1 | grep -Eq '"name":"AccessDenied"|"Code":"AccessDenied"|Access Denied'; then
  alert_once 'storage-backend-access-denied' "در ${LOG_WINDOW} اخیر، Storage برای نوشتن در فضای ذخیره‌سازی مجوز نگرفته است؛ دسترسی S3 را بررسی کنید."
elif timeout "$COMMAND_TIMEOUT_SECONDS" docker logs --since "$LOG_WINDOW" supabase-storage 2>&1 | grep -Eq 'ECONNREFUSED|S3Error|ENOTFOUND|EAI_AGAIN|ETIMEDOUT'; then
  alert_once 'storage-backend-unreachable' "در ${LOG_WINDOW} اخیر، Storage به فضای ذخیره‌سازی پشت‌صحنه متصل نشده است."
elif timeout "$COMMAND_TIMEOUT_SECONDS" docker logs --since "$LOG_WINDOW" supabase-storage 2>&1 | grep -Eq '"statusCode":500'; then
  alert_once 'storage-server-error' "در ${LOG_WINDOW} اخیر، Storage پاسخ خطای ۵xx داده است؛ لاگ Storage را بررسی کنید."
fi

IFS=',' read -r -a ssl_hosts <<< "$SSL_HOSTS"
for ssl_host in "${ssl_hosts[@]}"; do
  ssl_host="${ssl_host//[[:space:]]/}"
  [[ -n "$ssl_host" ]] || continue
  check_ssl_certificate "$ssl_host"
done

if [[ -n "${MONITOR_API_URL:-}" ]]; then
  api_status=''
  api_probe_error_raw=''
  for ((api_attempt = 1; api_attempt <= NETWORK_RETRY_ATTEMPTS; api_attempt++)); do
    api_probe_error_file="$(mktemp "${STATE_DIR}/api-probe.XXXXXX")"
    api_status="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' --max-time 15 "$MONITOR_API_URL" 2>"$api_probe_error_file" || true)"
    api_probe_error_raw="$(tr '\r\n' ' ' < "$api_probe_error_file" | sed -E 's/[[:space:]]+/ /g')"
    rm -f "$api_probe_error_file"
    if [[ "$api_status" =~ ^[1-4][0-9][0-9]$ ]]; then
      break
    fi
    if (( api_attempt < NETWORK_RETRY_ATTEMPTS )); then
      sleep "$NETWORK_RETRY_DELAY_SECONDS"
    fi
  done
  api_probe_error=''
  if [[ -n "$api_probe_error_raw" ]]; then
    case "$api_probe_error_raw" in
      *"timed out"*|*"Timeout"*) api_probe_error='timeout شبکه' ;;
      *"Could not resolve"*|*"resolve host"*) api_probe_error='خطای DNS' ;;
      *"SSL"*|*"certificate"*) api_probe_error='خطای TLS/SSL' ;;
      *"Connection refused"*|*"connect"*) api_probe_error='اتصال رد شد' ;;
      *) api_probe_error='خطای شبکه' ;;
    esac
  fi
  if [[ ! "$api_status" =~ ^[1-4][0-9][0-9]$ ]]; then
    api_details="HTTP ${api_status:-000}"
    if [[ -n "$api_probe_error" ]]; then
      api_details="${api_details}; curl: ${api_probe_error}"
    fi
    alert_once 'public-api-unreachable' "API عمومی در دسترس نیست یا پاسخ 5xx دارد (${api_details})."
  fi
fi

if [[ "$MEM_CRITICAL_PERCENT" =~ ^[1-9][0-9]*$ ]] && [[ -r /proc/meminfo ]]; then
  mem_percent="$(awk '
    /^MemTotal:/ { total = $2 }
    /^MemAvailable:/ { avail = $2 }
    END { if (total > 0 && avail >= 0) printf "%d", ((total - avail) * 100) / total }
  ' /proc/meminfo 2>/dev/null || true)"
  if [[ "$mem_percent" =~ ^[0-9]+$ ]] && (( mem_percent >= MEM_CRITICAL_PERCENT )); then
    alert_once 'memory-critical' "مصرف حافظه RAM سرور به ${mem_percent}% رسیده است."
  fi
fi

if [[ "$LOAD_MULTIPLIER" =~ ^[1-9][0-9]*$ ]] && [[ -r /proc/loadavg ]]; then
  cpu_cores="$(nproc 2>/dev/null || echo 1)"
  load_1m_int="$(awk '{ printf "%d", $1 * 100 }' /proc/loadavg 2>/dev/null || echo 0)"
  load_threshold_int=$((cpu_cores * LOAD_MULTIPLIER * 100))
  if [[ "$load_1m_int" =~ ^[0-9]+$ ]] && (( load_1m_int > load_threshold_int )); then
    load_1m_display="$(awk '{ print $1 }' /proc/loadavg 2>/dev/null || echo unknown)"
    alert_once 'cpu-load-high' "بار CPU سرور (۱ دقیقه) به ${load_1m_display} روی ${cpu_cores} هسته رسیده است."
  fi
fi

if [[ -n "$BACKUP_STATUS_FILE" ]] && [[ "$BACKUP_MAX_AGE_HOURS" =~ ^[1-9][0-9]*$ ]]; then
  if [[ ! -r "$BACKUP_STATUS_FILE" ]]; then
    alert_once 'backup-status-missing' "فایل وضعیت بکاپ (${BACKUP_STATUS_FILE}) پیدا نشد."
  else
    last_backup_epoch="$(awk -F'\t' 'NR == 1 { print $1 }' "$BACKUP_STATUS_FILE" 2>/dev/null || true)"
    now_epoch="$(date +%s)"
    max_age_seconds=$((BACKUP_MAX_AGE_HOURS * 3600))
    if [[ ! "$last_backup_epoch" =~ ^[0-9]+$ ]] || (( now_epoch - last_backup_epoch > max_age_seconds )); then
      alert_once 'backup-stale' "بیش از ${BACKUP_MAX_AGE_HOURS} ساعت از آخرین بکاپ موفق دیتابیس گذشته است."
    fi
  fi
fi

if [[ -n "${MONITOR_HEARTBEAT_URL:-}" ]]; then
  curl --fail --silent --show-error --max-time 15 "$MONITOR_HEARTBEAT_URL" >/dev/null || \
    alert_once 'heartbeat-failed' 'ارسال heartbeat به مانیتور بیرونی ناموفق بود.'
fi
