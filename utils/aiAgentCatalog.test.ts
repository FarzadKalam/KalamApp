// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AI_AGENT_CATALOG as CLIENT_CATALOG,
  AI_AGENT_KEYS as CLIENT_KEYS,
  AGENT_TONE_STYLES as CLIENT_TONE_STYLES,
} from './aiAgentCatalog';
import {
  AI_AGENT_CATALOG as SHARED_CATALOG,
  AI_AGENT_KEYS as SHARED_KEYS,
  AGENT_TONE_STYLES as SHARED_TONE_STYLES,
} from '../supabase/functions/_shared/ai-agent-catalog';

describe('AI agent catalog single source of truth', () => {
  it('re-exports the exact shared catalog, keys, and tone presets on the client', () => {
    expect(CLIENT_CATALOG).toBe(SHARED_CATALOG);
    expect(CLIENT_KEYS).toBe(SHARED_KEYS);
    expect(CLIENT_TONE_STYLES).toBe(SHARED_TONE_STYLES);
    expect(CLIENT_KEYS.length).toBe(9);
  });
});
