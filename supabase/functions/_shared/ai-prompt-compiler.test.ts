// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  applyClaudePromptCacheControl,
  compileLayeredAgentPrompt,
  stripPromptCacheControl,
} from './ai-prompt-compiler';

describe('ai-prompt-compiler cache prefix stability', () => {
  it('places permitted organization grounding before the volatile calendar user message', async () => {
    const compiled = await compileLayeredAgentPrompt({
      userMessage: 'وضعیت فروش امروز چطوره؟',
      selectedAgents: ['sales_leads'],
      selectedCapabilities: [],
      grounding: {
        company: { company_name: 'کلام اپ', currency_label: 'تومان' },
        orgDirectory: { roles: [{ id: 'r1', title: 'فروش' }], members: [] },
        calendarContext: { tehran_now_jalali: '1405/10/04 12:30:01', today: '2026-12-25' },
        agentStates: { sales_leads: { canUse: true, config: { policy_json: {} } } },
      } as any,
      contextPayload: {},
      historyMessages: [],
    });

    const groundingIdx = compiled.messages.findIndex(
      (m) => m.role === 'system' && typeof m.content === 'string' && m.content.includes('کلام اپ'),
    );
    const volatileIdx = compiled.messages.findIndex(
      (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('1405/10/04 12:30:01'),
    );
    expect(groundingIdx).toBeGreaterThanOrEqual(1);
    expect(volatileIdx).toBeGreaterThan(groundingIdx);
    expect(compiled.volatileUserBlock).not.toContain('کلام اپ');
  });

  it('adds ephemeral cache_control only on Claude models when prefix meets threshold and strips cleanly', () => {
    const bigSystem = 'قانون سازمانی '.repeat(300);
    const base = [
      { role: 'system', content: 'پیشوند ثابت' },
      { role: 'system', content: bigSystem },
      { role: 'user', content: 'سلام' },
    ];

    const nonClaude = applyClaudePromptCacheControl(base, 'tars::gpt-6-luna');
    expect(nonClaude).toBe(base);

    const shortClaude = applyClaudePromptCacheControl([{ role: 'system', content: 'کوتاه' }, { role: 'user', content: 'سلام' }], 'tars::claude-haiku-5-5');
    expect(typeof shortClaude[0].content).toBe('string');

    const cached = applyClaudePromptCacheControl(base, 'tars::claude-haiku-5-5');
    expect(Array.isArray(cached[1].content)).toBe(true);
    expect(cached[1].content[0]).toMatchObject({
      type: 'text',
      text: bigSystem,
      cache_control: { type: 'ephemeral' },
    });

    const stripped = stripPromptCacheControl(cached);
    expect(stripped[1].content).toBe(bigSystem);
  });
});
