// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isResourceAllowedForAgents, normalizeAgentKeyList } from './ai-knowledge-scope';

describe('AI knowledge & instruction agent scoping', () => {
  it('treats empty ai_agent_keys as shared across all AI agents', () => {
    expect(isResourceAllowedForAgents([], ['sales_leads'])).toBe(true);
    expect(isResourceAllowedForAgents([], ['customer_response'])).toBe(true);
    expect(isResourceAllowedForAgents(null, ['lead_orchestrator'])).toBe(true);
    expect(isResourceAllowedForAgents([], [])).toBe(true);
  });

  it('restricts non-empty ai_agent_keys strictly to matching agents and fails closed without active agents', () => {
    expect(isResourceAllowedForAgents(['sales_leads', 'instagrammer'], ['instagrammer'])).toBe(true);
    expect(isResourceAllowedForAgents(['sales_leads', 'instagrammer'], ['hr_manager'])).toBe(false);
    expect(isResourceAllowedForAgents(['sales_leads'], [])).toBe(false);
    expect(isResourceAllowedForAgents(['sales_leads'], null)).toBe(false);
  });

  it('normalizes, deduplicates, and drops unknown agent keys', () => {
    expect(normalizeAgentKeyList(['sales_leads', 'unknown_agent', 'sales_leads', ' hr_manager '])).toEqual([
      'sales_leads',
      'hr_manager',
    ]);
  });
});
