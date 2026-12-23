import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Empty, Modal, Popconfirm, Space, Spin, Switch, Tag } from 'antd';
import {
  ApartmentOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { MODULES } from '../../moduleRegistry';
import { supabase } from '../../supabaseClient';
import WorkflowEditorModal from '../workflows/WorkflowEditorModal';
import { getWorkflowTriggerLabelFa } from '../../utils/workflowActionSummary';
import { getProcessAutomationRuleSummary, normalizeProcessAutomationRules, type ProcessAutomationRule } from '../../utils/processAutomationTypes';
import { getProcessStageNodeKey } from '../../utils/processGraph';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import type { WorkflowModuleOption, WorkflowRecord } from '../../utils/workflowTypes';
import { isSaasAdminModuleId } from '../../utils/permissions';

type ProcessAutomationsHubModalProps = {
  open: boolean;
  onClose: () => void;
  templateId?: string | null;
  templateName?: string | null;
  primaryModuleId?: string | null;
  targetModuleIds?: string[];
  stages: any[];
  canEdit?: boolean;
  onOpenStageAutomation?: (stage: any, rule?: ProcessAutomationRule) => void;
};

const ProcessAutomationsHubModal: React.FC<ProcessAutomationsHubModalProps> = ({
  open,
  onClose,
  templateId,
  templateName,
  primaryModuleId,
  targetModuleIds = [],
  stages,
  canEdit = true,
  onOpenStageAutomation,
}) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<WorkflowRecord | null>(null);

  const moduleOptions = useMemo<WorkflowModuleOption[]>(() => {
    const allowed = Array.from(new Set([primaryModuleId || '', ...targetModuleIds, 'tasks'].filter(Boolean)));
    const pool = allowed.length > 0
      ? allowed.map((id) => ({
          value: id,
          label: String((MODULES as any)[id]?.titles?.fa || id),
        }))
      : Object.values(MODULES)
          .filter((m) => !isSaasAdminModuleId(m.id))
          .map((m) => ({ value: m.id, label: m.titles.fa }));
    return pool;
  }, [primaryModuleId, targetModuleIds]);

  const loadWorkflows = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      let query = supabase
        .from('workflows')
        .select('*')
        .eq('scope_type', 'standard')
        .order('updated_at', { ascending: false })
        .limit(100);
      if (templateId) {
        query = query.eq('process_template_id', templateId);
      } else if (primaryModuleId) {
        query = query.eq('module_id', primaryModuleId);
      }
      const { data, error } = await query;
      if (error) throw error;
      setWorkflows((data || []) as WorkflowRecord[]);
    } catch (error) {
      message.error(toFaErrorMessage(error as any, 'بارگذاری اتوماسیون‌های فرآیند ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [message, open, primaryModuleId, templateId]);

  useEffect(() => {
    if (open) void loadWorkflows();
  }, [loadWorkflows, open]);

  const stageRules = useMemo(() => {
    const rows: Array<{ stageKey: string; stageTitle: string; stage: any; rule: ProcessAutomationRule }> = [];
    (Array.isArray(stages) ? stages : []).forEach((stage, index) => {
      const stageKey = getProcessStageNodeKey(stage, index);
      const stageTitle = String(stage?.stage_name || stage?.name || stage?.title || `مرحله ${index + 1}`).trim();
      const rawRules = Array.isArray(stage?.automation_rules)
        ? stage.automation_rules
        : (Array.isArray(stage?.metadata?.automation_rules) ? stage.metadata.automation_rules : []);
      normalizeProcessAutomationRules(rawRules).forEach((rule) => {
        rows.push({ stageKey, stageTitle, stage, rule });
      });
    });
    return rows;
  }, [stages]);

  const filteredStageRules = useMemo(
    () => (stageFilter === 'all' ? stageRules : stageRules.filter((r) => r.stageKey === stageFilter)),
    [stageFilter, stageRules],
  );

  const stageFilterOptions = useMemo(() => {
    const unique = new Map<string, string>();
    stageRules.forEach((row) => unique.set(row.stageKey, row.stageTitle));
    return Array.from(unique.entries());
  }, [stageRules]);

  const handleToggleWorkflow = async (row: WorkflowRecord, checked: boolean) => {
    try {
      const { error } = await supabase.from('workflows').update({ is_active: checked }).eq('id', row.id);
      if (error) throw error;
      setWorkflows((prev) => prev.map((w) => (w.id === row.id ? { ...w, is_active: checked } : w)));
    } catch (error) {
      message.error(toFaErrorMessage(error as any, 'تغییر وضعیت اتوماسیون ناموفق بود.'));
    }
  };

  const handleDeleteWorkflow = async (id: string) => {
    try {
      const { error } = await supabase.from('workflows').delete().eq('id', id);
      if (error) throw error;
      setWorkflows((prev) => prev.filter((w) => w.id !== id));
      message.success('اتوماسیون حذف شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error as any, 'حذف اتوماسیون ناموفق بود.'));
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1020}
      zIndex={10100}
      destroyOnHidden
      title={
        <div className="flex flex-wrap items-center gap-2 pe-6">
          <ThunderboltOutlined className="text-amber-500" />
          <span>اتوماسیون‌های فرآیند{templateName ? ` — ${templateName}` : ''}</span>
          {primaryModuleId ? (
            <Tag color="purple" className="!m-0 !rounded-full !text-[11px]">
              ماژول اصلی: {String((MODULES as any)[primaryModuleId]?.titles?.fa || primaryModuleId)}
            </Tag>
          ) : null}
          {targetModuleIds.length > 0 ? (
            <Tag color="cyan" className="!m-0 !rounded-full !text-[11px]">
              اهداف: {targetModuleIds.map((id) => String((MODULES as any)[id]?.titles?.fa || id)).join('، ')}
            </Tag>
          ) : null}
        </div>
      }
    >
      <div dir="rtl" className="space-y-5 pt-1">
        {/* Process-wide comprehensive workflows */}
        <section className="space-y-2.5 rounded-2xl border border-gray-200/80 bg-gray-50/50 p-3.5 dark:border-gray-700/80 dark:bg-white/5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-gray-800 dark:text-gray-100">اتوماسیون‌های جامع (سطح کل فرآیند)</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">
                با همان هستهٔ گردش‌کارها (IF / Switch / تاییدیه / AI Agent / نمای دیاگرام و کلاسیک)
              </div>
            </div>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={!canEdit}
              onClick={() => {
                setEditingRecord(null);
                setEditorOpen(true);
              }}
            >
              تعریف اتوماسیون جامع
            </Button>
          </div>

          {loading ? (
            <div className="flex justify-center py-8"><Spin /></div>
          ) : workflows.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="هنوز اتوماسیون جامعی برای این فرآیند ثبت نشده است." />
          ) : (
            <div className="grid gap-2">
              {workflows.map((wf) => (
                <Card key={wf.id} size="small" className="!rounded-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-gray-800 dark:text-gray-100">{wf.name}</span>
                        <Tag className="!m-0 !rounded-full !text-[10px]">
                          {getWorkflowTriggerLabelFa(wf.trigger_type, wf.module_id)}
                        </Tag>
                      </div>
                      {wf.description ? (
                        <div className="mt-0.5 truncate text-xs text-gray-500">{wf.description}</div>
                      ) : null}
                    </div>
                    <Space size={6}>
                      <Switch
                        size="small"
                        checked={wf.is_active !== false}
                        disabled={!canEdit}
                        onChange={(checked) => void handleToggleWorkflow(wf, checked)}
                      />
                      <Button
                        size="small"
                        icon={<ApartmentOutlined />}
                        onClick={() => {
                          setEditingRecord(wf);
                          setEditorOpen(true);
                        }}
                      >
                        باز کردن
                      </Button>
                      <Popconfirm
                        title="این اتوماسیون حذف شود؟"
                        okText="حذف"
                        cancelText="انصراف"
                        onConfirm={() => void handleDeleteWorkflow(wf.id)}
                      >
                        <Button size="small" danger type="text" icon={<DeleteOutlined />} disabled={!canEdit} />
                      </Popconfirm>
                    </Space>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Internal stage-level automations */}
        <section className="space-y-2.5 rounded-2xl border border-gray-200/80 bg-white p-3.5 dark:border-gray-700/80 dark:bg-[#1a1a1a]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-gray-800 dark:text-gray-100">اتوماسیون‌های داخلی مراحل همین الگو</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">
                همهٔ قوانین ثبت‌شده روی فعالیت‌های این فرآیند در یک نگاه
              </div>
            </div>
            {stageFilterOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStageFilter('all')}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    stageFilter === 'all'
                      ? 'border-[rgba(var(--brand-500-rgb),1)] bg-[rgba(var(--brand-500-rgb),1)] text-white'
                      : 'border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300'
                  }`}
                >
                  همه مراحل ({stageRules.length})
                </button>
                {stageFilterOptions.map(([key, title]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStageFilter(key)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      stageFilter === key
                        ? 'border-[rgba(var(--brand-500-rgb),1)] bg-[rgba(var(--brand-500-rgb),1)] text-white'
                        : 'border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {title}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {filteredStageRules.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="اتوماسیون داخلی روی مراحل این الگو ثبت نشده است." />
          ) : (
            <div className="grid gap-2">
              {filteredStageRules.map((row) => (
                <Card key={`${row.stageKey}:${row.rule.id}`} size="small" className="!rounded-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tag color="blue" className="!m-0 !rounded-full !text-[10px]">
                          {row.stageTitle}
                        </Tag>
                        <span className="font-semibold text-gray-800 dark:text-gray-100">
                          {row.rule.name || 'اتوماسیون مرحله'}
                        </span>
                        <Tag color={row.rule.is_active === false ? 'default' : 'green'} className="!m-0 !rounded-full !text-[10px]">
                          {row.rule.is_active === false ? 'غیرفعال' : 'فعال'}
                        </Tag>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-gray-500">
                        {getProcessAutomationRuleSummary(row.rule)}
                      </div>
                    </div>
                    {onOpenStageAutomation ? (
                      <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => onOpenStageAutomation(row.stage, row.rule)}
                      >
                        ویرایش در مرحله
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>

      {editorOpen ? (
        <WorkflowEditorModal
          open
          onClose={() => {
            setEditorOpen(false);
            setEditingRecord(null);
          }}
          onSaved={() => void loadWorkflows()}
          initialModuleId={primaryModuleId || targetModuleIds[0] || 'tasks'}
          record={editingRecord}
          canEdit={canEdit}
          moduleOptions={moduleOptions}
        />
      ) : null}
    </Modal>
  );
};

export default ProcessAutomationsHubModal;
