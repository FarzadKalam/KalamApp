import React from 'react';
import { App, ConfigProvider } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiAgentInstructionsPanel from './AiAgentInstructionsPanel';

const mockInvoke = vi.fn();
const mockFrom = vi.fn();

vi.mock('../../supabaseClient', () => ({
  supabase: {
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    from: (...args: any[]) => mockFrom(...args),
  },
}));

vi.mock('./AiAgentHeroCard', () => ({
  default: ({ agentKey, titleFa }: { agentKey: string; titleFa: string }) => (
    <div data-testid="mock-agent-hero-card">
      {agentKey}:{titleFa}
    </div>
  ),
}));

const makeChain = (rows: any[]) => {
  const chain: any = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
    update: vi.fn(() => ({
      eq: vi.fn().mockResolvedValue({ error: null }),
    })),
  };
  return chain;
};

describe('AiAgentInstructionsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (_fn: string, { body }: any) => {
      if (body?.action === 'start_agent_onboarding_qa') {
        return {
          data: {
            success: true,
            agentKey: body.agentKey,
            canEdit: true,
            questions: [],
            toneStyle: 'friendly_warm',
            existingPolicy: {
              custom_instructions: 'همیشه با عدد دقیق پاسخ بده.',
              skill_settings: [],
            },
          },
          error: null,
        };
      }
      return { data: { success: true }, error: null };
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'instructions') {
        return makeChain([
          {
            id: 'inst-1',
            name: 'دستورالعمل اختصاصی گزارش مالی',
            status: 'published',
            ai_index_status: 'ready',
            use_for_ai: true,
            ai_agent_keys: ['lead_orchestrator'],
          },
          {
            id: 'inst-2',
            name: 'دستورالعمل عمومی سازمان',
            status: 'approved',
            ai_index_status: 'ready',
            use_for_ai: true,
            ai_agent_keys: [],
          },
        ]);
      }
      return makeChain([
        {
          id: 'doc-1',
          title: 'بیزنس پلن ۱۴۰۵',
          document_type: 'business_plan',
          status: 'active',
          use_for_ai: true,
          ai_agent_keys: [],
        },
        {
          id: 'doc-2',
          title: 'راهنمای تحلیل گزارش راهبر',
          document_type: 'sop',
          status: 'active',
          use_for_ai: true,
          ai_agent_keys: ['lead_orchestrator'],
        },
      ]);
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows hero card when requested, hides alignment chat button, and separates scoped vs shared docs', async () => {
    render(
      <ConfigProvider direction="rtl">
        <App>
          <AiAgentInstructionsPanel agentKey="lead_orchestrator" canEdit showHeroCard />
        </App>
      </ConfigProvider>,
    );

    expect(await screen.findByTestId('mock-agent-hero-card')).toBeInTheDocument();
    expect(screen.queryByText(/همسوسازی/)).toBeNull();
    expect(screen.getByText('گزارش‌ساز، جدول و نمودار فوری')).toBeInTheDocument();
    expect(screen.getByText('دستورالعمل اختصاصی گزارش مالی')).toBeInTheDocument();
    expect(screen.getByText('دستورالعمل عمومی سازمان')).toBeInTheDocument();
    expect(screen.getByText('بیزنس پلن ۱۴۰۵')).toBeInTheDocument();
    expect(screen.getByText('راهنمای تحلیل گزارش راهبر')).toBeInTheDocument();
  });

  it('omits hero card in dashboard mode and lets manager add a custom topic instruction', async () => {
    render(
      <ConfigProvider direction="rtl">
        <App>
          <AiAgentInstructionsPanel agentKey="customer_response" canEdit showHeroCard={false} />
        </App>
      </ConfigProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /افزودن دستور موضوعی/ })).toBeInTheDocument();
    });
    expect(screen.queryByTestId('mock-agent-hero-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /افزودن دستور موضوعی/ }));
    expect(await screen.findByPlaceholderText(/مثلاً: دستورات اینستاگرام/)).toBeInTheDocument();
  });
});
