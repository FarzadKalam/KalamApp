#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Polls public.system_backup_jobs inside PostgreSQL and syncs backup files in BACKUP_DIR
# to public.system_backups so the SaaS Admin UI (/taze-system/backups) stays up to date.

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
BACKUP_SCRIPT="${BACKUP_SCRIPT:-/usr/local/sbin/kalamapp-backup-postgres}"
RESTORE_TEST_SCRIPT="${RESTORE_TEST_SCRIPT:-/usr/local/sbin/kalamapp-test-backup-restore}"
BACKUP_S3_URI="${BACKUP_S3_URI:-}"
BACKUP_RCLONE_DEST="${BACKUP_RCLONE_DEST:-}"

LOCK_FILE="/var/lib/kalamapp-monitor/backup-worker.lockfile"
LOCK_DIR="/var/lib/kalamapp-monitor/backup-worker.lock"
mkdir -p "$BACKUP_DIR" "$(dirname "$LOCK_FILE")"
if [[ -d "$LOCK_DIR" ]] && find "$LOCK_DIR" -maxdepth 0 -mmin +30 2>/dev/null | grep -q .; then
  rmdir "$LOCK_DIR" 2>/dev/null || rm -rf "$LOCK_DIR"
fi
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    exit 0
  fi
else
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    exit 0
  fi
  trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
fi

sql_escape() {
  local val="${1:-}"
  printf "%s" "${val//\'/\'\'}"
}

run_psql() {
  docker exec -i "$BACKUP_DB_CONTAINER" psql -U "$BACKUP_DB_USER" -d "$BACKUP_DB_NAME" -v ON_ERROR_STOP=1 "$@"
}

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

storage_target="local"
if [[ "${BACKUP_USE_STORAGE_S3_ENV:-true}" == "true" || -n "$BACKUP_S3_URI" || -n "$BACKUP_RCLONE_DEST" ]]; then
  storage_target="local+offsite"
fi

# Exit quietly if migration 675 has not been applied yet.
has_table="$(run_psql -tAc "SELECT to_regclass('public.system_backups') IS NOT NULL;" | tr -d '[:space:]')"
if [[ "$has_table" != "t" ]]; then
  exit 0
fi

# 1. Sync local dump files into public.system_backups.
present_names=""
while IFS= read -r dump_path; do
  [[ -n "$dump_path" && -f "$dump_path" ]] || continue
  base_name="$(basename "$dump_path")"
  [[ "$base_name" =~ ^[a-zA-Z0-9._-]+\.dump$ ]] || continue
  size_bytes="$(stat -c%s "$dump_path")"
  sha_val=""
  if [[ -r "${dump_path}.sha256" ]]; then
    sha_val="$(awk '{ print $1 }' "${dump_path}.sha256" | head -n 1 | tr -d '[:space:]')"
  fi
  backup_type="scheduled"
  if [[ "$base_name" == *"_manual_"* ]]; then
    backup_type="manual"
  elif [[ "$base_name" == *"_prerestore_"* ]]; then
    backup_type="pre_restore"
  fi
  created_epoch="$(stat -c%Y "$dump_path")"
  esc_name="$(sql_escape "$base_name")"
  esc_sha="$(sql_escape "$sha_val")"
  run_psql >/dev/null <<SQL
INSERT INTO public.system_backups (backup_name, backup_type, storage_target, size_bytes, sha256, status, created_at, updated_at)
VALUES ('${esc_name}', '${backup_type}', '${storage_target}', ${size_bytes}, NULLIF('${esc_sha}', ''), 'available', to_timestamp(${created_epoch}), now())
ON CONFLICT (backup_name) DO UPDATE
SET size_bytes = EXCLUDED.size_bytes,
    sha256 = COALESCE(EXCLUDED.sha256, public.system_backups.sha256),
    storage_target = EXCLUDED.storage_target,
    status = 'available',
    updated_at = now();
SQL
  if [[ -n "$present_names" ]]; then
    present_names="${present_names},'${esc_name}'"
  else
    present_names="'${esc_name}'"
  fi
done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${BACKUP_DB_NAME}_*.dump" | sort)

if [[ -n "$present_names" ]]; then
  run_psql >/dev/null <<SQL
