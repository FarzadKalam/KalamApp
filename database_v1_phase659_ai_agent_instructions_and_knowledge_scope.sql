-- Phase 659: Per-agent access scoping for instructions and organization knowledge documents
-- Empty ai_agent_keys array ('{}') means the record is shared across all AI agents.

BEGIN;

ALTER TABLE public.instructions
  ADD COLUMN IF NOT EXISTS ai_agent_keys text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.org_documents
  ADD COLUMN IF NOT EXISTS ai_agent_keys text[] NOT NULL DEFAULT '{}'::text[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_instructions_ai_agent_keys_valid'
      AND conrelid = 'public.instructions'::regclass
  ) THEN
    ALTER TABLE public.instructions
      ADD CONSTRAINT chk_instructions_ai_agent_keys_valid
      CHECK (
        ai_agent_keys <@ ARRAY[
          'lead_orchestrator',
          'sales_leads',
          'purchase_supply',
          'customer_response',
          'hr_manager',
          'reservation',
          'project_process',
          'instagrammer',
          'system_guide'
        ]::text[]
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_org_documents_ai_agent_keys_valid'
      AND conrelid = 'public.org_documents'::regclass
  ) THEN
    ALTER TABLE public.org_documents
      ADD CONSTRAINT chk_org_documents_ai_agent_keys_valid
      CHECK (
        ai_agent_keys <@ ARRAY[
          'lead_orchestrator',
          'sales_leads',
          'purchase_supply',
          'customer_response',
          'hr_manager',
          'reservation',
          'project_process',
          'instagrammer',
          'system_guide'
        ]::text[]
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_instructions_org_ai_agent_keys
  ON public.instructions USING gin (ai_agent_keys);

CREATE INDEX IF NOT EXISTS idx_org_documents_org_ai_agent_keys
  ON public.org_documents USING gin (ai_agent_keys);

COMMENT ON COLUMN public.instructions.ai_agent_keys IS 'فهرست کلید ایجنت‌های مجاز به استفاده از این دستورالعمل در هوش مصنوعی. آرایه خالی به معنی دسترسی مشترک برای همه ایجنت‌ها است.';
COMMENT ON COLUMN public.org_documents.ai_agent_keys IS 'فهرست کلید ایجنت‌های مجاز به استفاده از این سند دانش سازمان در هوش مصنوعی. آرایه خالی به معنی دسترسی مشترک برای همه ایجنت‌ها است.';

COMMIT;
