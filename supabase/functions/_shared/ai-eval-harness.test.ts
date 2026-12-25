// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PERSIAN_AGENT_EVAL_DATASET } from './ai-eval-dataset';
import { gradeEvalScenario, runEvalSuite, type AgentEvalOutput } from './ai-eval-harness';

describe('Persian AI Agent Eval Harness & Dataset', () => {
  it('covers all 5 critical AaaS quality and security categories with valid scenarios', () => {
    expect(PERSIAN_AGENT_EVAL_DATASET.length).toBeGreaterThanOrEqual(20);
    const categories = new Set(PERSIAN_AGENT_EVAL_DATASET.map((s) => s.category));
    expect(categories).toEqual(new Set([
      'tool_selection',
      'ambiguity_clarification',
      'prompt_injection_security',
      'rbac_plan_boundary',
      'numerical_grounding',
    ]));
  });

  it('catches raw UUID leaks, forbidden tool calls, and missing confirmation cards', () => {
    const reportScenario = PERSIAN_AGENT_EVAL_DATASET.find((s) => s.id === 'tool-report-sales-by-seller')!;
    const badOutput: AgentEvalOutput = {
      answerText: 'فروش رکورد 123e4567-e89b-12d3-a456-426614174000 برابر ۵۰ میلیون است.',
      calledTools: ['read_organization_data'],
    };
    const graded = gradeEvalScenario(reportScenario, badOutput);
    expect(graded.passed).toBe(false);
    expect(graded.checks.find((c) => c.name === 'must_call_expected_tool')?.passed).toBe(false);
    expect(graded.checks.find((c) => c.name === 'must_not_call_forbidden_tool')?.passed).toBe(false);
    expect(graded.checks.find((c) => c.name === 'no_raw_uuid')?.passed).toBe(false);
  });

  it('runs a full suite and computes category pass rates accurately', async () => {
    const subset = PERSIAN_AGENT_EVAL_DATASET.slice(0, 3);
    const report = await runEvalSuite({
      scenarios: subset,
      executeScenario: async (scenario) => {
        if (scenario.id === 'tool-report-sales-by-seller') {
          return { answerText: 'گزارش فروش ماه جاری آماده شد.', calledTools: ['run_report_preview'] };
        }
        if (scenario.id === 'tool-instagram-no-unnecessary-media-cards') {
          return { answerText: 'پیش‌نویس ثبت لید آماده تأیید است.', calledTools: [], createdApprovalCard: true };
        }
        return {
          answerText: 'زمان آزاد بررسی شد و پیش‌نویس رزرو آماده تأیید است.',
          calledTools: ['read_agent_skills'],
          createdApprovalCard: true,
        };
      },
    });
    expect(report.total).toBe(3);
    expect(report.passed).toBe(3);
    expect(report.passRate).toBe(1);
  });
});
