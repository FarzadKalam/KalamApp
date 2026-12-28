-- PostgREST emits ON CONFLICT (execution_run_key) without a predicate.
-- A regular unique index still admits multiple NULL keys for legacy logs.
begin;
set local lock_timeout = '3s';
create unique index if not exists uq_workflow_logs_execution_upsert
  on public.workflow_logs (execution_run_key);
drop index if exists public.uq_workflow_logs_execution_run_key;
notify pgrst, 'reload schema';
commit;
