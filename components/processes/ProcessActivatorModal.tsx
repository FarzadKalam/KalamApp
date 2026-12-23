import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Radio,
  Segmented,
  Switch,
} from 'antd';
import { ApartmentOutlined, UnorderedListOutlined } from '@ant-design/icons';
import type { ModuleField } from '../../types';
import { MODULES } from '../../moduleRegistry';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { isAbortLikeError } from '../../utils/requestErrors';
import {
  createWorkflowId,
  workflowExecutionModeOptions,
  type WorkflowCondition,
  type WorkflowRecord,
} from '../../utils/workflowTypes';
import { getWorkflowTriggerOptionsForModule } from '../../utils/workflowActionSummary';
import WorkflowConditionsGroup from '../workflows/WorkflowConditionsGroup';
import WorkflowIntervalScheduleFields from '../workflows/WorkflowIntervalScheduleFields';
import WorkflowFlowSurface from '../workflows/flow/WorkflowFlowSurface';
import { buildWorkflowFlowDocument } from '../workflows/flow/flowAdapters';
import type { FlowSelection } from '../workflows/flow/flowTypes';
import {
  persistWorkflowViewMode,
  readStoredWorkflowViewMode,
  type WorkflowEditorViewMode,
} from '../workflows/flow/viewModePreference';
import { loadProcessTemplateStages } from '../../utils/processTemplateStages';
import { getProcessStageNodeKey } from '../../utils/processGraph';
import { getLinkedConditionTableSources, hasIncompleteTableCondition } from '../../utils/conditionTableFields';

type OptionList = Array<{ label: string; value: string }>;

type ProcessActivatorModalProps = {
  open: boolean;
  onClose: () => void;
  onSaved: (workflowId: string) => void | Promise<void>;
  workflowId?: string | null;
  templateId: string;
  triggerKey: string;
  sourceNodeKey?: string | null;
  targetLaneKeys: string[];
  targetModuleIds: string[];
  defaultName?: string | null;
  manualEnabled?: boolean;
  conditionFields: ModuleField[];
  dynamicOptions: Record<string, OptionList>;
  relationOptions: Record<string, OptionList>;
};

type FormValues = {
  name: string;
  description?: string;
  trigger_type: 'on_create' | 'on_upsert' | 'interval';
  process_execution_action?: 'copy_process_template' | 'execute_process' | 'execute_selected_process_stages';
  selected_process_stage_node_keys?: string[];
  execution_mode: 'first_match' | 'every_match';
  interval_value?: number | null;
  interval_unit?: 'hour' | 'day' | 'week' | 'month' | null;
  interval_at?: string | null;
  interval_first_run_at?: string | null;
  interval_minute?: number | null;
  interval_allowed_from_hour?: number | null;
  interval_allowed_to_hour?: number | null;
  interval_day_of_month?: number | null;
  interval_day_condition?: string | null;
  interval_days_after_holiday?: number | null;
  batch_size?: number | null;
  is_active?: boolean;
};

const SOURCE_NODE_CONDITION_ID = '__process_activator_source_node__';

