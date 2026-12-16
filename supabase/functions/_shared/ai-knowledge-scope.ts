import { AI_AGENT_KEYS, type AgentKey } from './ai-agent-catalog.ts';

const VALID_AGENT_KEY_SET = new Set<string>(AI_AGENT_KEYS);

/**
 * Normalizes and deduplicates an unknown value into valid AI agent keys.
 * An empty list represents "shared across all agents".
 */
export const normalizeAgentKeyList = (value: unknown): AgentKey[] => {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim()
      ? [value]
      : [];

  return Array.from(
    new Set(
      source
        .map((item) => String(item || '').trim())
        .filter((key): key is AgentKey => VALID_AGENT_KEY_SET.has(key)),
    ),
  );
};

/**
 * Empty resourceAgentKeys means the document/instruction is shared across all AI agents.
 * Non-empty restricts retrieval to the specified agent keys (fail-closed when activeAgentKeys is empty).
 */
export const isResourceAllowedForAgents = (
  resourceAgentKeys: unknown,
  activeAgentKeys?: readonly string[] | null,
): boolean => {
  const allowed = normalizeAgentKeyList(resourceAgentKeys);
  if (allowed.length === 0) return true;
  const active = normalizeAgentKeyList(activeAgentKeys || []);
  if (active.length === 0) return false;
  return allowed.some((key) => active.includes(key));
};
