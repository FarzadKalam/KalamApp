-- Phase 676: AI Memory v2 (structured, relevance-filtered, Mem0-style reconciliation)
-- and Atomic Org AI Credit Reservations (with TTL auto-expiry & fail-safe settlement).
-- Strictly idempotent, fail-closed RLS, search_path=public on all security definer RPCs.

BEGIN;

-- ============================================================================
-- 1. Upgrade public.ai_user_memories to Memory v2 (100% backward-compatible)
-- ============================================================================

ALTER TABLE public.ai_user_memories
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'preference',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS confidence numeric(3,2) NOT NULL DEFAULT 0.90,
  ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS usage_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_used_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS superseded_by uuid REFERENCES public.ai_user_memories(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_memories_scope_check'
  ) THEN
    ALTER TABLE public.ai_user_memories
      ADD CONSTRAINT ai_user_memories_scope_check CHECK (scope IN ('user', 'org'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_memories_category_check'
  ) THEN
    ALTER TABLE public.ai_user_memories
      ADD CONSTRAINT ai_user_memories_category_check
      CHECK (category IN ('preference', 'workflow_rule', 'terminology', 'correction'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_memories_status_check'
  ) THEN
    ALTER TABLE public.ai_user_memories
      ADD CONSTRAINT ai_user_memories_status_check
      CHECK (status IN ('active', 'superseded', 'archived'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ai_user_memories_confidence_check'
  ) THEN
    ALTER TABLE public.ai_user_memories
      ADD CONSTRAINT ai_user_memories_confidence_check
      CHECK (confidence >= 0 AND confidence <= 1);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_user_memories_org_scope_status
  ON public.ai_user_memories (org_id, scope, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_user_memories_org_user_active
  ON public.ai_user_memories (org_id, user_id, updated_at DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_ai_user_memories_keywords_gin
  ON public.ai_user_memories USING gin (keywords);

-- Ensure RLS is enabled and fail-closed on ai_user_memories
ALTER TABLE public.ai_user_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_user_memories_select_policy ON public.ai_user_memories;
CREATE POLICY ai_user_memories_select_policy ON public.ai_user_memories
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND (
      scope = 'org'
      OR user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS ai_user_memories_insert_policy ON public.ai_user_memories;
CREATE POLICY ai_user_memories_insert_policy ON public.ai_user_memories
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
    AND scope = 'user'
  );

DROP POLICY IF EXISTS ai_user_memories_update_policy ON public.ai_user_memories;
CREATE POLICY ai_user_memories_update_policy ON public.ai_user_memories
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
    AND scope = 'user'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
    AND scope = 'user'
  );

DROP POLICY IF EXISTS ai_user_memories_delete_policy ON public.ai_user_memories;
CREATE POLICY ai_user_memories_delete_policy ON public.ai_user_memories
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
    AND scope = 'user'
  );

-- ============================================================================
-- 2. Atomic Org AI Credit Reservations (with automatic TTL expiry)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.org_ai_credit_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  ref_key text NOT NULL,
  reserved_irt numeric NOT NULL DEFAULT 0 CHECK (reserved_irt >= 0),
  actual_cost_irt numeric CHECK (actual_cost_irt IS NULL OR actual_cost_irt >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'released', 'expired')),
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT org_ai_credit_reservations_org_ref_unique UNIQUE (org_id, ref_key)
);

CREATE INDEX IF NOT EXISTS idx_org_ai_credit_reservations_org_active
  ON public.org_ai_credit_reservations (org_id, expires_at)
  WHERE status = 'active';

ALTER TABLE public.org_ai_credit_reservations ENABLE ROW LEVEL SECURITY;

-- Service-role-only operational table; authenticated users can only read their own org's rows.
DROP POLICY IF EXISTS org_ai_credit_reservations_select_policy ON public.org_ai_credit_reservations;
CREATE POLICY org_ai_credit_reservations_select_policy ON public.org_ai_credit_reservations
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id());