UPDATE public.system_backups
   SET status = 'missing', updated_at = now()
 WHERE status = 'available'
   AND backup_name NOT IN (${present_names});
SQL
else
  run_psql >/dev/null <<SQL
UPDATE public.system_backups
   SET status = 'missing', updated_at = now()
 WHERE status = 'available';
SQL
fi

# 2. Claim at most one pending job atomically.
job_row="$(run_psql -tAF $'\t' <<'SQL'
WITH claimed AS (
  SELECT id
    FROM public.system_backup_jobs
   WHERE status = 'pending'
   ORDER BY requested_at ASC
   LIMIT 1
   FOR UPDATE SKIP LOCKED
)
UPDATE public.system_backup_jobs j
   SET status = 'running',
       started_at = now()
  FROM claimed
 WHERE j.id = claimed.id
RETURNING j.id, j.job_type, COALESCE(j.target_backup_id::text, ''), COALESCE(j.confirmation_phrase, '');
SQL
)"

[[ -n "$job_row" ]] || exit 0
IFS=$'\t' read -r job_id job_type target_id confirm_phrase <<< "$job_row"

finish_job() {
  local status="$1"
  local summary="$2"
  local err="$3"
  local esc_summary esc_err
  esc_summary="$(sql_escape "$summary")"
  esc_err="$(sql_escape "$err")"
  run_psql >/dev/null <<SQL
UPDATE public.system_backup_jobs
   SET status = '${status}',
       finished_at = now(),
       result_summary = NULLIF('${esc_summary}', ''),
       error_message = NULLIF('${esc_err}', '')
 WHERE id = '${job_id}'::uuid;
SQL
}

