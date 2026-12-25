import { heuristicSelectAgentsAndCapabilities } from './ai-agent-kernel';
import { describe, expect, it } from 'vitest';
import { normalizeAgentPlan, shouldEscalateCustomerAutoReply } from './ai-agent-contract';

describe('AI agent plan contract', () => {
  it('routes scheduling to its own approval and never creates a normal task record instead', () => {
    const plan = normalizeAgentPlan({ capabilities: ['agent_task','record_creation','process_operation'], confidence: 'high' }, {
      policy: 'interactive_chat', allowedCapabilities: ['agent_task','record_creation','process_operation'], isKnownModule: () => true,
    });
    expect(plan.capabilities).toEqual(['agent_task']); expect(plan.steps[0].requires_confirmation).toBe(true);
    expect(normalizeAgentPlan({ capabilities: ['agent_task'] }, { policy: 'customer_auto_reply', allowedCapabilities: ['agent_task'], isKnownModule: () => true }).capabilities).toEqual([]);
  });
  it('accepts only enabled capabilities and registered modules', () => {
    const plan = normalizeAgentPlan({
      capabilities: ['record_creation', 'unknown_operator'],
      target_module_id: 'expense_documents',
      clarification_questions: ['تاریخ هزینه چیست؟'],
      steps: [{ id: 'draft', operator: 'unknown_operator', status_message: 'نباید پذیرفته شود' }],
    }, {
      policy: 'interactive_chat',
      allowedCapabilities: ['record_creation'],
      isKnownModule: (moduleId) => moduleId === 'expense_documents',
    });

    expect(plan.capabilities).toEqual(['record_creation']);
    expect(plan.target_module_id).toBe('expense_documents');
    expect(plan.clarification_questions).toEqual(['تاریخ هزینه چیست؟']);
    expect(plan.steps[0]?.operator).toBe('record_creation');
    expect(plan.steps[0]?.requires_confirmation).toBe(true);
  });

  it('fails customer auto-reply closed when the plan is not explicitly low risk', () => {
    const plan = normalizeAgentPlan({
      capabilities: ['record_creation'],
      confidence: 'high',
      risk: 'low',
    }, {
      policy: 'customer_auto_reply',
      allowedCapabilities: ['record_creation'],
      isKnownModule: () => true,
    });

    expect(plan.capabilities).toEqual([]);
    expect(shouldEscalateCustomerAutoReply(plan)).toBe(false);
    expect(shouldEscalateCustomerAutoReply({ ...plan, risk: 'medium' })).toBe(true);
  });
});

describe('purchase-owned price changes',()=>{
 it('preserves the explicit agent and routes a dedicated pricing capability to purchase',()=>{
  expect(heuristicSelectAgentsAndCapabilities({message:'قیمت لیست قیمت را افزایش بده',explicitAgents:['sales_leads']}).agents).toEqual(['sales_leads']);
  expect(heuristicSelectAgentsAndCapabilities({message:'همین مورد قبلی',explicitAgents:['lead_orchestrator'],explicitCapabilities:['pricing_adjustment']}).agents).toEqual(['purchase_supply','lead_orchestrator']);
  expect(heuristicSelectAgentsAndCapabilities({message:'لید ثبت کن',explicitAgents:['sales_leads']}).agents).toEqual(['sales_leads']);
  expect(heuristicSelectAgentsAndCapabilities({message:'تنظیم قیمت',allowedAgents:['sales_leads']}).capabilities).not.toContain('pricing_adjustment');
 });

 it('routes HR interview prompts with social-page context directly to hr_manager without false sales/project fan-out', () => {
  const result = heuristicSelectAgentsAndCapabilities({
   message: 'پیشنهاد بده برای جلسه مصاحبه اولیه استخدام ادمین برای فضای مجازی کلام تازه و صفحات مشتریان، جلسه ای که مدیرتولید محتوا حضوری انجام میده با ادمین تا بعد به من ارجاع بده',
  });
  expect(result.agents[0]).toBe('hr_manager');
  expect(result.agents).not.toContain('sales_leads');
  expect(result.agents).not.toContain('instagrammer');
  expect(result.agents.length).toBeLessThanOrEqual(2);
 });

 it('prevents false-positive agent activations on ambiguous Persian words', () => {
  expect(heuristicSelectAgentsAndCapabilities({ message: 'بله' }).agents).toEqual(['lead_orchestrator']);
  expect(heuristicSelectAgentsAndCapabilities({ message: 'فریلنسر طراحی گرافیک' }).agents).not.toContain('instagrammer');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'تامین اجتماعی کارمندان' }).agents).not.toContain('purchase_supply');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'قیمت همکار برای محصول' }).agents).not.toContain('hr_manager');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'الگوی پیامک تبریک' }).agents).not.toContain('project_process');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'درخواست بیعانه مشتری' }).agents).not.toContain('reservation');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'چطور فروش را افزایش دهیم؟' }).agents).not.toContain('system_guide');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'فاکتور خرید ثبت کن' }).agents).not.toContain('sales_leads');
  expect(heuristicSelectAgentsAndCapabilities({ message: 'گزارش فروش به تفکیک مشتری' }).agents[0]).toBe('lead_orchestrator');
 });

 it('prioritizes project_process when editing an HR hiring process template', () => {
  const result = heuristicSelectAgentsAndCapabilities({
   message: 'اصلاح سوالات مصاحبه در الگوی فرآیند استخدام ادمین',
  });
  expect(result.agents[0]).toBe('project_process');
 });
});
