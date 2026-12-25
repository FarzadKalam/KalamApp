// Atomic, fail-open-when-unconfigured AI credit reservation & soft task cost guardrails.
// Pure TypeScript (no @ts-nocheck) compatible with both Deno Edge Runtime and Node Vitest.

export type TaskCostBudgetMode = 'advisory' | 'soft_stop';

export type TaskCostBudgetConfig = {
  /** Optional per-task budget in IRT. Null/undefined/<=0 means unlimited (never blocks work). */
  maxCostIrt?: number | null;
  /** 'advisory' logs a warning and continues; 'soft_stop' stops further optional tool rounds but keeps partial answer. */
  mode?: TaskCostBudgetMode;
};

export type TaskCostBudgetEvaluation = {
  configured: boolean;
  exceeded: boolean;
  shouldStopFurtherRounds: boolean;
  spentIrt: number;
  maxCostIrt: number | null;
  remainingIrt: number | null;
  warningFa: string | null;
};

export const evaluateTaskCostBudget = (params: {
  spentIrt: number;
  budget?: TaskCostBudgetConfig | null;
}): TaskCostBudgetEvaluation => {
  const spent = Number.isFinite(params.spentIrt) ? Math.max(0, Math.ceil(params.spentIrt)) : 0;
  const rawMax = params.budget?.maxCostIrt;
  const maxCostIrt = typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0 ? Math.ceil(rawMax) : null;
  if (maxCostIrt === null) {
    return {
      configured: false,
      exceeded: false,
      shouldStopFurtherRounds: false,
      spentIrt: spent,
      maxCostIrt: null,
      remainingIrt: null,
      warningFa: null,
    };
  }
  const exceeded = spent >= maxCostIrt;
  const mode: TaskCostBudgetMode = params.budget?.mode === 'soft_stop' ? 'soft_stop' : 'advisory';
  const remainingIrt = Math.max(0, maxCostIrt - spent);
  return {
    configured: true,
    exceeded,
    shouldStopFurtherRounds: exceeded && mode === 'soft_stop',
    spentIrt: spent,
    maxCostIrt,
    remainingIrt,
    warningFa: exceeded
      ? `هزینهٔ این اجرا (${spent.toLocaleString('fa-IR')} تومان) به سقف پیشنهادی (${maxCostIrt.toLocaleString('fa-IR')} تومان) رسید.`
      : null,
  };
};

export type CreditReservationStatus = 'reserved' | 'insufficient' | 'bypassed' | 'error';

export type CreditReservationResult = {
  status: CreditReservationStatus;
  refKey: string;
  reservedIrt: number;
  availableAfterIrt: number | null;
  reason?: string;
};

export type CreditSettlementResult = {
  settled: boolean;
  refKey: string;
  actualCostIrt: number;
  releasedReservedIrt: number;
  remainingBalanceIrt: number | null;
  bypassed?: boolean;
};

export type RpcInvoker = (fnName: string, payload: Record<string, unknown>) => Promise<unknown>;

export type CreditReservationClient = {
  reserve: (input: {
    orgId: string;
    refKey: string;
    estimatedIrt: number;
    ttlSeconds?: number;
  }) => Promise<CreditReservationResult>;
  settle: (input: {
    orgId: string;
    refKey: string;
    actualCostIrt: number;
  }) => Promise<CreditSettlementResult>;
  release: (input: { orgId: string; refKey: string }) => Promise<CreditSettlementResult>;
};

const isMissingRpcError = (error: unknown): boolean => {
  const msg = String((error as { message?: unknown })?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function')
    || msg.includes('pgrst202')
    || msg.includes('42883')
    || msg.includes('does not exist')
  );
};

const asRecord = (value: unknown): Record<string, unknown> => {
  if (Array.isArray(value) && value[0] && typeof value[0] === 'object') {
    return value[0] as Record<string, unknown>;
  }
  if (value && typeof value === 'object') return value as Record<string, unknown>;
  return {};
};

const toNumOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Wraps atomic PostgreSQL credit reservation RPCs with safe non-blocking fallbacks:
 * - If estimatedIrt <= 0 or orgId is empty: bypasses cleanly.
 * - If the DB migration hasn't been applied yet (missing RPC): bypasses cleanly instead of breaking requests.
 * - If an org has no wallet row yet: RPC returns status='no_wallet' -> bypassed (never breaks unbilled/trial orgs).
 * - Settlement always releases the full reservation and debits actual cost atomically.
 */
