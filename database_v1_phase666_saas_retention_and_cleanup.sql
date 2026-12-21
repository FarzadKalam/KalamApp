-- Phase 666: Automated SaaS retention & cleanup for operational queues, workflow logs,
-- cron history, and expired recycle bin records.
-- Keeps active data intact and uses bounded batches to prevent WAL/lock spikes.

BEGIN;

CREATE OR REPLACE FUNCTION public.run_saas_retention_cleanup(
  p_batch_size integer DEFAULT 10000,
  p_max_batches_per_table integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_batch_size integer := greatest(100, least(coalesce(p_batch_size, 10000), 50000));
  v_max_batches integer := greatest(1, least(coalesce(p_max_batches_per_table, 10), 200));
  v_step integer;
  v_deleted integer;
  v_event_queue_succeeded integer := 0;
  v_event_queue_failed integer := 0;
  v_workflow_logs_ok integer := 0;
  v_workflow_logs_failed integer := 0;
  v_interval_jobs_ok integer := 0;
  v_interval_jobs_failed integer := 0;
  v_cron_history integer := 0;
  v_recycle_bin integer := 0;
BEGIN
  -- 1) workflow_event_queue: succeeded > 7d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_event_queue
      WHERE status = 'succeeded' AND created_at < now() - interval '7 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_event_queue q USING doomed d WHERE q.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_event_queue_succeeded := v_event_queue_succeeded + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 2) workflow_event_queue: failed > 30d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_event_queue
      WHERE status = 'failed' AND created_at < now() - interval '30 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_event_queue q USING doomed d WHERE q.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_event_queue_failed := v_event_queue_failed + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 3) workflow_logs: success / skipped > 30d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_logs
      WHERE status IN ('success', 'skipped') AND created_at < now() - interval '30 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_logs l USING doomed d WHERE l.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_workflow_logs_ok := v_workflow_logs_ok + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 4) workflow_logs: failed > 90d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_logs
      WHERE status = 'failed' AND created_at < now() - interval '90 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_logs l USING doomed d WHERE l.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_workflow_logs_failed := v_workflow_logs_failed + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 5) workflow_interval_jobs: succeeded / skipped > 14d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_interval_jobs
      WHERE status IN ('succeeded', 'skipped') AND created_at < now() - interval '14 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_interval_jobs j USING doomed d WHERE j.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_interval_jobs_ok := v_interval_jobs_ok + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 6) workflow_interval_jobs: failed > 30d
  FOR v_step IN 1..v_max_batches LOOP
    WITH doomed AS (
      SELECT id FROM public.workflow_interval_jobs
      WHERE status = 'failed' AND created_at < now() - interval '30 days'
      LIMIT v_batch_size
    )
    DELETE FROM public.workflow_interval_jobs j USING doomed d WHERE j.id = d.id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    v_interval_jobs_failed := v_interval_jobs_failed + v_deleted;
    EXIT WHEN v_deleted < v_batch_size;
  END LOOP;

  -- 7) cron.job_run_details > 14d
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
    DELETE FROM cron.job_run_details WHERE start_time < now() - interval '14 days';
    GET DIAGNOSTICS v_cron_history = ROW_COUNT;
  END IF;

  -- 8) Expired recycle bin records (changelogs are preserved separately by policy)
  IF to_regprocedure('public.purge_expired_recycle_bin_records()') IS NOT NULL THEN
    SELECT coalesce(public.purge_expired_recycle_bin_records(), 0) INTO v_recycle_bin;
  END IF;

  RETURN jsonb_build_object(
    'event_queue_succeeded_deleted', v_event_queue_succeeded,
    'event_queue_failed_deleted', v_event_queue_failed,
    'workflow_logs_ok_deleted', v_workflow_logs_ok,
    'workflow_logs_failed_deleted', v_workflow_logs_failed,
    'interval_jobs_ok_deleted', v_interval_jobs_ok,
    'interval_jobs_failed_deleted', v_interval_jobs_failed,
    'cron_history_deleted', v_cron_history,
    'recycle_bin_purged', v_recycle_bin,
    'ran_at', now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.run_saas_retention_cleanup(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_saas_retention_cleanup(integer, integer) TO service_role;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'saas-retention-cleanup';
    PERFORM cron.schedule(
      'saas-retention-cleanup',
      '45 2 * * *',
      'select public.run_saas_retention_cleanup(10000, 15);'
    );
  END IF;
END $cron$;

COMMIT;
