-- Phase 667: Supporting partial indexes for automated SaaS retention cleanup.
-- Ensures nightly public.run_saas_retention_cleanup(...) scans only expired finished rows
-- instead of sequential-scanning full queue and workflow log tables.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_workflow_event_queue_cleanup
  ON public.workflow_event_queue (status, created_at)
  WHERE status IN ('succeeded', 'failed');

CREATE INDEX IF NOT EXISTS idx_workflow_interval_jobs_cleanup
  ON public.workflow_interval_jobs (status, created_at)
  WHERE status IN ('succeeded', 'skipped', 'failed');

CREATE INDEX IF NOT EXISTS idx_workflow_logs_cleanup
  ON public.workflow_logs (status, created_at)
  WHERE status IN ('success', 'skipped', 'failed');

COMMIT;

ANALYZE public.workflow_event_queue;
ANALYZE public.workflow_interval_jobs;
ANALYZE public.workflow_logs;