case "$job_type" in
  backup_now)
    if out="$("$BACKUP_SCRIPT" 2>&1)"; then
      latest_name="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${BACKUP_DB_NAME}_*.dump" | sort | tail -n 1 | xargs -r basename || true)"
      latest_path="${BACKUP_DIR}/${latest_name}"
      if [[ -n "$latest_name" && -f "$latest_path" ]]; then
        sz="$(stat -c%s "$latest_path")"
        sha=""
        [[ -r "${latest_path}.sha256" ]] && sha="$(awk '{ print $1 }' "${latest_path}.sha256" | head -n 1 | tr -d '[:space:]')"
        run_psql >/dev/null -c "INSERT INTO public.system_backups (backup_name, backup_type, storage_target, size_bytes, sha256, status) VALUES ('$(sql_escape "$latest_name")', 'manual', '${storage_target}', ${sz}, NULLIF('$(sql_escape "$sha")', ''), 'available') ON CONFLICT (backup_name) DO UPDATE SET backup_type = 'manual', size_bytes = EXCLUDED.size_bytes, sha256 = COALESCE(EXCLUDED.sha256, public.system_backups.sha256), status = 'available', updated_at = now();" || true
      fi
      finish_job "succeeded" "بکاپ جدید با موفقیت ایجاد شد." ""
    else
      finish_job "failed" "" "$(printf '%s' "$out" | tail -c 800)"
    fi
    ;;

  verify_restore)
    backup_name="$(run_psql -tAc "SELECT backup_name FROM public.system_backups WHERE id = '${target_id}'::uuid;" | tr -d '[:space:]')"
    if [[ -z "$backup_name" || ! "$backup_name" =~ ^[a-zA-Z0-9._-]+\.dump$ || ! -r "${BACKUP_DIR}/${backup_name}" ]]; then
      finish_job "failed" "" "فایل بکاپ انتخاب‌شده روی سرور پیدا نشد."
      exit 0
    fi
    if out="$("$RESTORE_TEST_SCRIPT" "${BACKUP_DIR}/${backup_name}" 2>&1)"; then
      esc_out="$(sql_escape "$(printf '%s' "$out" | tail -c 400)")"
      run_psql >/dev/null -c "UPDATE public.system_backups SET verify_status = 'verified', verified_at = now(), verify_summary = '${esc_out}', last_error = NULL, updated_at = now() WHERE id = '${target_id}'::uuid;"
      finish_job "succeeded" "آزمایش بازیابی روی دیتابیس موقت با موفقیت انجام شد." ""
    else
      esc_err="$(sql_escape "$(printf '%s' "$out" | tail -c 800)")"
      run_psql >/dev/null -c "UPDATE public.system_backups SET verify_status = 'failed', verified_at = now(), last_error = '${esc_err}', updated_at = now() WHERE id = '${target_id}'::uuid;"
      finish_job "failed" "" "$(printf '%s' "$out" | tail -c 800)"
    fi
    ;;

  restore)
    if [[ "$confirm_phrase" != "RESTORE" ]]; then
      finish_job "failed" "" "عبارت تأیید بازگردانی نامعتبر است."
      exit 0
    fi
    backup_name="$(run_psql -tAc "SELECT backup_name FROM public.system_backups WHERE id = '${target_id}'::uuid;" | tr -d '[:space:]')"
    target_path="${BACKUP_DIR}/${backup_name}"
    if [[ -z "$backup_name" || ! "$backup_name" =~ ^[a-zA-Z0-9._-]+\.dump$ || ! -r "$target_path" ]]; then
      finish_job "failed" "" "فایل بکاپ انتخاب‌شده روی سرور پیدا نشد."
      exit 0
    fi

    # Verify checksum before touching the live database.
    if [[ -r "${target_path}.sha256" ]]; then
      if ! (cd "$BACKUP_DIR" && sha256sum -c "$(basename "${target_path}.sha256")") >/dev/null 2>&1; then
        finish_job "failed" "" "بررسی سلامت فایل (SHA-256) ناموفق بود؛ بازگردانی لغو شد."
        exit 0
      fi
    fi

    # Always take a fresh pre-restore safety backup before applying restore.
    if ! safety_out="$("$BACKUP_SCRIPT" 2>&1)"; then
      finish_job "failed" "" "بکاپ ایمنی پیش از بازگردانی ناموفق بود؛ عملیات لغو شد. $(printf '%s' "$safety_out" | tail -c 400)"
      exit 0
    fi
    safety_name="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${BACKUP_DB_NAME}_*.dump" | sort | tail -n 1 | xargs -r basename || true)"
    if [[ -n "$safety_name" && -f "${BACKUP_DIR}/${safety_name}" ]]; then
      sz="$(stat -c%s "${BACKUP_DIR}/${safety_name}")"
      sha=""
      [[ -r "${BACKUP_DIR}/${safety_name}.sha256" ]] && sha="$(awk '{ print $1 }' "${BACKUP_DIR}/${safety_name}.sha256" | head -n 1 | tr -d '[:space:]')"
      run_psql >/dev/null -c "INSERT INTO public.system_backups (backup_name, backup_type, storage_target, size_bytes, sha256, status) VALUES ('$(sql_escape "$safety_name")', 'pre_restore', '${storage_target}', ${sz}, NULLIF('$(sql_escape "$sha")', ''), 'available') ON CONFLICT (backup_name) DO UPDATE SET backup_type = 'pre_restore', size_bytes = EXCLUDED.size_bytes, sha256 = COALESCE(EXCLUDED.sha256, public.system_backups.sha256), status = 'available', updated_at = now();" || true
    fi

    send_bale_alert "⚠️ Kalamapp restore started\nشروع بازگردانی بکاپ ${backup_name} روی دیتابیس اصلی.\nزمان: $(date -Is)"
    if restore_out="$(docker exec -i "$BACKUP_DB_CONTAINER" pg_restore -U "$BACKUP_DB_USER" -d "$BACKUP_DB_NAME" --clean --if-exists --no-owner --no-acl < "$target_path" 2>&1)"; then
      finish_job "succeeded" "بازگردانی بکاپ با موفقیت انجام شد." ""
      send_bale_alert "✅ Kalamapp restore finished\nبازگردانی بکاپ ${backup_name} کامل شد.\nزمان: $(date -Is)"
    else
      finish_job "failed" "" "بازگردانی با خطا مواجه شد (بکاپ ایمنی پیش از عملیات گرفته شده است). $(printf '%s' "$restore_out" | tail -c 600)"
      send_bale_alert "🚨 Kalamapp restore finished with errors\nبازگردانی بکاپ ${backup_name} با خطا مواجه شد. بکاپ ایمنی موجود است.\nزمان: $(date -Is)"
    fi
    ;;
esac
