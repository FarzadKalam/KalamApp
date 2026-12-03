-- Concurrent indexes keep workflow logging and incoming messages writable.
create index concurrently if not exists idx_workflow_logs_org_module_record_created
 on public.workflow_logs(org_id,module_id,record_id,created_at desc);
create index concurrently if not exists idx_instagram_messages_org_conversation_cursor
 on public.instagram_messages(org_id,conversation_id,created_at desc,id desc);
notify pgrst,'reload schema';
