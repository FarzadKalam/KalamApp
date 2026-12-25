-- Phase 677: Safely soft-archive noisy legacy auto-captured AI memories (source = 'ai').
-- Preserves 100% of manual user memories (source = 'manual') and all Memory v2 entries.
-- Strictly idempotent and non-destructive (sets status = 'archived', never hard-deletes).

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ai_user_memories'
      AND column_name = 'status'
  ) THEN
    -- Archive only legacy regex-captured rows (memory_key prefixed with 'assistant:')
    -- or AI-sourced rows that look like transient queries/questions or exceed v2 concise length.
    UPDATE public.ai_user_memories
    SET status = 'archived',
        updated_at = now()
    WHERE source = 'ai'
      AND status = 'active'
      AND (
        memory_key LIKE 'assistant:%'
        OR char_length(btrim(content)) > 240
        OR content ~* '(\?|؟|چقدر|چندتا|نشون\s*بده|نشان\s*بده|بیار|بفرست|فاکتور\s*بزن|حذف\s*کن|ثبت\s*کن)'
      );
  END IF;
END $$;

COMMIT;