export const createCreditReservationClient = (invokeRpc: RpcInvoker): CreditReservationClient => {
  const reserve: CreditReservationClient['reserve'] = async ({ orgId, refKey, estimatedIrt, ttlSeconds = 300 }) => {
    const cleanOrgId = String(orgId || '').trim();
    const cleanRef = String(refKey || '').trim();
    const amount = Math.max(0, Math.ceil(Number(estimatedIrt || 0)));
    if (!cleanOrgId || !cleanRef || amount <= 0) {
      return { status: 'bypassed', refKey: cleanRef, reservedIrt: 0, availableAfterIrt: null, reason: 'zero_or_missing_input' };
    }
    try {
      const raw = await invokeRpc('reserve_org_ai_credit', {
        p_org_id: cleanOrgId,
        p_ref_key: cleanRef,
        p_amount_irt: amount,
        p_ttl_seconds: Math.max(30, Math.min(3600, Math.floor(ttlSeconds))),
      });
      const row = asRecord(raw);
      const statusRaw = String(row.status || '').toLowerCase();
      if (statusRaw === 'no_wallet' || statusRaw === 'bypassed') {
        return {
          status: 'bypassed',
          refKey: cleanRef,
          reservedIrt: 0,
          availableAfterIrt: toNumOrNull(row.available_after_irt),
          reason: statusRaw,
        };
      }
      if (statusRaw === 'insufficient' || statusRaw === 'blocked') {
        return {
          status: 'insufficient',
          refKey: cleanRef,
          reservedIrt: 0,
          availableAfterIrt: toNumOrNull(row.available_after_irt),
          reason: statusRaw,
        };
      }
      return {
        status: 'reserved',
        refKey: cleanRef,
        reservedIrt: toNumOrNull(row.reserved_irt) ?? amount,
        availableAfterIrt: toNumOrNull(row.available_after_irt),
      };
    } catch (error) {
      if (isMissingRpcError(error)) {
        return { status: 'bypassed', refKey: cleanRef, reservedIrt: 0, availableAfterIrt: null, reason: 'rpc_not_deployed' };
      }
      return {
        status: 'error',
        refKey: cleanRef,
        reservedIrt: 0,
        availableAfterIrt: null,
        reason: String((error as { message?: unknown })?.message || 'reservation_failed').slice(0, 160),
      };
    }
  };

  const settle: CreditReservationClient['settle'] = async ({ orgId, refKey, actualCostIrt }) => {
    const cleanOrgId = String(orgId || '').trim();
    const cleanRef = String(refKey || '').trim();
    const actual = Math.max(0, Math.ceil(Number(actualCostIrt || 0)));
    if (!cleanOrgId || !cleanRef) {
      return { settled: false, refKey: cleanRef, actualCostIrt: actual, releasedReservedIrt: 0, remainingBalanceIrt: null, bypassed: true };
    }
    try {
      const raw = await invokeRpc('settle_org_ai_credit_reservation', {
        p_org_id: cleanOrgId,
        p_ref_key: cleanRef,
        p_actual_cost_irt: actual,
      });
      const row = asRecord(raw);
      return {
        settled: true,
        refKey: cleanRef,
        actualCostIrt: actual,
        releasedReservedIrt: toNumOrNull(row.released_reserved_irt) ?? 0,
        remainingBalanceIrt: toNumOrNull(row.remaining_balance_irt),
      };
    } catch (error) {
      if (isMissingRpcError(error)) {
        return { settled: false, refKey: cleanRef, actualCostIrt: actual, releasedReservedIrt: 0, remainingBalanceIrt: null, bypassed: true };
      }
      return { settled: false, refKey: cleanRef, actualCostIrt: actual, releasedReservedIrt: 0, remainingBalanceIrt: null };
    }
  };

  const release: CreditReservationClient['release'] = (input) =>
    settle({ orgId: input.orgId, refKey: input.refKey, actualCostIrt: 0 });

  return { reserve, settle, release };
};