-- Atomic reservation RPC: auto-releases expired reservations first so crashed workers never lock balance.
-- If an org has no wallet row yet, returns status='no_wallet' so work is never broken.
CREATE OR REPLACE FUNCTION public.reserve_org_ai_credit(
  p_org_id uuid,
  p_ref_key text,
  p_amount_irt numeric,
  p_ttl_seconds integer DEFAULT 300
)
RETURNS TABLE (
  status text,
  reserved_irt numeric,
  available_after_irt numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.org_ai_wallets%ROWTYPE;
  v_amount numeric := GREATEST(0, CEIL(COALESCE(p_amount_irt, 0)));
  v_ttl integer := GREATEST(30, LEAST(3600, COALESCE(p_ttl_seconds, 300)));
  v_expired_sum numeric := 0;
  v_existing public.org_ai_credit_reservations%ROWTYPE;
  v_available numeric := 0;
BEGIN
  IF p_org_id IS NULL OR NULLIF(BTRIM(COALESCE(p_ref_key, '')), '') IS NULL OR v_amount <= 0 THEN
    RETURN QUERY SELECT 'bypassed'::text, 0::numeric, NULL::numeric;
    RETURN;
  END IF;

  SELECT * INTO v_wallet
  FROM public.org_ai_wallets
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'no_wallet'::text, 0::numeric, NULL::numeric;
    RETURN;
  END IF;

  -- Expire stale reservations atomically before checking available balance.
  WITH expired AS (
    UPDATE public.org_ai_credit_reservations r
    SET status = 'expired', updated_at = now()
    WHERE r.org_id = p_org_id
      AND r.status = 'active'
      AND r.expires_at <= now()
    RETURNING r.reserved_irt
  )
  SELECT COALESCE(SUM(expired.reserved_irt), 0) INTO v_expired_sum FROM expired;

  IF v_expired_sum > 0 THEN
    v_wallet.reserved_irt := GREATEST(0, COALESCE(v_wallet.reserved_irt, 0) - v_expired_sum);
    UPDATE public.org_ai_wallets
    SET reserved_irt = v_wallet.reserved_irt, updated_at = now()
    WHERE id = v_wallet.id;
  END IF;

  -- Idempotency: if the same ref_key is already active, return it.
  SELECT * INTO v_existing
  FROM public.org_ai_credit_reservations
  WHERE org_id = p_org_id AND ref_key = p_ref_key;

  IF FOUND AND v_existing.status = 'active' THEN
    v_available := GREATEST(0, COALESCE(v_wallet.balance_irt, 0) + COALESCE(v_wallet.included_quota_irt, 0) - COALESCE(v_wallet.reserved_irt, 0));
    RETURN QUERY SELECT 'reserved'::text, v_existing.reserved_irt, v_available;
    RETURN;
  END IF;

  IF COALESCE(v_wallet.status, 'active') <> 'active' THEN
    RETURN QUERY SELECT 'blocked'::text, 0::numeric, 0::numeric;
    RETURN;
  END IF;

  v_available := GREATEST(0, COALESCE(v_wallet.balance_irt, 0) + COALESCE(v_wallet.included_quota_irt, 0) - COALESCE(v_wallet.reserved_irt, 0));
  IF v_available < v_amount THEN
    RETURN QUERY SELECT 'insufficient'::text, 0::numeric, v_available;
    RETURN;
  END IF;

  INSERT INTO public.org_ai_credit_reservations (org_id, ref_key, reserved_irt, status, expires_at)
  VALUES (p_org_id, p_ref_key, v_amount, 'active', now() + make_interval(secs => v_ttl))
  ON CONFLICT (org_id, ref_key) DO UPDATE
    SET reserved_irt = EXCLUDED.reserved_irt,
        status = 'active',
        expires_at = EXCLUDED.expires_at,
        actual_cost_irt = NULL,
        updated_at = now();

  UPDATE public.org_ai_wallets
  SET reserved_irt = COALESCE(reserved_irt, 0) + v_amount,
      updated_at = now()
  WHERE id = v_wallet.id;

  RETURN QUERY SELECT 'reserved'::text, v_amount, GREATEST(0, v_available - v_amount);
END;
$$;

-- Atomic settlement RPC: releases reservation and debits actual cost cleanly (never throws on slight overrun).
CREATE OR REPLACE FUNCTION public.settle_org_ai_credit_reservation(
  p_org_id uuid,
  p_ref_key text,
  p_actual_cost_irt numeric
)
RETURNS TABLE (
  released_reserved_irt numeric,
  remaining_balance_irt numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.org_ai_wallets%ROWTYPE;
  v_res public.org_ai_credit_reservations%ROWTYPE;
  v_actual numeric := GREATEST(0, CEIL(COALESCE(p_actual_cost_irt, 0)));
  v_release numeric := 0;
  v_next_balance numeric := 0;
  v_next_included numeric := 0;
  v_rem numeric := 0;
BEGIN
  IF p_org_id IS NULL THEN
    RETURN QUERY SELECT 0::numeric, NULL::numeric;
    RETURN;
  END IF;

  SELECT * INTO v_wallet
  FROM public.org_ai_wallets
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 0::numeric, NULL::numeric;
    RETURN;
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_ref_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_res
    FROM public.org_ai_credit_reservations
    WHERE org_id = p_org_id AND ref_key = p_ref_key
    FOR UPDATE;

    IF FOUND AND v_res.status = 'active' THEN
      v_release := COALESCE(v_res.reserved_irt, 0);
      UPDATE public.org_ai_credit_reservations
      SET status = CASE WHEN v_actual > 0 THEN 'settled' ELSE 'released' END,
          actual_cost_irt = v_actual,
          updated_at = now()
      WHERE id = v_res.id;
    END IF;
  END IF;

  v_next_balance := COALESCE(v_wallet.balance_irt, 0);
  v_next_included := COALESCE(v_wallet.included_quota_irt, 0);

  IF v_actual > 0 THEN
    IF v_next_balance >= v_actual THEN
      v_next_balance := v_next_balance - v_actual;
    ELSE
      v_rem := v_actual - GREATEST(0, v_next_balance);
      v_next_balance := 0;
      v_next_included := GREATEST(0, v_next_included - v_rem);
    END IF;
  END IF;

  UPDATE public.org_ai_wallets
  SET balance_irt = v_next_balance,
      included_quota_irt = v_next_included,
      reserved_irt = GREATEST(0, COALESCE(reserved_irt, 0) - v_release),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'last_ai_charge_irt', v_actual,
        'last_ai_charge_at', now()
      ),
      updated_at = now()
  WHERE id = v_wallet.id;

  RETURN QUERY SELECT v_release, GREATEST(0, v_next_balance + v_next_included);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_org_ai_credit(uuid, text, numeric, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_org_ai_credit(uuid, text, numeric, integer) TO service_role;

REVOKE ALL ON FUNCTION public.settle_org_ai_credit_reservation(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_org_ai_credit_reservation(uuid, text, numeric) TO service_role;

COMMIT;
