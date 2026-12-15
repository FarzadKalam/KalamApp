import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import AiApprovalReviewModal from './AiApprovalReviewModal';

vi.mock('./AssistantPanel', () => ({
  default: ({ initialThreadId }: any) => <div role="status">کارت گفتگوی {initialThreadId}</div>,
}));

afterEach(cleanup);

describe('dashboard approval review', () => {
  it('opens the existing conversation card for interactive chat approvals', async () => {
    render(
      <AiApprovalReviewModal
        action={{ id: 'action', approval_scope: 'interactive_chat', thread_id: 'conversation' }}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByRole('status')).toHaveTextContent('کارت گفتگوی conversation');
  });

  it('fails visibly when an interactive chat action has no conversation', () => {
    render(
      <AiApprovalReviewModal
        action={{ id: 'action', approval_scope: 'interactive_chat' }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('امکان اجرای بدون بررسی کارت وجود ندارد');
  });

  it('renders structured autonomous review card when approval_scope is autonomous_action', () => {
    render(
      <AiApprovalReviewModal
        action={{
          id: 'auto-1',
          approval_scope: 'autonomous_action',
          source_type: 'background_agent',
          agent_key: 'sales_leads',
          action_type: 'autonomous_create_task',
          proposed_payload: {
            summary_fa: 'ایجاد فعالیت پیگیری مانده فاکتور',
            reason_fa: 'این فاکتور مانده تسویه‌نشده دارد.',
            record_values: { name: 'پیگیری فاکتور ۱۰۱', status: 'todo' },
          },
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByTestId('autonomous-approval-review')).toBeInTheDocument();
    expect(screen.getByText('ایجاد فعالیت پیگیری مانده فاکتور')).toBeInTheDocument();
    expect(screen.getByText('پیگیری فاکتور ۱۰۱')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /تأیید و اجرا/ })).toBeInTheDocument();
  });
});
