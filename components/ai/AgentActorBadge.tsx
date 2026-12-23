import React from 'react';
import { AiAgentCameoFigure } from './AiAgentIcon';
import { getAgentTitleFa, type AgentKey } from '../../utils/aiAgentCatalog';

type AgentActorBadgeProps = {
  agentKey?: string | null;
  agentName?: string | null;
  requestedByName?: string | null;
  size?: number;
  className?: string;
};

/**
 * Displays an AI Agent actor distinctly from generic "سیستم":
 * Cameo avatar + agent title + tiny subtitle "به درخواست <نام کاربر>".
 */
const AgentActorBadge: React.FC<AgentActorBadgeProps> = ({
  agentKey,
  agentName,
  requestedByName,
  size = 24,
  className = '',
}) => {
  const normalizedKey = String(agentKey || '').trim() as AgentKey;
  const resolvedTitle = String(agentName || '').trim()
    || (normalizedKey ? getAgentTitleFa(normalizedKey) : '')
    || 'ایجنت هوشمند';
  const requester = String(requestedByName || '').trim();

  return (
    <span className={`inline-flex items-center gap-2 min-w-0 ${className}`}>
      <span
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-violet-200 bg-violet-50 dark:border-violet-800/60 dark:bg-violet-950/40"
        style={{ width: size, height: size }}
      >
        <AiAgentCameoFigure agentKey={normalizedKey || 'assistant'} size={size - 2} />
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-bold text-violet-700 dark:text-violet-300">{resolvedTitle}</span>
        {requester ? (
          <span className="truncate text-[10px] font-normal text-gray-500 dark:text-gray-400">
            به درخواست «{requester}»
          </span>
        ) : null}
      </span>
    </span>
  );
};

export const extractAiActorMeta = (
  record: Record<string, any> | null | undefined,
  kind: 'created' | 'updated' | 'changelog' = 'changelog',
): { agentKey: string | null; requestedByName: string | null } | null => {
  if (!record || typeof record !== 'object') return null;
  const meta = record.metadata && typeof record.metadata === 'object' ? record.metadata : {};

  if (kind === 'created') {
    const key = record.created_by_agent_key || meta.created_by_agent_key || (meta.actor_type === 'ai_agent' ? meta.agent_key : null);
    if (!key) return null;
    return {
      agentKey: String(key),
      requestedByName: String(record.created_by_requested_by_name || meta.requested_by_name || record.created_by_name || '').trim() || null,
    };
  }
  if (kind === 'updated') {
    const key = record.updated_by_agent_key || meta.updated_by_agent_key || (meta.actor_type === 'ai_agent' ? meta.agent_key : null);
    if (!key) return null;
    return {
      agentKey: String(key),
      requestedByName: String(record.updated_by_requested_by_name || meta.requested_by_name || record.updated_by_name || '').trim() || null,
    };
  }

  const changelogKey = meta.agent_key
    || meta.ai_agent_key
    || (String(meta.source || '').startsWith('ai_') ? 'assistant' : null)
    || (meta.actor_type === 'ai_agent' ? 'assistant' : null);
  if (!changelogKey) return null;
  return {
    agentKey: String(changelogKey),
    requestedByName: String(meta.requested_by_name || record.user_name || '').trim() || null,
  };
};

export default AgentActorBadge;