const ProcessActivatorModal: React.FC<ProcessActivatorModalProps> = ({
  open,
  onClose,
  onSaved,
  workflowId,
  templateId,
  triggerKey,
  sourceNodeKey,
  targetLaneKeys,
  targetModuleIds,
  defaultName,
  manualEnabled = true,
  conditionFields,
  dynamicOptions,
  relationOptions,
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [record, setRecord] = useState<WorkflowRecord | null>(null);
  const [conditionsAll, setConditionsAll] = useState<WorkflowCondition[]>([]);
  const [conditionsAny, setConditionsAny] = useState<WorkflowCondition[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [templateStages, setTemplateStages] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<WorkflowEditorViewMode>(() => readStoredWorkflowViewMode());
  const [flowSelection, setFlowSelection] = useState<FlowSelection | null>(null);

  const activatorName = Form.useWatch('name', form);
  const triggerType = Form.useWatch('trigger_type', form);
  const executionMode = Form.useWatch('execution_mode', form);
  const intervalValue = Form.useWatch('interval_value', form);
  const intervalUnit = Form.useWatch('interval_unit', form);
  const intervalDayOfMonth = Form.useWatch('interval_day_of_month', form);
  const intervalDayCondition = Form.useWatch('interval_day_condition', form);
  const isActive = Form.useWatch('is_active', form);
  const processExecutionAction = Form.useWatch('process_execution_action', form);
  const selectedStageKeysWatch = Form.useWatch('selected_process_stage_node_keys', form);
  const conditionTables = useMemo(() => getLinkedConditionTableSources(targetModuleIds), [targetModuleIds]);

  const primaryModuleId = sourceNodeKey ? 'tasks' : (targetModuleIds[0] || 'tasks');
  const localizedTriggerOptions = useMemo(
    () => getWorkflowTriggerOptionsForModule(primaryModuleId),
    [primaryModuleId],
  );
  const primaryModuleLabel = String((MODULES as any)[primaryModuleId]?.titles?.fa || primaryModuleId);
  const targetModuleLabels = useMemo(
    () => targetModuleIds.map((id) => String((MODULES as any)[id]?.titles?.fa || id)).filter(Boolean),
    [targetModuleIds],
  );

  const editableConditionsAll = useMemo(
    () => conditionsAll.filter((condition) => condition.id !== SOURCE_NODE_CONDITION_ID),
    [conditionsAll],
  );

  useEffect(() => {
    if (!open) {
      setFlowSelection(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        let query = supabase
          .from('workflows')
          .select('*')
          .eq('scope_type', 'process_activator')
          .eq('process_template_id', templateId)
          .eq('process_trigger_key', triggerKey)
          .limit(1);
        if (workflowId) query = query.eq('id', workflowId);
        const { data, error } = await query.maybeSingle();
        if (error) throw error;
        if (cancelled) return;
        const nextRecord = (data || null) as WorkflowRecord | null;
        const recordActions = Array.isArray(nextRecord?.actions) ? nextRecord.actions : [];
        const processAction = recordActions.find((action: any) => (
          action?.type === 'copy_process_template' || action?.type === 'execute_process'
        ));
        const hasLegacyStageActivationAction = recordActions.some((action: any) => action?.type === 'activate_specific_process_stage');
        const selectedNodeKeys = Array.isArray(processAction?.config?.selected_stage_node_keys)
          ? processAction.config.selected_stage_node_keys.map((value: any) => String(value || '').trim()).filter(Boolean)
          : (Array.isArray(processAction?.config?.stage_node_keys)
            ? processAction.config.stage_node_keys.map((value: any) => String(value || '').trim()).filter(Boolean)
            : []);
        const isSelectedStageExecution = processAction?.type === 'execute_process'
          && (String(processAction?.config?.process_execution_mode || '').trim() === 'selected_stages' || selectedNodeKeys.length > 0);
        setRecord(nextRecord);
        form.setFieldsValue({
          name: nextRecord?.name || defaultName || 'فعال‌کننده فرآیند',
          description: nextRecord?.description || '',
          trigger_type: (nextRecord?.trigger_type as FormValues['trigger_type']) || 'on_upsert',
          execution_mode: (nextRecord?.execution_mode as FormValues['execution_mode']) || 'first_match',
          process_execution_action: isSelectedStageExecution
            ? 'execute_selected_process_stages'
            : ((processAction?.type === 'execute_process' || hasLegacyStageActivationAction)
              ? 'execute_process'
              : 'copy_process_template'),
          selected_process_stage_node_keys: selectedNodeKeys,
          interval_value: nextRecord?.interval_value ?? 1,
          interval_unit: (nextRecord?.interval_unit as FormValues['interval_unit']) || 'day',
          interval_at: nextRecord?.interval_at || null,
          interval_first_run_at: nextRecord?.interval_first_run_at || null,
          interval_minute: nextRecord?.interval_minute ?? null,
          interval_allowed_from_hour: nextRecord?.interval_allowed_from_hour ?? null,
          interval_allowed_to_hour: nextRecord?.interval_allowed_to_hour ?? null,
          interval_day_of_month: nextRecord?.interval_day_of_month ?? null,
          interval_day_condition: nextRecord?.interval_day_condition || 'any',
          interval_days_after_holiday: nextRecord?.interval_days_after_holiday ?? null,
          batch_size: nextRecord?.batch_size ?? null,
          is_active: nextRecord?.is_active !== false,
        });
        setConditionsAll(Array.isArray(nextRecord?.conditions_all) ? nextRecord.conditions_all : []);
        setConditionsAny(Array.isArray(nextRecord?.conditions_any) ? nextRecord.conditions_any : []);
      } catch (error) {
        if (!cancelled) message.error(toFaErrorMessage(error as Error, 'بارگذاری فعال‌کننده ناموفق بود'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [defaultName, form, message, open, templateId, triggerKey, workflowId]);

  useEffect(() => {
    if (!open || !templateId) {
      setTemplateStages([]);
      return;
    }
    let cancelled = false;
    void loadProcessTemplateStages(supabase, templateId)
      .then((rows) => {
        if (!cancelled) setTemplateStages(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setTemplateStages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, templateId]);

  const templateStageOptions = useMemo(() => templateStages
    .map((stage, index) => {
      const nodeKey = getProcessStageNodeKey(stage, index);
      if (!nodeKey) return null;
      return {
        label: String(stage?.stage_name || stage?.name || `مرحله ${index + 1}`).trim(),
        value: nodeKey,
      };
    })
    .filter((option): option is { label: string; value: string } => Boolean(option)), [templateStages]);

  const flowDocument = useMemo(() => {
    const actionType = (
      processExecutionAction === 'execute_process' || processExecutionAction === 'execute_selected_process_stages'
    ) ? 'execute_process' : 'copy_process_template';
    const baseDoc = buildWorkflowFlowDocument({
      workflowName: activatorName || defaultName || 'فعال‌کننده فرآیند',
      module_id: primaryModuleId,
      trigger_type: triggerType || 'on_upsert',
      execution_mode: executionMode || 'first_match',
      interval_value: intervalValue ?? null,
      interval_unit: intervalUnit ?? null,
      interval_day_of_month: intervalDayOfMonth ?? null,
      interval_day_condition: intervalDayCondition ?? null,
      is_active: isActive !== false,
      conditionsAll: editableConditionsAll,
      conditionsAny,
      actions: [{
        id: '__activator_action__',
        type: actionType,
        config: {
          template_id: templateId,
          process_execution_mode: processExecutionAction === 'execute_selected_process_stages' ? 'selected_stages' : 'all_stages',
          selected_stage_node_keys: Array.isArray(selectedStageKeysWatch) ? selectedStageKeysWatch : [],
        },
      }],
    });
    return {
      ...baseDoc,
      header: {
        ...baseDoc.header,
        primaryModuleLabel,
        targetModuleLabels,
      },
    };
  }, [
    activatorName,
    conditionsAny,
    defaultName,
    editableConditionsAll,
    executionMode,
    intervalDayCondition,
    intervalDayOfMonth,
    intervalUnit,
    intervalValue,
    isActive,
    primaryModuleId,
    primaryModuleLabel,
    processExecutionAction,
    selectedStageKeysWatch,
    targetModuleLabels,
    templateId,
    triggerType,
  ]);

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      if (hasIncompleteTableCondition([...editableConditionsAll, ...conditionsAny], conditionTables)) {
        message.error('برای هر شرط جدول، دست‌کم یک شرط ردیف کامل کنید.');
        return;
      }
      setSubmitting(true);
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData?.user?.id || null;
      const isInterval = values.trigger_type === 'interval';
      const lockedConditions = sourceNodeKey
        ? [{
            id: SOURCE_NODE_CONDITION_ID,
            field: 'process_node_key',
            operator: 'eq',
            value: sourceNodeKey,
          }]
        : [];
      const isSelectedStageExecution = values.process_execution_action === 'execute_selected_process_stages';
      const selectedStageNodeKeys = Array.from(new Set(
        (Array.isArray(values.selected_process_stage_node_keys) ? values.selected_process_stage_node_keys : [])
          .map((value) => String(value || '').trim())
          .filter(Boolean),
      ));
      if (isSelectedStageExecution && selectedStageNodeKeys.length === 0) {
        form.setFields([{ name: 'selected_process_stage_node_keys', errors: ['حداقل یک فعالیت پیش‌نویس را انتخاب کنید.'] }]);
        return;
      }
      const selectedProcessActionType = (
        values.process_execution_action === 'execute_process' || isSelectedStageExecution
      )
        ? 'execute_process'
        : 'copy_process_template';
      const existingActivationAction = record?.actions?.find((action) => (
        action?.type === selectedProcessActionType
        || action?.type === 'copy_process_template'
        || action?.type === 'execute_process'
        || action?.type === 'activate_specific_process_stage'
      ));
      const activationAction = {
        id: String(existingActivationAction?.id || createWorkflowId()),
        type: selectedProcessActionType,
        config: {
          template_id: templateId,
          process_trigger_key: triggerKey,
          target_lane_keys: targetLaneKeys,
          ...(selectedProcessActionType === 'execute_process' ? {
            process_execution_mode: isSelectedStageExecution ? 'selected_stages' : 'all_stages',
            selected_stage_node_keys: isSelectedStageExecution ? selectedStageNodeKeys : [],
          } : {}),
        },
      };
      const payload: Record<string, any> = {
        module_id: primaryModuleId,
        module_ids: targetModuleIds,
        scope_type: 'process_activator',
        process_template_id: templateId,
        process_trigger_key: triggerKey,
        process_source_node_key: sourceNodeKey || null,
        process_target_lane_keys: targetLaneKeys,
        manual_enabled: manualEnabled,
        name: values.name.trim(),
        description: values.description?.trim() || null,
        trigger_type: values.trigger_type,
        execution_mode: values.execution_mode || 'first_match',
        interval_value: isInterval ? Math.max(1, Number(values.interval_value || 1)) : null,
        interval_unit: isInterval ? values.interval_unit || 'day' : null,
        interval_at: isInterval ? values.interval_at || null : null,
        interval_first_run_at: isInterval ? values.interval_first_run_at || null : null,
        interval_minute: isInterval ? values.interval_minute ?? null : null,
        interval_allowed_from_hour: isInterval ? values.interval_allowed_from_hour ?? null : null,
        interval_allowed_to_hour: isInterval ? values.interval_allowed_to_hour ?? null : null,
        interval_day_of_month: isInterval ? values.interval_day_of_month ?? null : null,
        interval_day_condition: isInterval ? values.interval_day_condition || null : null,
        interval_days_after_holiday: isInterval ? values.interval_days_after_holiday ?? null : null,
        batch_size: isInterval && values.batch_size ? Math.max(1, Number(values.batch_size)) : null,
        conditions_all: [...lockedConditions, ...editableConditionsAll],
        conditions_any: conditionsAny,
        actions: [activationAction],
        is_active: values.is_active !== false,
        updated_by: userId,
      };

      let savedId = String(record?.id || '').trim();
      if (savedId) {
        const { error } = await supabase.from('workflows').update(payload).eq('id', savedId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('workflows')
          .insert({ ...payload, created_by: userId })
          .select('id')
          .single();
        if (error) throw error;
        savedId = String(data?.id || '').trim();
      }
      if (!savedId) throw new Error('شناسه گردش‌کار فعال‌کننده دریافت نشد.');
      await onSaved(savedId);
      message.success('شرط‌ها و زمان‌بندی فعال‌کننده ذخیره شد');
      onClose();
    } catch (error: any) {
      if (Array.isArray(error?.errorFields)) return;
      if (isAbortLikeError(error)) return;
      message.error(toFaErrorMessage(error, 'ذخیره فعال‌کننده ناموفق بود'));
    } finally {
      setSubmitting(false);
    }
  };

  const isDiagramMode = viewMode === 'diagram';

  const renderMetaAndTrigger = () => (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Form.Item name="name" label="نام گردش‌کار فعال‌کننده" rules={[{ required: true, message: 'نام را وارد کنید.' }]}>
          <Input />
        </Form.Item>
        <Form.Item name="is_active" label="وضعیت اجرای خودکار" valuePropName="checked">
          <Switch checkedChildren="فعال" unCheckedChildren="غیرفعال" />
        </Form.Item>
      </div>
      <Form.Item name="description" label="توضیحات">
        <Input.TextArea rows={2} />
      </Form.Item>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Form.Item name="trigger_type" label="نوع اجرا">
          <Radio.Group options={localizedTriggerOptions} optionType="button" buttonStyle="solid" />
        </Form.Item>
        <Form.Item name="execution_mode" label="تکرار اجرا">
          <Radio.Group options={workflowExecutionModeOptions} />
        </Form.Item>
      </div>
      {triggerType === 'interval' ? (
        <WorkflowIntervalScheduleFields
          form={form}
          overlayZIndexBase={10150}
        />
      ) : null}
      {sourceNodeKey ? (
        <Alert
          className="mb-4"
          type="info"
          showIcon
          message="این گردش‌کار فقط برای فعالیت مرحله متصل به همین فعال‌کننده اجرا می‌شود."
        />
      ) : null}
    </>
  );

  const renderActionConfig = () => (
    <div className="space-y-3">
      {isActive !== false ? (
        <Form.Item name="process_execution_action" label="نوع اجرای خودکار">
          <Radio.Group
            options={[
              { label: 'کپی کردن الگوی فرآیند', value: 'copy_process_template' },
              { label: 'اجرای فرآیند و ارجاع خودکار مراحل', value: 'execute_process' },
              { label: 'اجرای فرآیند و ارجاع خودکار مراحل خاص', value: 'execute_selected_process_stages' },
            ]}
            optionType="button"
            buttonStyle="solid"
          />
        </Form.Item>
      ) : null}
      {isActive !== false && processExecutionAction === 'execute_selected_process_stages' ? (
        <Form.Item
          name="selected_process_stage_node_keys"
          label="فعالیت‌های پیش‌نویس برای ارجاع خودکار"
          rules={[{ required: true, type: 'array', min: 1, message: 'حداقل یک فعالیت پیش‌نویس را انتخاب کنید.' }]}
          extra="پس از کپی‌شدن فرآیند در رکورد مقصد، فقط فعالیت‌های انتخاب‌شده ساخته و ارجاع می‌شوند."
        >
          <Checkbox.Group className="grid grid-cols-1 gap-2 sm:grid-cols-2" options={templateStageOptions} />
        </Form.Item>
      ) : null}
      <Alert
        type="success"
        showIcon
        message="اقدام فعال‌سازی ردیف‌های مقصد به‌صورت سیستمی و idempotent اجرا می‌شود."
      />
    </div>
  );

  const renderConditions = () => (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-sm font-semibold">همه شرط‌ها</div>
        <WorkflowConditionsGroup
          value={editableConditionsAll}
          onChange={setConditionsAll}
          fields={conditionFields}
          tableSources={conditionTables}
          dynamicOptions={dynamicOptions}
          relationOptions={relationOptions}
          overlayZIndexBase={10150}
        />
      </div>
      <div>
        <div className="mb-2 text-sm font-semibold">یا یکی از شرط‌ها</div>
        <WorkflowConditionsGroup
          value={conditionsAny}
          onChange={setConditionsAny}
          fields={conditionFields}
          tableSources={conditionTables}
          dynamicOptions={dynamicOptions}
          relationOptions={relationOptions}
          overlayZIndexBase={10150}
        />
      </div>
    </div>
  );

  return (
    <Modal
      title={
        <div className="flex flex-wrap items-center gap-3 pe-8">
          <span>شرط‌ها و زمان‌بندی فعال‌کننده فرآیند</span>
          <Segmented
            size="small"
            value={viewMode}
            onChange={(value) => {
              const next = value as WorkflowEditorViewMode;
              setViewMode(next);
              persistWorkflowViewMode(next);
            }}
            options={[
              { label: 'فرم کلاسیک', value: 'form', icon: <UnorderedListOutlined /> },
              { label: 'نمای دیاگرام', value: 'diagram', icon: <ApartmentOutlined /> },
            ]}
          />
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>انصراف</Button>,
        <Button key="save" type="primary" loading={submitting} onClick={() => { void handleSubmit(); }}>
          ذخیره
        </Button>,
      ]}
      width={isDiagramMode ? '100vw' : 920}
      style={isDiagramMode ? { top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 } : undefined}
      styles={isDiagramMode ? { body: { height: 'calc(100vh - 130px)', padding: 0, overflow: 'hidden' } } : undefined}
      zIndex={10120}
      destroyOnHidden
      loading={loading}
    >
      <Form form={form} layout="vertical" style={isDiagramMode ? { height: '100%' } : undefined}>
        {isDiagramMode ? (
          <WorkflowFlowSurface
            document={flowDocument}
            selection={flowSelection}
            readOnly
            onSelect={setFlowSelection}
            onAddAction={() => {}}
            onMoveAction={() => {}}
            onDeleteAction={() => {}}
            onDuplicateAction={() => {}}
            inspectorTitle={(sel) => (
              sel.kind === 'trigger'
                ? 'مشخصات و زمان‌بندی فعال‌کننده'
                : sel.kind === 'conditions'
                  ? 'شرط‌های فعال‌سازی'
                  : 'نوع اجرای فرآیند'
            )}
            alwaysMountedInspector={
              <>
                {renderMetaAndTrigger()}
                {renderActionConfig()}
              </>
            }
            renderInspector={(sel) => (
              sel.kind === 'conditions' ? renderConditions() : renderActionConfig()
            )}
          />
        ) : (
          <>
            {renderMetaAndTrigger()}
            {renderActionConfig()}
            <div className="mt-4">{renderConditions()}</div>
          </>
        )}
      </Form>
    </Modal>
  );
};

export default ProcessActivatorModal;
