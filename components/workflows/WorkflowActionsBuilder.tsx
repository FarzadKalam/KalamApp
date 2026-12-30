import TaskChecklistField from '../fields/TaskChecklistField';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Checkbox, Collapse, Empty, Input, InputNumber, Space, Switch, Tag, Tooltip } from 'antd';
import {
  ApiOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EnterOutlined,
  ExclamationCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileTextOutlined,
  PlusOutlined,
  RobotOutlined,
  SnippetsOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { FieldType, ModuleField } from '../../types';
import DynamicSelectField from '../DynamicSelectField';
import AdaptiveSelectField from '../AdaptiveSelectField';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import FormulaEditorModal from '../formulas/FormulaEditorModal';
import MessageComposerModal from '../MessageComposerModal';
import WorkflowMessageActionFields from './WorkflowMessageActionFields';
import WorkflowConditionsGroup from './WorkflowConditionsGroup';
import WorkflowNodePalette from './WorkflowNodePalette';
import { getActionVisual } from './flow/actionVisuals';
import { AI_AGENT_CATALOG } from '../../utils/aiAgentCatalog';
import {
  AI_AGENT_TOOL_OPTIONS,
  getActionErrorPolicy,
  getWorkflowActionValidationIssues,
  isActionDisabled,
} from '../../utils/workflowGraphModel';
import { getWorkflowTriggerLabelFa } from '../../utils/workflowActionSummary';
import SaasWorkflowInvoiceItems from './SaasWorkflowInvoiceItems';
import PersianDatePicker from '../PersianDatePicker';
import RichTextEditor from '../RichTextEditor';
import { STORY_GRADIENT_PRESET_LIST } from '../../utils/storyGradients';
import { MODULES } from '../../moduleRegistry';
import {
  WORKFLOW_ASSIGNEE_FIELD_KEY,
  WorkflowAction,
  WorkflowActionType,
  WorkflowModuleOption,
  actionTypeOptions,
  createWorkflowNoteRecipientFieldKey,
  createWorkflowMultiRelationFieldKey,
  createWorkflowRelatedFieldKey,
  createWorkflowId,
  parseWorkflowNoteRecipientFieldKey,
  parseWorkflowRelatedFieldKey,
} from '../../utils/workflowTypes';
import { CHECKLIST_WORKFLOW_VARIABLES } from '../../shared/recordRuntime';
import { getWorkflowActionOutputVariables } from '../../shared/workflowActionContract';
import {
  getCompatibleWorkflowSourceFields,
  getWorkflowDateCriteria,
  isWorkflowAssigneeField as isCentralWorkflowAssigneeField,
} from '../../shared/workflowMutationContract';
import {
  buildDefaultWorkflowAttachmentConfig,
  getWorkflowRecipientConfig,
  shouldIncludeStarredWorkflowAttachments,
} from '../../shared/workflowMessagingContract';
import {
  buildDefaultWorkflowMessageConfig,
  buildUnifiedWorkflowMessageConfig,
  isWorkflowMessageActionType,
  type WorkflowMessageChannel,
} from '../../shared/workflowMessageAction';
import { normalizeWorkflowValueByFieldType } from '../../utils/filterUtils';
import { supportsWorkflowProcessTemplateActions } from '../../utils/workflowHelpers';
import { createProcessLinkedFieldKey, parseProcessLinkedFieldKey } from '../../utils/processTargets';
import { supabase } from '../../supabaseClient';
import { getSelectedOrganizationId } from '../../utils/organizationContext';
import {
  AdaptivePickerMode,
  resolveModalPopupContainer,
  resolveOverlayPopupContainer,
} from '../../utils/popupContainer';
import { fetchAssigneeDirectory } from '../../utils/referenceData';
import { buildAiRecordCreationSchema } from '../../utils/aiRecordCreation';
import { getFieldLabelFa } from '../../utils/fieldLabel';
import { getCanonicalModuleFields } from '../../utils/recordVariableCatalog';
import {
  getCreateRelatedRecordRelationFieldOptions,
  getCreateRelatedRecordSourceModuleOptions,
  getCreateRelatedRecordTargetModuleOptions,
  getDefaultCreateRelatedRecordRelationFieldKey,
  isCreateRelatedRecordTaskTarget,
  PROCESS_RUN_SOURCE_MODULE_ID,
} from '../../utils/workflowRelatedRecord';

const Select = AdaptiveSelectField;

interface WorkflowActionsBuilderProps {
  value: WorkflowAction[];
  onChange: (next: WorkflowAction[]) => void;
  currentModuleId: string;
  currentModuleFields: ModuleField[];
  variableFields?: ModuleField[];
  moduleOptions: WorkflowModuleOption[];
  dynamicOptions: Record<string, Array<{ label: string; value: string }>>;
  relationOptions: Record<string, Array<{ label: string; value: string }>>;
  relationSourceModuleOptions?: WorkflowModuleOption[];
  /** ماژول‌های هدف الگوی فرآیند؛ در صورت وجود، ایجاد رکورد به خود اجرای فرآیند متصل می‌شود. */
  processTargetModuleIds?: string[];
  additionalRecipientFieldOptions?: Array<{ label: string; value: string }>;
  actionOptions?: Array<{ label: string; value: WorkflowActionType }>;
  nextStageFields?: ModuleField[];
  enableNextStageActions?: boolean;
  processStageOptions?: Array<{ label: string; value: string }>;
  activationStageOptions?: Array<{ label: string; value: string }>;
  disabled?: boolean;
  overlayZIndexBase?: number;
  popupContainer?: (trigger?: HTMLElement | null) => HTMLElement;
  adaptiveMode?: AdaptivePickerMode;
  /** فقط این اقدام‌ها رندر شوند (value/onChange همچنان کل آرایه را حمل می‌کنند) — برای نمای دیاگرامی */
  visibleActionIds?: string[];
  hideAddButton?: boolean;
  hideReorderControls?: boolean;
  /** زمان‌بندی نسبی هر اقدام، ویژهٔ اعلان‌های باشگاه مشتریان. */
  customerClubReminderTiming?: boolean;
  messageSuggestion?: { text: string; variables: Array<{ key: string; label: string; example: string }> };
  /** عمق تودرتویی اقدام‌های داخلی (مثل اقدامات پس از تایید/رد در درخواست تایید). */
  nestingDepth?: number;
}

type CreateRelatedFieldMapping = {
  id: string;
  field: string;
  field_type?: string;
  source_field_type?: string;
  mode: 'static' | 'from_source' | 'from_related' | 'formula';
  value?: any;
  source_field?: string;
  formula_name?: string;
  formula_expression_text?: string;
  formula_expression_config?: any;
  date_criterion?: 'manual' | 'today' | 'yesterday' | 'now';
};

type BasicSelectOption = { label: string; value: string };

export const getDefaultActionConfig = (type: WorkflowActionType): Record<string, any> => {
  switch (type) {
    case 'send_message':
      return buildDefaultWorkflowMessageConfig();
    case 'send_note':
    case 'send_note_sms':
      return {
        recipient_fields: [],
        recipient_assignees: [],
        note_text: '',
        ...buildDefaultWorkflowAttachmentConfig(),
        variable_field: '',
        variable_target: 'note_text',
      };
    case 'send_web_form_link':
      return {
        web_form_id: '',
        related_module_id: '',
        delivery_channels: ['sms'],
        channel_configs: {
          sms: {
            recipient_fields: [],
            recipient_assignees: [],
            manual_numbers: [],
            message: 'لینک فرم برای شما ثبت شد:\n{{web_form_link}}',
          },
          email: {
            recipient_fields: [],
            manual_emails: [],
            subject: 'لینک فرم',
            body: 'برای تکمیل فرم از این لینک استفاده کنید:\n{{web_form_link}}',
          },
          bot: {
            recipient_fields: [],
            recipient_assignees: [],
            title: 'لینک فرم',
            message: 'برای تکمیل فرم از این لینک استفاده کنید:\n{{web_form_link}}',
            ...buildDefaultWorkflowAttachmentConfig(),
          },
          note: {
            recipient_fields: [],
            recipient_assignees: [],
            note_text: 'لینک فرم:\n{{web_form_link}}',
            ...buildDefaultWorkflowAttachmentConfig(),
          },
        },
      };
    case 'send_sms':
    case 'send_whatsapp_message':
      return {
        recipient_fields: [],
        recipient_assignees: [],
        manual_numbers: [],
        message: '',
        variable_field: '',
        variable_target: 'message',
      };
    case 'send_instagram_message':
      return {
        recipient_source: 'current_record',
        related_record_field: '',
        message: '',
        showcase_id: '',
        variable_field: '',
        variable_target: 'message',
      };
    case 'reply_instagram_comment':
      return {
        message: '',
        variable_field: '',
        variable_target: 'message',
      };
    case 'send_email':
      return {
        recipient_fields: [],
        manual_emails: [],
        subject: '',
        body: '',
        variable_field: '',
        variable_target: 'body',
      };
    case 'run_ai_prompt':
      return {
        capability: 'workflow_ai_prompt',
        prompt_template: '',
        output_mode: 'text',
        require_human_approval: false,
        target_module_id: '',
        allowed_field_keys: [],
        relation_field_key: '',
        delivery_channels: ['note'],
        channel_configs: {
          note: {
            recipient_fields: [],
            recipient_assignees: [],
            note_text: '{{ai_answer}}',
            ...buildDefaultWorkflowAttachmentConfig(),
          },
          sms: {
            recipient_fields: [],
            recipient_assignees: [],
            manual_numbers: [],
            message: '{{ai_answer}}',
          },
          email: {
            recipient_fields: [],
            manual_emails: [],
            subject: 'پیام هوش مصنوعی',
            body: '{{ai_answer}}',
          },
          bot: {
            recipient_fields: [],
            recipient_assignees: [],
            title: 'پیام هوش مصنوعی',
            message: '{{ai_answer}}',
            ...buildDefaultWorkflowAttachmentConfig(),
          },
          instagram: {
            message: '{{ai_answer}}',
          },
          whatsapp: {
            recipient_fields: [],
            recipient_assignees: [],
            manual_numbers: [],
            message: '{{ai_answer}}',
            ...buildDefaultWorkflowAttachmentConfig(),
          },
        },
      };
    case 'send_bot_message':
    case 'send_telegram_bot':
    case 'send_bale_bot':
    case 'send_rubika_bot':
      return {
        recipient_fields: [],
        recipient_assignees: [],
        manual_chat_ids: [],
        title: '',
        message: '',
        ...buildDefaultWorkflowAttachmentConfig(),
        variable_field: '',
        variable_target: 'message',
      };
    case 'update_record':
    case 'lock_record':
      return { target_scope: 'current_record', relation_field_key: '', stage_node_key: '', reason: '' };
    case 'request_approval':
      return {
        target_scope: 'current_record',
        relation_field_key: '',
        relation_module_id: '',
        stage_node_key: '',
        decision_mode: 'first_response',
        approver_assignees: [],
        approver_fields: [],
        override_manager_assignees: [],
        override_manager_fields: [],
        override_managers_customized: false,
        allow_edit_while_pending: false,
        edit_mode: 'role_based',
        editable_fields: [],
        require_reject_note: true,
        reason: '',
        on_approve_actions: [],
        on_reject_actions: [],
      };
    case 'condition_branch':
      return {
        label: '',
        conditions_all: [],
        conditions_any: [],
        then_actions: [],
        else_actions: [],
      };
    case 'switch_branch':
      return {
        node_title: '',
        cases: [
          {
            id: createWorkflowId(),
            label: 'مسیر ۱',
            conditions_all: [],
            conditions_any: [],
            actions: [],
          },
        ],
        default_actions: [],
      };
    case 'execute_workflow':
      return {
        target_workflow_id: '',
        target_workflow_name: '',
        target_module_id: '',
        ignore_conditions: true,
      };
    case 'update_related_record':
      return {
        target_module_id: '',
        target_module_id_field: 'source_module_id',
        target_record_id_field: 'source_record_id',
        field: '',
        value_mode: 'static',
        value: null,
        source_field: '',
      };
    case 'send_to_next_stages':
      return { field: '', value_mode: 'static', value: null, source_field: '' };
    case 'send_to_specific_stage':
      return { field: '', value_mode: 'static', value: null, source_field: '', stage_node_key: '' };
    case 'create_standalone_record':
      return { target_module_id: '', field_mappings: [] };
    case 'create_related_record':
      return { source_module_id: '', target_module_id: '', relation_field_key: '', field_mappings: [] };
    case 'copy_process_template':
    case 'execute_process':
      return { template_id: '' };
    case 'activate_next_process_stage':
      return {};
    case 'activate_specific_process_stage':
      return { stage_node_key: '' };
    case 'publish_story':
      return {
        slide_type: 'gradient',
        gradient_key: 'brand_indigo',
        text_template: '',
        expires_hours: 24,
        is_org_wide: true,
        mention_user_ids: [],
        viewer_user_ids: [],
        viewer_role_ids: [],
        notify_sms: false,
        sms_template: '',
        sms_recipient_role_ids: [],
      };
    default:
      return {};
  }
};

const getFieldLabel = (field?: ModuleField | null) => {
  if (!field?.key) return '';
  return getFieldLabelFa(field);
};

const getRelationTargetModuleId = (field?: ModuleField | null) =>
  String(
    (field?.type === FieldType.MULTI_RELATION
      ? field?.multiRelationConfig?.targetModule
      : field?.relationConfig?.targetModule)
    || ''
  ).trim();

const isProfileRecipientField = (field?: ModuleField | null) => {
  if (!field) return false;
  const key = String(field?.key || '').trim();
  const targetModuleId = getRelationTargetModuleId(field);
  return field.type === FieldType.USER
    || key === 'related_profile_id'
    || targetModuleId === 'profiles';
};

const isRoleRecipientField = (field?: ModuleField | null) => {
  if (!field) return false;
  const targetModuleId = getRelationTargetModuleId(field);
  return targetModuleId === 'org_roles' || targetModuleId === 'roles';
};

const getRequiredTargetFields = (targetModuleId: string, relationFieldKey?: string) => {
  const targetModule = MODULES[targetModuleId];
  if (!targetModule) return [] as ModuleField[];
  return (targetModule.fields || []).filter((field) => {
    if (!field?.key) return false;
    if (field.nature === 'system') return false;
    if (field.readonly === true) return false;
    if (field.key === relationFieldKey || (targetModuleId === 'invoices' && field.key === 'customer_id'
      && ['saas_tenant_org_id', 'saas_demo_request_id'].includes(relationFieldKey || ''))) return false;
    return field?.validation?.required === true;
  });
};

const FORMULA_COMPATIBLE_FIELD_TYPES = new Set<FieldType>([
  FieldType.NUMBER,
  FieldType.PRICE,
  FieldType.PERCENTAGE,
  FieldType.STOCK,
  FieldType.PERCENTAGE_OR_AMOUNT,
]);

const canFieldUseFormula = (field?: ModuleField | null) =>
  !!field && FORMULA_COMPATIBLE_FIELD_TYPES.has(field.type);

const normalizeBasicOption = (item: any): BasicSelectOption | null => {
  const value = String(item?.value ?? '').trim();
  if (!value) return null;
  return {
    label: String(item?.label ?? '').trim() || 'گزینه بدون عنوان',
    value,
  };
};

const mergeBasicOptions = (...groups: Array<Array<any> | undefined | null>): BasicSelectOption[] => {
  const optionsByValue = new Map<string, BasicSelectOption>();
  groups.forEach((group) => {
    (Array.isArray(group) ? group : []).forEach((item) => {
      const option = normalizeBasicOption(item);
      if (!option || optionsByValue.has(option.value)) return;
      optionsByValue.set(option.value, option);
    });
  });
  return Array.from(optionsByValue.values());
};

const isAssigneeValueField = (field?: ModuleField | null) => {
  if (!field) return false;
  const key = String(field?.key || '').trim();
  if (!key) return false;
  if (
    key === WORKFLOW_ASSIGNEE_FIELD_KEY
    || key.endsWith(`__${WORKFLOW_ASSIGNEE_FIELD_KEY}`)
    || key.endsWith(`::${WORKFLOW_ASSIGNEE_FIELD_KEY}`)
  ) {
    return true;
  }
  const processLinked = parseProcessLinkedFieldKey(key);
  if (processLinked?.targetFieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) return true;
  const related = parseWorkflowRelatedFieldKey(key);
  if (related?.targetFieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) return true;
  return /(^|_)assignee(_|$)/i.test(key)
    && (field.type === FieldType.RELATION || field.type === FieldType.SELECT || field.type === FieldType.USER);
};

const isMultiValueField = (field?: ModuleField | null) =>
  !!field && (
    field.type === FieldType.MULTI_SELECT
    || field.type === FieldType.MULTI_RELATION
    || field.type === FieldType.CHECKLIST
    || field.type === FieldType.TAGS
  );

const COUNTERPARTY_RECIPIENT_FIELD_KEYS = new Set([
  'customer_id',
  'related_customer',
  'supplier_id',
  'related_supplier',
]);

const getCounterpartyRecipientContextKey = (moduleId: string) =>
  `__workflow_counterparty__${moduleId}`;

const isCounterpartyRecipientField = (field?: ModuleField | null) => {
  const key = String(field?.key || '').trim();
  if (COUNTERPARTY_RECIPIENT_FIELD_KEYS.has(key)) return true;
  const targetModuleId = getRelationTargetModuleId(field);
  return (field?.type === FieldType.RELATION || field?.type === FieldType.MULTI_RELATION)
    && (targetModuleId === 'customers' || targetModuleId === 'suppliers');
};

const WorkflowActionsBuilder: React.FC<WorkflowActionsBuilderProps> = ({
  value,
  onChange,
  currentModuleId,
  currentModuleFields,
  variableFields,
  moduleOptions,
  dynamicOptions,
  relationOptions,
  relationSourceModuleOptions,
  processTargetModuleIds,
  additionalRecipientFieldOptions,
  actionOptions,
  nextStageFields,
  enableNextStageActions = false,
  processStageOptions = [],
  activationStageOptions = [],
  disabled = false,
  overlayZIndexBase = 1400,
  popupContainer: popupContainerProp,
  adaptiveMode = 'auto',
  visibleActionIds,
  hideAddButton = false,
  hideReorderControls = false,
  customerClubReminderTiming = false,
  messageSuggestion,
  nestingDepth = 0,
}) => {
  const { message } = App.useApp();
  const safeValue = Array.isArray(value) ? value : [];
  const visibleActionIdSet = Array.isArray(visibleActionIds)
    ? new Set(visibleActionIds.map((id) => String(id)))
    : null;
  const renderedActions = visibleActionIdSet
    ? safeValue.filter((action) => visibleActionIdSet.has(String(action.id)))
    : safeValue;
  const [templateModalTarget, setTemplateModalTarget] = useState<{ actionId: string; fieldKey: string; title: string } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [callableWorkflows, setCallableWorkflows] = useState<Array<{
    id: string;
    name: string;
    module_id: string;
    trigger_type: string;
    conditions_count: number;
    is_active: boolean;
  }>>([]);
  const hasExecuteWorkflowAction = useMemo(
    () => safeValue.some((a) => a?.type === 'execute_workflow'),
    [safeValue],
  );
  useEffect(() => {
    if (!hasExecuteWorkflowAction || callableWorkflows.length > 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase
          .from('workflows')
          .select('id, name, module_id, trigger_type, conditions_all, conditions_any, is_active')
          .eq('scope_type', 'standard')
          .order('name', { ascending: true })
          .limit(200);
        if (cancelled || !Array.isArray(data)) return;
        setCallableWorkflows(data.map((row: any) => ({
          id: String(row.id || ''),
          name: String(row.name || 'بدون نام'),
          module_id: String(row.module_id || ''),
          trigger_type: String(row.trigger_type || 'on_create'),
          conditions_count:
            (Array.isArray(row.conditions_all) ? row.conditions_all.length : 0)
            + (Array.isArray(row.conditions_any) ? row.conditions_any.length : 0),
          is_active: row.is_active !== false,
        })));
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [callableWorkflows.length, hasExecuteWorkflowAction]);
  const textSelectionRef = useRef<Record<string, { start: number; end: number }>>({});
  const [activeTextTargetByAction, setActiveTextTargetByAction] = useState<Record<string, string>>({});
  const [instagramShowcaseOptions, setInstagramShowcaseOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [formulaModalTarget, setFormulaModalTarget] = useState<
    | { mode: 'action'; actionId: string; fieldKey: string }
    | { mode: 'mapping'; actionId: string; mappingId: string; fieldKey: string }
    | null
  >(null);
  const popupContainer = useCallback(
    (node?: HTMLElement | null) => popupContainerProp?.(node) || resolveOverlayPopupContainer(node),
    [popupContainerProp]
  );
  const identityPickerPopupContainer = useCallback(
    (node?: HTMLElement | null) => resolveModalPopupContainer(node),
    []
  );
  const textSelectionKey = useCallback((actionId: string, fieldKey: string) => `${actionId}:${fieldKey}`, []);
  const rememberTextSelection = useCallback((actionId: string, fieldKey: string, element: HTMLInputElement | HTMLTextAreaElement) => {
    textSelectionRef.current[textSelectionKey(actionId, fieldKey)] = {
      start: Number.isFinite(element.selectionStart) ? Number(element.selectionStart) : String(element.value || '').length,
      end: Number.isFinite(element.selectionEnd) ? Number(element.selectionEnd) : String(element.value || '').length,
    };
    setActiveTextTargetByAction((current) => current[actionId] === fieldKey ? current : { ...current, [actionId]: fieldKey });
  }, [textSelectionKey]);
  const textCaretProps = useCallback((actionId: string, fieldKey: string) => ({
    onFocus: (event: any) => rememberTextSelection(actionId, fieldKey, event.currentTarget),
    onSelect: (event: any) => rememberTextSelection(actionId, fieldKey, event.currentTarget),
    onKeyUp: (event: any) => rememberTextSelection(actionId, fieldKey, event.currentTarget),
    onClick: (event: any) => rememberTextSelection(actionId, fieldKey, event.currentTarget),
  }), [rememberTextSelection]);
  useEffect(() => {
    let active = true;
    void supabase.from('instagram_product_showcases').select('id,name').eq('is_active', true).order('name').limit(100)
      .then(({ data }) => { if (active) setInstagramShowcaseOptions((data || []).map((row: any) => ({ value: String(row.id), label: String(row.name || 'ویترین محصولات') }))); });
    return () => { active = false; };
  }, []);

  const commonSelectProps = {
    showSearch: true,
    optionFilterProp: 'label' as const,
    getPopupContainer: popupContainer,
    modalContainer: popupContainer,
    popupMatchSelectWidth: false,
    listHeight: 260,
    virtual: false,
    overlayZIndexBase,
    adaptiveMode,
  };

  const updatableFieldOptions = useMemo(
    () =>
      currentModuleFields
        .filter((f) => !!f?.key && f?.readonly !== true && f?.nature !== 'system')
        .map((field) => ({
          label: getFieldLabel(field),
          value: field.key,
        })),
    [currentModuleFields]
  );
  const nextStageFieldOptions = useMemo(
    () =>
      (Array.isArray(nextStageFields) ? nextStageFields : [])
        .filter((f) => !!f?.key && f?.readonly !== true && f?.nature !== 'system')
        .map((field) => ({
          label: getFieldLabel(field),
          value: field.key,
        })),
    [nextStageFields]
  );

  const variableFieldOptions = useMemo(
    () =>
      (Array.isArray(variableFields) && variableFields.length > 0 ? variableFields : currentModuleFields)
        .filter((f) => !!f?.key)
        .flatMap((field) => {
          const label = getFieldLabel(field);
          const options = [{ label, value: field.key }];
          if (field.type === FieldType.TASK_CHECKLIST) {
            for (const [key, title] of Object.entries(CHECKLIST_WORKFLOW_VARIABLES)) {
              options.push({ label: `${label} — ${title}`, value: `${field.key}.${key}` });
            }
          }
          return options;
        }),
    [currentModuleFields, variableFields]
  );
  const variableFieldCatalog = useMemo(
    () => Array.from(new Map(
      (Array.isArray(variableFields) && variableFields.length > 0 ? variableFields : currentModuleFields)
        .filter((field) => !!String(field?.key || '').trim())
        .map((field) => [String(field.key).trim(), field] as const)
    ).values()),
    [currentModuleFields, variableFields],
  );
  const communicationFieldSource = useMemo(
    () => Array.from(new Map(
      [
        ...(Array.isArray(variableFields) && variableFields.length > 0 ? variableFields : currentModuleFields),
        ...getCanonicalModuleFields(currentModuleId),
      ]
        .filter((field) => !!String(field?.key || '').trim())
        .map((field) => [String(field.key).trim(), field] as const)
    ).values()),
    [currentModuleFields, currentModuleId, variableFields]
  );
  const sourceVariableFields = useMemo(
    () => variableFieldCatalog.filter((field) => {
      const key = String(field.key || '');
      return !key.startsWith('__linked__')
        && !key.startsWith('__workflow_related__')
        && !key.startsWith('previous_stage__');
    }),
    [variableFieldCatalog],
  );
  const relatedVariableFields = useMemo(
    () => variableFieldCatalog.filter((field) => {
      const key = String(field.key || '');
      return key.startsWith('__linked__')
        || key.startsWith('__workflow_related__')
        || key.startsWith('previous_stage__');
    }),
    [variableFieldCatalog],
  );
  const assigneeRecipientFieldOptions = useMemo(
    () =>
      communicationFieldSource
        .filter((field) => {
          const key = String(field?.key || '');
          return key === '__workflow_assignee'
            || key === '__task____workflow_assignee'
            || key.endsWith('____workflow_assignee')
            || key.startsWith('__comm_recipient__');
        })
        .map((field) => ({ label: getFieldLabel(field), value: field.key })),
    [communicationFieldSource]
  );
  const recipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...((additionalRecipientFieldOptions || []).map((item) => [String(item.value), item] as const)),
      ...assigneeRecipientFieldOptions.map((item) => [String(item.value), item] as const),
    ]).values()),
    [additionalRecipientFieldOptions, assigneeRecipientFieldOptions]
  );
  const noteScopedRecipientFieldOptions = useMemo(
    () => communicationFieldSource
      .filter((field) => {
        const key = String(field?.key || '').trim();
        if (!key) return false;
        if (
          key === WORKFLOW_ASSIGNEE_FIELD_KEY
          || key === '__task____workflow_assignee'
          || key.endsWith('____workflow_assignee')
          || key.startsWith('__comm_recipient__')
        ) {
          return false;
        }
        return isProfileRecipientField(field) || isRoleRecipientField(field);
      })
      .map((field) => ({
        label: getFieldLabel(field),
        value: createWorkflowNoteRecipientFieldKey(
          String(field.key || ''),
          isRoleRecipientField(field) ? 'role' : 'user',
        ),
      })),
    [communicationFieldSource]
  );
  const getMultiRelationTargetFieldOptions = useCallback((
    matcher: (targetField: ModuleField, targetModuleId: string) => boolean,
    fallbackLabel: string,
  ) =>
    communicationFieldSource
      .filter((field) => field.type === FieldType.MULTI_RELATION && field.multiRelationConfig?.targetModule)
      .flatMap((field) => {
        const targetModuleId = String(field.multiRelationConfig?.targetModule || '').trim();
        const targetFields = MODULES[targetModuleId]?.fields || [];
        return targetFields
          .filter((targetField) => !!String(targetField?.key || '').trim() && matcher(targetField, targetModuleId))
          .map((targetField) => ({
            label: `${getFieldLabel(field)} (${getFieldLabelFa(targetField, { fallback: fallbackLabel })})`,
            value: createWorkflowMultiRelationFieldKey(
              field.key,
              targetModuleId,
              String(targetField.key || '').trim(),
            ),
          }));
      }),
    [communicationFieldSource]
  );
  // مرجع یکپارچهٔ فیلدهای مقصد پیام: فیلد مستقیم، رابطهٔ تکی/چندتایی و شناسه‌های سیستمی کاربر.
  // با اضافه‌شدن فیلد جدید به کانفیگ ماژول مقصد، این مسیر نیز بدون تغییر جداگانه آن را پوشش می‌دهد.
  const getCommunicationTargetFieldOptions = useCallback((
    matcher: (targetField: ModuleField, targetModuleId: string) => boolean,
    fallbackLabel: string,
  ) => {
    const options = communicationFieldSource.flatMap((field) => {
      const fieldKey = String(field?.key || '').trim();
      if (!fieldKey) return [];

      const directOption = matcher(field, currentModuleId)
        ? [{ label: getFieldLabel(field), value: fieldKey }]
        : [];
      const targetModuleId = isProfileRecipientField(field)
        ? 'profiles'
        : getRelationTargetModuleId(field);
      if (!targetModuleId || ![
        FieldType.RELATION,
        FieldType.MULTI_RELATION,
        FieldType.USER,
      ].includes(field.type)) {
        return directOption;
      }

      const targetFields = MODULES[targetModuleId]?.fields || [];
      const relatedOptions = targetFields
        .filter((targetField) => !!String(targetField?.key || '').trim() && matcher(targetField, targetModuleId))
        .map((targetField) => ({
          label: `${getFieldLabel(field)} (${getFieldLabelFa(targetField, { fallback: fallbackLabel })})`,
          value: field.type === FieldType.MULTI_RELATION
            ? createWorkflowMultiRelationFieldKey(fieldKey, targetModuleId, String(targetField.key || '').trim())
            : createWorkflowRelatedFieldKey(fieldKey, targetModuleId, String(targetField.key || '').trim()),
        }));
      return [...directOption, ...relatedOptions];
    });
    return Array.from(new Map(options.map((item) => [String(item.value), item] as const)).values());
  }, [communicationFieldSource, currentModuleId]);
  const multiRelationProfileRecipientFields = useMemo(
    () => getMultiRelationTargetFieldOptions(
      (targetField, targetModuleId) => {
        const key = String(targetField?.key || '').trim();
        return key === 'related_profile_id'
          || targetField.type === FieldType.USER
          || getRelationTargetModuleId(targetField) === 'profiles'
          || (targetModuleId === 'profiles' && key === 'id');
      },
      'کاربر مرتبط',
    ),
    [getMultiRelationTargetFieldOptions]
  );
  const multiRelationRoleRecipientFields = useMemo(
    () => getMultiRelationTargetFieldOptions(
      (targetField, targetModuleId) => {
        const key = String(targetField?.key || '').trim();
        return getRelationTargetModuleId(targetField) === 'org_roles'
          || getRelationTargetModuleId(targetField) === 'roles'
          || ((targetModuleId === 'org_roles' || targetModuleId === 'roles') && key === 'id');
      },
      'نقش مرتبط',
    ),
    [getMultiRelationTargetFieldOptions]
  );
  const noteRecipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...recipientFieldOptions.map((item) => [String(item.value), item] as const),
      ...noteScopedRecipientFieldOptions.map((item) => [String(item.value), item] as const),
      ...multiRelationProfileRecipientFields.map((item) => [String(item.value), item] as const),
      ...multiRelationRoleRecipientFields.map((item) => [String(item.value), item] as const),
    ]).values()),
    [recipientFieldOptions, noteScopedRecipientFieldOptions, multiRelationProfileRecipientFields, multiRelationRoleRecipientFields]
  );
  const smsCommunicationFieldOptions = useMemo(
    () => getCommunicationTargetFieldOptions(
      (field) => field.type === FieldType.PHONE || /mobile|phone|whatsapp/i.test(String(field?.key || '')),
      'شماره',
    ),
    [getCommunicationTargetFieldOptions]
  );
  const emailCommunicationFieldOptions = useMemo(
    () => getCommunicationTargetFieldOptions(
      (field) => /email/i.test(String(field?.key || '')),
      'ایمیل',
    ),
    [getCommunicationTargetFieldOptions]
  );
  const smsRecipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...recipientFieldOptions.map((item) => [String(item.value), item] as const),
      // فیلدهای کاربرمحورِ مرکزی (از جمله ایجادکننده و آخرین ویرایشگر) باید
      // برای پیامک نیز همان گزینه‌های امن و قابل‌تفسیر یادداشت را داشته باشند.
      ...noteScopedRecipientFieldOptions.map((item) => [String(item.value), item] as const),
      ...smsCommunicationFieldOptions.map((item) => [String(item.value), item] as const),
    ]).values()),
    [recipientFieldOptions, noteScopedRecipientFieldOptions, smsCommunicationFieldOptions]
  );
  const emailRecipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...recipientFieldOptions.map((item) => [String(item.value), item] as const),
      ...emailCommunicationFieldOptions.map((item) => [String(item.value), item] as const),
    ]).values()),
    [recipientFieldOptions, emailCommunicationFieldOptions]
  );
  const botRecipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...recipientFieldOptions.map((item) => [String(item.value), item] as const),
      ...(currentModuleId === 'customers'
        ? [[getCounterpartyRecipientContextKey('customers'), { label: 'همین مشتری', value: getCounterpartyRecipientContextKey('customers') }] as const]
        : currentModuleId === 'suppliers'
          ? [[getCounterpartyRecipientContextKey('suppliers'), { label: 'همین تامین‌کننده', value: getCounterpartyRecipientContextKey('suppliers') }] as const]
          : []),
      ...communicationFieldSource
        .filter(isCounterpartyRecipientField)
        .map((field) => [String(field.key), { label: getFieldLabel(field), value: String(field.key) }] as const),
    ]).values()),
    [communicationFieldSource, currentModuleId, recipientFieldOptions]
  );
  const unifiedMessageRecipientFieldOptions = useMemo(
    () => Array.from(new Map([
      ...noteRecipientFieldOptions,
      ...smsRecipientFieldOptions,
      ...emailRecipientFieldOptions,
      ...botRecipientFieldOptions,
    ].map((item) => [String(item.value), item] as const)).values()),
    [noteRecipientFieldOptions, smsRecipientFieldOptions, emailRecipientFieldOptions, botRecipientFieldOptions],
  );
  const noteRecipientOptionValueSet = useMemo(
    () => new Set(noteRecipientFieldOptions.map((item) => String(item.value || '').trim()).filter(Boolean)),
    [noteRecipientFieldOptions]
  );
  const noteScopedFieldMap = useMemo(
    () => new Map(
      communicationFieldSource
        .filter((field) => !!String(field?.key || '').trim())
        .map((field) => [String(field.key).trim(), field] as const)
    ),
    [communicationFieldSource]
  );
  const renderIdentityRecipientPicker = (
    value: unknown,
    onChange: (nextValue: string[]) => void,
    placeholder: string,
  ) => (
    <AdaptiveIdentityPicker
      mode="multiple"
      scopes={['user', 'role', 'chat_group']}
      value={Array.isArray(value) ? value.map((item) => String(item || '')).filter(Boolean) : []}
      disabled={disabled}
      onChange={(nextValue) => onChange(Array.isArray(nextValue) ? nextValue : [])}
      placeholder={placeholder}
      pickerTitle="انتخاب کاربر، نقش یا گروه داخلی"
      className="w-full"
      getPopupContainer={identityPickerPopupContainer}
      modalContainer={identityPickerPopupContainer}
      preferLocalPopupContainer
      overlayZIndexBase={overlayZIndexBase}
      adaptiveMode={adaptiveMode}
    />
  );
  const [workflowAssigneeRoleOptions, setWorkflowAssigneeRoleOptions] = useState<Array<{ label: string; value: string }>>([]);
  const assigneeRoleOptions = useMemo(
    () => workflowAssigneeRoleOptions.map((role) => ({
      label: `نقش: ${role.label}`,
      value: `role:${role.value}`,
    })),
    [workflowAssigneeRoleOptions]
  );
  const [webFormOptions, setWebFormOptions] = useState<Array<{ label: string; value: string; targetModuleId: string }>>([]);
  useEffect(() => {
    let cancelled = false;

    const loadStoryAudienceDirectory = async () => {
      const directory = await fetchAssigneeDirectory(supabase);
      if (cancelled) return;

      setWorkflowAssigneeRoleOptions(
        directory.roles.map((role) => ({
          label: role.title,
          value: role.id,
        }))
      );
    };

    void loadStoryAudienceDirectory();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;

    const loadWebForms = async () => {
      const { data, error } = await supabase
        .from('web_forms')
        .select('id, name, route_slug, target_module_id, form_type, is_active')
        .eq('is_active', true)
        .order('name', { ascending: true })
        .limit(300);
      if (cancelled) return;
      if (error) {
        setWebFormOptions([]);
        return;
      }
      setWebFormOptions(
        (data || [])
          .map((row: any) => {
            const id = String(row?.id || '').trim();
            const targetModuleId = String(row?.target_module_id || '').trim();
            if (!id || !targetModuleId) return null;
            const moduleTitle = MODULES[targetModuleId]?.titles?.fa || targetModuleId;
            const routeSlug = String(row?.route_slug || '').trim();
            const name = String(row?.name || routeSlug || 'وب‌فرم').trim();
            return {
              value: id,
              targetModuleId,
              label: `${name} (${moduleTitle}${routeSlug ? ` / ${routeSlug}` : ''})`,
            };
          })
          .filter((item): item is { label: string; value: string; targetModuleId: string } => Boolean(item))
      );
    };

    void loadWebForms();
    return () => {
      cancelled = true;
    };
  }, []);
  const templateVariableOptions = useMemo(
    () => {
      const sourceFields = (Array.isArray(variableFields) && variableFields.length > 0 ? variableFields : currentModuleFields)
        .filter((field) => !!String(field?.key || '').trim())
        .map((field) => {
          const key = String(field?.key || '').trim();
          return {
            key,
            label: getFieldLabel(field),
            token: `{{${key}}}`,
          };
        });
      return Array.from(new Map(sourceFields.map((item) => [item.key, item] as const)).values());
    },
    [currentModuleFields, variableFields]
  );
  const formulaVariableOptions = useMemo(
    () => templateVariableOptions.map((item) => ({
      label: item.label,
      token: item.token,
    })),
    [templateVariableOptions]
  );
  const webFormRelationModuleOptions = useMemo(() => {
    const baseOptions = relationSourceModuleOptions && relationSourceModuleOptions.length > 0
      ? relationSourceModuleOptions
      : [{ label: MODULES[currentModuleId]?.titles?.fa || currentModuleId, value: currentModuleId }];
    return Array.from(
      new Map(
        baseOptions
          .map((item) => {
            const value = String(item?.value || '').trim();
            if (!value) return null;
            return [value, {
              label: String(item?.label || MODULES[value]?.titles?.fa || value).trim() || value,
              value,
            }] as const;
          })
          .filter(Boolean) as Array<readonly [string, { label: string; value: string }]>
      ).values()
    );
  }, [currentModuleId, relationSourceModuleOptions]);
  // در اتوماسیون فرآیند، «رکورد مرتبط» الزاماً relation مستقیم دیتابیسی با
  // رکورد مرجع ندارد؛ مجموعهٔ مجاز همان ماژول‌های هدف الگوی فرآیند است.
  const processRelatedTargetModuleIds = useMemo(() => {
    const explicitTargetModuleIds = (Array.isArray(processTargetModuleIds) ? processTargetModuleIds : [])
      .map((moduleId) => String(moduleId || '').trim())
      .filter((moduleId) => Boolean(moduleId && MODULES[moduleId]));
    if (explicitTargetModuleIds.length > 0) return Array.from(new Set(explicitTargetModuleIds));
    return currentModuleId === 'tasks' && (relationSourceModuleOptions?.length || 0) > 0
      ? webFormRelationModuleOptions.map((option) => String(option.value || '').trim()).filter(Boolean)
      : [];
  }, [currentModuleId, processTargetModuleIds, relationSourceModuleOptions, webFormRelationModuleOptions]);
  const createRelatedSourceModuleOptions = useMemo(
    () => getCreateRelatedRecordSourceModuleOptions(
      webFormRelationModuleOptions,
      processRelatedTargetModuleIds,
    ),
    [processRelatedTargetModuleIds, webFormRelationModuleOptions],
  );
  const defaultCreateRelatedSourceModuleId = processRelatedTargetModuleIds.length > 0
    ? PROCESS_RUN_SOURCE_MODULE_ID
    : String(webFormRelationModuleOptions[0]?.value || currentModuleId).trim();
  const getRelatedTargetModuleOptions = useCallback(
    (sourceModuleId: string) => getCreateRelatedRecordTargetModuleOptions(
      sourceModuleId,
      moduleOptions,
      processRelatedTargetModuleIds,
    ),
    [moduleOptions, processRelatedTargetModuleIds]
  );

  const processLockLinkedRecordOptions = useMemo(() => {
    const baseOptions = relationSourceModuleOptions && relationSourceModuleOptions.length > 0
      ? relationSourceModuleOptions
      : [];
    return Array.from(
      new Map(
        baseOptions
          .map((item) => {
            const moduleId = String(item?.value || '').trim();
            if (!moduleId || !MODULES[moduleId]) return null;
            const moduleTitle = String(item?.label || MODULES[moduleId]?.titles?.faSingular || MODULES[moduleId]?.titles?.fa || moduleId).trim() || moduleId;
            return [moduleId, {
              label: `رکورد لینک‌شده ${moduleTitle}`,
              value: createProcessLinkedFieldKey(moduleId, 'id'),
            }] as const;
          })
          .filter(Boolean) as Array<readonly [string, { label: string; value: string }]>
      ).values()
    );
  }, [relationSourceModuleOptions]);

  const processTemplateOptions = relationOptions.process_template_id || [];
  const effectiveActivationStageOptions = activationStageOptions.length > 0
    ? activationStageOptions
    : processStageOptions;
  const canUseProcessTemplateActions = supportsWorkflowProcessTemplateActions(currentModuleId);
  const organizationId = getSelectedOrganizationId();
  const [saasActionPermission, setSaasActionPermission] = useState<{ moduleId: string; orgId: string | null } | null>(null);
  const canUseSaasActions = saasActionPermission?.moduleId === currentModuleId && saasActionPermission?.orgId === organizationId;
  useEffect(() => {
    setSaasActionPermission(null);
    if (!['saas_orgs', 'saas_demo_requests', 'invoices'].includes(currentModuleId)) return;
    let current = true;
    void Promise.resolve(supabase.rpc('saas_lifecycle_workflows_allowed')).then(({ data, error }) => {
      if (current && !error && data === true) setSaasActionPermission({ moduleId: currentModuleId, orgId: organizationId });
    }).catch(() => {});
    return () => { current = false; };
  }, [currentModuleId, organizationId]);
  const effectiveActionTypeOptions = useMemo(() => {
    const supplementalOptions: Array<{ label: string; value: WorkflowActionType }> = [
      { label: 'ارسال یادداشت + اطلاع‌رسانی پیامکی', value: 'send_note_sms' as WorkflowActionType },
    ];
    const baseOptions = actionOptions && actionOptions.length > 0
      ? actionOptions
      : actionTypeOptions.filter((option) => (
          ![
            'send_note',
            'send_sms',
            'send_whatsapp_message',
            'send_email',
            'send_bot_message',
            'send_web_form_link',
          ].includes(option.value)
          && (option.value !== 'request_approval' || nestingDepth < 1)
          && (option.value !== 'reply_instagram_comment' || currentModuleId === 'instagram_interaction_events')
          && (option.value !== 'send_to_next_stages' || enableNextStageActions)
          && (
            ![
              'activate_next_process_stage',
              'activate_specific_process_stage',
              'send_to_specific_stage',
            ].includes(option.value)
            || (option.value === 'activate_specific_process_stage'
              ? effectiveActivationStageOptions.length > 0
              : processStageOptions.length > 0)
          )
        ));
    const optionsByValue = new Map(
      [...baseOptions, ...supplementalOptions].filter(({ value }) =>
        value === 'send_saas_invoice' ? canUseSaasActions
          : value === 'apply_saas_invoice_access' ? canUseSaasActions && currentModuleId === 'invoices' : true,
      ).map((option) => [String(option.value), option] as const)
    );
    safeValue.forEach((action) => {
      const actionType = String(action?.type || '') as WorkflowActionType;
      if (actionType === 'send_saas_invoice' || actionType === 'apply_saas_invoice_access') return;
      if (!actionType || optionsByValue.has(actionType)) return;
      if (isWorkflowMessageActionType(actionType)) {
        optionsByValue.set(actionType, { label: 'ارسال پیام (ثبت‌شده)', value: actionType });
        return;
      }
      const legacyOption = actionTypeOptions.find((option) => option.value === actionType);
      if (legacyOption) {
        optionsByValue.set(actionType, { ...legacyOption, label: `${legacyOption.label} (غیرفعال)` });
      }
    });
    return Array.from(optionsByValue.values());
  }, [actionOptions, canUseSaasActions, currentModuleId, effectiveActivationStageOptions.length, enableNextStageActions, nestingDepth, processStageOptions.length, safeValue]);

  const addActionByType = (type: WorkflowActionType) => {
    const next = [
      ...safeValue,
      {
        id: createWorkflowId(),
        type,
        config: getDefaultActionConfig(type),
      },
    ];
    onChange(next);
  };

  const duplicateAction = (id: string) => {
    const idx = safeValue.findIndex((item) => item.id === id);
    if (idx < 0) return;
    const source = safeValue[idx];
    const cloned: WorkflowAction = {
      id: createWorkflowId(),
      type: source.type,
      config: JSON.parse(JSON.stringify(source.config || {})),
    };
    const next = [...safeValue];
    next.splice(idx + 1, 0, cloned);
    onChange(next);
  };

  const updateAction = (id: string, patch: Partial<WorkflowAction>) => {
    const next = safeValue.map((item) => {
      if (item.id !== id) return item;
      return { ...item, ...patch };
    });
    onChange(next);
  };

  const updateActionConfig = (id: string, configPatch: Record<string, any>) => {
    const next = safeValue.map((item) => {
      if (item.id !== id) return item;
      return { ...item, config: { ...(item.config || {}), ...configPatch } };
    });
    onChange(next);
  };

  const removeAction = (id: string) => {
    onChange(safeValue.filter((item) => item.id !== id));
  };

  const appendTemplateTextToActionField = useCallback((actionId: string, fieldKey: string, insertedText: string) => {
    const normalizedText = String(insertedText || '');
    if (!normalizedText) return;
    const action = safeValue.find((item) => item.id === actionId);
    const currentValue = String(action?.config?.[fieldKey] || '');
    const nextValue = currentValue
      ? `${currentValue}${currentValue.endsWith('\n') ? '' : '\n'}${normalizedText}`
      : normalizedText;
    updateActionConfig(actionId, { [fieldKey]: nextValue });
  }, [safeValue]);

  const openTemplateModal = useCallback((actionId: string, fieldKey: string, title: string) => {
    setTemplateModalTarget({ actionId, fieldKey, title });
  }, []);

  const templateModalZIndex = Math.max(overlayZIndexBase + 260, 0);

  const renderMessageTemplateButton = useCallback((actionId: string, fieldKey: string, title: string) => (
    <Button
      size="small"
      icon={<SnippetsOutlined />}
      disabled={disabled}
      onClick={() => openTemplateModal(actionId, fieldKey, title)}
    >
      پیام‌های آماده
    </Button>
  ), [disabled, openTemplateModal]);

  const moveAction = (fromIndex: number, direction: -1 | 1) => {
    const toIndex = fromIndex + direction;
    if (toIndex < 0 || toIndex >= safeValue.length) return;
    const next = [...safeValue];
    const temp = next[fromIndex];
    next[fromIndex] = next[toIndex];
    next[toIndex] = temp;
    onChange(next);
  };

  const getFieldSelectOptions = (field: ModuleField | undefined) => {
    if (!field) return [];
    const includeRoleAssigneeOptions = isAssigneeValueField(field);
    // مسئول‌های گردش کار از فهرست مرکزی کاربر/نقش می‌آیند؛ آن‌ها را با
    // AdaptiveSelectField رندر می‌کنیم تا رفتار popup و انتخاب چندتایی با
    // سایر فیلدهای تطبیقی یکسان بماند.
    if (field.dynamicOptionsCategory && !includeRoleAssigneeOptions) {
      return includeRoleAssigneeOptions
        ? mergeBasicOptions(dynamicOptions[field.dynamicOptionsCategory], assigneeRoleOptions)
        : dynamicOptions[field.dynamicOptionsCategory] || [];
    }
    const fieldKey = String(field.key || '').trim();
    const hasAssigneeDirectoryOptions =
      fieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY
      || fieldKey === `__task__${WORKFLOW_ASSIGNEE_FIELD_KEY}`
      || fieldKey.endsWith(`__${WORKFLOW_ASSIGNEE_FIELD_KEY}`)
      || fieldKey.endsWith(`::${WORKFLOW_ASSIGNEE_FIELD_KEY}`);
    if (hasAssigneeDirectoryOptions && relationOptions[field.key]) {
      return mergeBasicOptions(relationOptions[field.key], assigneeRoleOptions);
    }
    if (
      field.type === FieldType.RELATION
      || field.type === FieldType.MULTI_RELATION
      || field.type === FieldType.USER
    ) {
      return mergeBasicOptions(
        relationOptions[field.key],
        includeRoleAssigneeOptions ? assigneeRoleOptions : []
      );
    }
    return mergeBasicOptions(
      field.options || [],
      includeRoleAssigneeOptions ? assigneeRoleOptions : []
    );
  };

  const getCompatibleSourceFieldOptions = (
    targetField: ModuleField | undefined,
    sourceScope: 'source' | 'related',
  ) => {
    const sourceFields = sourceScope === 'related' ? relatedVariableFields : sourceVariableFields;
    return getCompatibleWorkflowSourceFields(targetField, sourceFields)
      .map((field) => ({ label: getFieldLabel(field), value: String(field.key || '') }))
      .filter((option) => Boolean(option.value));
  };

  const renderTypedValueInput = (
    field: ModuleField | undefined,
    value: any,
    onValueChange: (nextValue: any) => void,
    dateCriterion: 'manual' | 'today' | 'yesterday' | 'now' = 'manual',
    onDateCriterionChange?: (nextValue: 'manual' | 'today' | 'yesterday' | 'now') => void,
  ) => {
    if (!field) {
      return <Input disabled placeholder="ابتدا فیلد را انتخاب کنید" />;
    }

    if (field.type === FieldType.TASK_CHECKLIST) {
      return <div className="min-w-0">
        <TaskChecklistField value={value} onChange={onValueChange} disabled={disabled} plan />
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">با اجرای این اقدام، چک‌لیست مقصد با این ردیف‌ها جایگزین می‌شود.</p>
      </div>;
    }
    const options = getFieldSelectOptions(field);

    if (isAssigneeValueField(field) || isCentralWorkflowAssigneeField(field)) {
      return (
        <AdaptiveIdentityPicker
          value={value || undefined}
          onChange={(nextValue) => onValueChange(nextValue || null)}
          scopes={['user', 'role']}
          disabled={disabled}
          className="w-full"
          placeholder="انتخاب مسئول یا نقش"
          pickerTitle={getFieldLabel(field)}
          adaptiveMode={adaptiveMode}
          overlayZIndexBase={overlayZIndexBase}
        />
      );
    }

    const dateCriteria = getWorkflowDateCriteria(field);
    const renderDateCriterion = (input: React.ReactNode) => dateCriteria.length > 0 && onDateCriterionChange ? (
      <div className="space-y-2">
        <div className="text-xs text-gray-500">
          {field.type === FieldType.DATETIME ? 'معیار تاریخ و زمان' : 'معیار تاریخ'}
        </div>
        <AdaptiveSelectField
          {...commonSelectProps}
          value={dateCriterion}
          options={dateCriteria}
          disabled={disabled}
          onChange={(nextValue) => onDateCriterionChange(String(nextValue || 'manual') as any)}
          placeholder="معیار تاریخ"
          pickerTitle="معیار تاریخ یا تاریخ و زمان"
        />
        {dateCriterion === 'manual' ? input : (
          <div className="h-10 flex items-center rounded-md border border-dashed border-blue-200 bg-blue-50 px-3 text-xs text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
            مقدار در لحظهٔ اجرای گردش کار و بر اساس زمان تهران تعیین می‌شود.
          </div>
        )}
      </div>
    ) : input;

    if (field.dynamicOptionsCategory) {
      return (
        <DynamicSelectField
          value={value}
          onChange={(nextVal) => onValueChange(normalizeWorkflowValueByFieldType(field, nextVal))}
          options={options}
          category={field.dynamicOptionsCategory}
          mode={isMultiValueField(field) ? 'multiple' : undefined}
          className="w-full"
          disabled={disabled}
          getPopupContainer={popupContainer as any}
          overlayZIndexBase={overlayZIndexBase}
          adaptiveMode={adaptiveMode}
          pickerTitle={getFieldLabel(field)}
        />
      );
    }

    if (field.type === FieldType.CHECKBOX) {
      return (
        <div className="h-10 flex items-center px-1">
          <Switch checked={!!value} disabled={disabled} onChange={onValueChange} />
        </div>
      );
    }

    if (
      field.type === FieldType.SELECT ||
      field.type === FieldType.STATUS ||
      field.type === FieldType.RELATION ||
      field.type === FieldType.MULTI_RELATION ||
      field.type === FieldType.USER ||
      field.type === FieldType.MULTI_SELECT ||
      field.type === FieldType.CHECKLIST ||
      field.type === FieldType.TAGS
    ) {
      return (
        <AdaptiveSelectField
          {...commonSelectProps}
          mode={isMultiValueField(field) ? 'multiple' : undefined}
          value={isMultiValueField(field)
            ? (Array.isArray(value) ? value : value ? [value] : [])
            : value}
          options={options}
          disabled={disabled}
          onChange={(nextVal) => onValueChange(normalizeWorkflowValueByFieldType(field, nextVal))}
          className="w-full"
          placeholder="مقدار"
          pickerTitle={getFieldLabel(field)}
        />
      );
    }

    if (
      field.type === FieldType.NUMBER ||
      field.type === FieldType.PRICE ||
      field.type === FieldType.PERCENTAGE ||
      field.type === FieldType.STOCK
    ) {
      return (
        <InputNumber
          className="w-full persian-number"
          value={value}
          disabled={disabled}
          onChange={(nextVal) => onValueChange(normalizeWorkflowValueByFieldType(field, nextVal))}
          placeholder="عدد"
        />
      );
    }

    if (field.type === FieldType.DATE) {
      return renderDateCriterion(
        <PersianDatePicker
          type="DATE"
          value={value || null}
          onChange={onValueChange}
          disabled={disabled}
          placeholder="تاریخ"
          modalContainer={popupContainer}
          overlayZIndexBase={overlayZIndexBase}
          adaptiveMode={adaptiveMode}
          pickerTitle={getFieldLabel(field)}
        />
      );
    }

    if (field.type === FieldType.TIME) {
      return (
        <PersianDatePicker
          type="TIME"
          value={value || null}
          onChange={onValueChange}
          disabled={disabled}
          placeholder="ساعت"
          modalContainer={popupContainer}
          overlayZIndexBase={overlayZIndexBase}
          adaptiveMode={adaptiveMode}
          pickerTitle={getFieldLabel(field)}
        />
      );
    }

    if (field.type === FieldType.DATETIME) {
      return renderDateCriterion(
        <PersianDatePicker
          type="DATETIME"
          value={value || null}
          onChange={onValueChange}
          disabled={disabled}
          placeholder="تاریخ و زمان"
          modalContainer={popupContainer}
          overlayZIndexBase={overlayZIndexBase}
          adaptiveMode={adaptiveMode}
          pickerTitle={getFieldLabel(field)}
        />
      );
    }

    if (field.type === FieldType.LONG_TEXT || field.type === FieldType.SUPER_LONG_TEXT) {
      return (
        <RichTextEditor
          value={value}
          disabled={disabled}
          onChange={onValueChange}
          minRows={field.type === FieldType.SUPER_LONG_TEXT ? 6 : 3}
        />
      );
    }

    return (
      <Input
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
        placeholder="مقدار"
      />
    );
  };

  const insertVariableToken = useCallback(
    (action: WorkflowAction, targetFieldKey: string, variableFieldKey: string) => {
      const variableField = String(variableFieldKey || '');
      if (!variableField) return;
      const token = `{{${variableField}}}`;
      const config = action.config || {};
      const currentText = String(config[targetFieldKey] || '');
      const selection = textSelectionRef.current[textSelectionKey(action.id, targetFieldKey)];
      const start = Math.max(0, Math.min(selection?.start ?? currentText.length, currentText.length));
      const end = Math.max(start, Math.min(selection?.end ?? start, currentText.length));
      const nextText = `${currentText.slice(0, start)}${token}${currentText.slice(end)}`;
      textSelectionRef.current[textSelectionKey(action.id, targetFieldKey)] = {
        start: start + token.length,
        end: start + token.length,
      };
      updateActionConfig(action.id, { [targetFieldKey]: nextText, variable_field: variableField });
    },
    [textSelectionKey, updateActionConfig]
  );

  const [previousSuggestedTexts, setPreviousSuggestedTexts] = useState<Record<string, string>>({});

  const renderVariableTools = (
    action: WorkflowAction,
    targets: Array<{ key: string; label: string }>
  ) => {
    const config = action.config || {};

    const focusedTarget = activeTextTargetByAction[action.id];
    const selectedTarget =
      (targets.some((target) => target.key === focusedTarget) ? focusedTarget : '')
      || String(config.variable_target || '') || (targets[0]?.key || '');
    const variableToken = config.variable_field ? `{{${String(config.variable_field)}}}` : '';
    const suggestionTarget = targets.find(({ key }) => key === 'body')?.key || targets[0]?.key;
    const suggestionKey = `${action.id}:${suggestionTarget}`;
    return (
      <div className="rounded-lg border border-dashed border-gray-300 dark:border-gray-700 p-2">
        {messageSuggestion && suggestionTarget && (
          <div className="mb-3 space-y-2">
            <div className="flex flex-wrap gap-1">
              <Button size="small" disabled={disabled} onClick={() => {
                setPreviousSuggestedTexts((current) => ({ ...current, [suggestionKey]: String(config[suggestionTarget] || '') }));
                updateActionConfig(action.id, { [suggestionTarget]: messageSuggestion.text });
              }}>مشاهده متن پیشنهادی پیش‌فرض</Button>
              {Object.prototype.hasOwnProperty.call(previousSuggestedTexts, suggestionKey) && (
                <Button size="small" type="link" disabled={disabled} onClick={() => {
                  updateActionConfig(action.id, { [suggestionTarget]: previousSuggestedTexts[suggestionKey] });
                  setPreviousSuggestedTexts(({ [suggestionKey]: _previous, ...rest }) => rest);
                }}>بازگرداندن متن قبلی</Button>
              )}
            </div>
            <details>
              <summary className="cursor-pointer text-sm">راهنمای متغیرهای باشگاه</summary>
              <ul className="space-y-1 pt-2">
                {messageSuggestion.variables.map(({ key, label, example }) => (
                  <li key={key} className="flex flex-wrap items-center gap-x-2">
                    <Button type="link" size="small" disabled={disabled || !selectedTarget} onClick={() => insertVariableToken(action, selectedTarget, key)}>{label}</Button>
                    <span className="text-xs text-gray-500">نمونهٔ خروجی {example}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-gray-500">اگر داده یا لینک برای گیرنده در دسترس نباشد، مقدار متغیر خالی می‌ماند.</p>
            </details>
          </div>
        )}
        <div className="text-xs text-gray-500 mb-2">انتخاب فیلد برای متغیر</div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <AdaptiveSelectField
            {...commonSelectProps}
            value={config.variable_field}
            options={variableFieldOptions}
            disabled={disabled}
            onChange={(nextVal) => {
              const nextVariableField = String(nextVal || '');
              if (!nextVariableField) {
                updateActionConfig(action.id, { variable_field: '' });
                return;
              }
              updateActionConfig(action.id, { variable_field: nextVariableField });
            }}
            placeholder="فیلد متغیر"
            pickerTitle="فیلد متغیر"
          />
          {targets.length > 1 ? (
            <AdaptiveSelectField
              {...commonSelectProps}
              value={selectedTarget}
              options={targets.map((item) => ({ label: item.label, value: item.key }))}
              disabled={disabled}
              onChange={(nextVal) => {
                const target = String(nextVal || '');
                setActiveTextTargetByAction((current) => ({ ...current, [action.id]: target }));
                updateActionConfig(action.id, { variable_target: target });
              }}
              placeholder="محل درج متغیر"
              pickerTitle="محل درج متغیر"
            />
          ) : null}
        </div>
        {variableToken ? (
          <div className="mt-2 flex min-w-0 items-center gap-1 rounded-md bg-gray-50 px-2 py-1.5 dark:bg-white/5">
            <code className="min-w-0 flex-1 truncate text-xs text-gray-700 dark:text-gray-200" dir="ltr">{variableToken}</code>
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              title="کپی متغیر"
              disabled={disabled}
              onClick={() => void navigator.clipboard?.writeText(variableToken).then(() => message.success('متغیر کپی شد')).catch(() => message.error('کپی متغیر ناموفق بود'))}
            />
            <Button
              size="small"
              type="primary"
              icon={<EnterOutlined />}
              title="درج در محل نشانگر متن"
              disabled={disabled || !selectedTarget}
              onClick={() => insertVariableToken(action, selectedTarget, String(config.variable_field))}
            >
              درج
            </Button>
          </div>
        ) : null}
      </div>
    );
  };

  const renderUpdateValueInput = (action: WorkflowAction) => {
    const targetFieldKey = String(action?.config?.field || '');
    const relatedTargetModule = action.type === 'update_related_record'
      ? MODULES[String(action?.config?.target_module_id || '').trim()]
      : undefined;
    const targetFields = action.type === 'update_related_record'
      ? (relatedTargetModule?.fields || [])
      : ['send_to_next_stages', 'send_to_specific_stage'].includes(action.type)
        ? (Array.isArray(nextStageFields) ? nextStageFields : [])
        : currentModuleFields;
    const targetField = targetFields.find((f) => f.key === targetFieldKey);
    const valueMode = String(action?.config?.value_mode || 'static');
    if (valueMode === 'from_source' || valueMode === 'from_related') {
      const options = getCompatibleSourceFieldOptions(
        targetField,
        valueMode === 'from_related' ? 'related' : 'source',
      );
      return (
        <AdaptiveSelectField
          {...commonSelectProps}
          value={action?.config?.source_field}
          options={options}
          disabled={disabled}
          onChange={(nextVal) => {
            const sourceField = (valueMode === 'from_related' ? relatedVariableFields : sourceVariableFields)
              .find((field) => field.key === String(nextVal || '').trim());
            updateActionConfig(action.id, { source_field: nextVal, source_field_type: sourceField?.type || '' });
          }}
          placeholder={valueMode === 'from_related' ? 'فیلد رکورد مرتبط' : 'فیلد رکورد جاری'}
          pickerTitle={valueMode === 'from_related' ? 'فیلد رکورد مرتبط' : 'فیلد رکورد جاری'}
        />
      );
    }
    if (valueMode === 'formula') {
      const hasFormula = !!String(action?.config?.formula_expression_text || '').trim();
      return (
        <div className="space-y-2">
          <Button
            block
            disabled={disabled || !canFieldUseFormula(targetField)}
            onClick={() => setFormulaModalTarget({ mode: 'action', actionId: action.id, fieldKey: targetFieldKey })}
          >
            {hasFormula ? 'ویرایش فرمول' : 'ساخت فرمول'}
          </Button>
          <div className="rounded-md border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500 dark:border-gray-700">
            {hasFormula
              ? String(action?.config?.formula_expression_text || '').trim()
              : (canFieldUseFormula(targetField)
                ? 'هنوز فرمولی ثبت نشده است.'
                : 'فرمول فقط برای فیلدهای عددی/مبلغی فعال است.')}
          </div>
        </div>
      );
    }
    return renderTypedValueInput(
      targetField,
      action?.config?.value,
      (nextVal) => updateActionConfig(action.id, { value: nextVal }),
      String(action?.config?.date_criterion || 'manual') as any,
      (date_criterion) => updateActionConfig(action.id, { date_criterion }),
    );
  };

  const getRelatedFieldMappings = (action: WorkflowAction): CreateRelatedFieldMapping[] => {
    const config = action.config || {};
    if (Array.isArray(config.field_mappings)) {
      return config.field_mappings;
    }
    if (config.title_field) {
      return [
        {
          id: `${action.id}_legacy`,
          field: String(config.title_field),
          mode: 'static',
          value: config.title_value ?? '',
        },
      ];
    }
    return [];
  };

  const updateRelatedFieldMappings = (
    actionId: string,
    updater: (current: CreateRelatedFieldMapping[]) => CreateRelatedFieldMapping[]
  ) => {
    const target = safeValue.find((item) => item.id === actionId);
    const current = target ? getRelatedFieldMappings(target) : [];
    const next = updater(current);
    updateActionConfig(actionId, {
      field_mappings: next,
      title_field: undefined,
      title_value: undefined,
    });
  };

  const ensureRequiredMappings = useCallback(
    (
      targetModuleId: string,
      relationFieldKey: string,
      mappings: CreateRelatedFieldMapping[]
    ): CreateRelatedFieldMapping[] => {
      const requiredFields = getRequiredTargetFields(targetModuleId, relationFieldKey);
      if (requiredFields.length === 0) return mappings;

      const existingKeys = new Set(mappings.map((item) => item.field).filter(Boolean));
      const missing = requiredFields
        .filter((field) => !existingKeys.has(field.key))
        .map((field) => ({
          id: createWorkflowId(),
          field: field.key,
          mode: 'static' as const,
          value: '',
        } as CreateRelatedFieldMapping));

      if (missing.length === 0) return mappings;
      return [...mappings, ...missing];
    },
    []
  );

  useEffect(() => {
    let hasChanges = false;
    const next = safeValue.map((action) => {
      if (action.type === 'send_note' || action.type === 'send_note_sms') {
        const config = action.config || {};
        const rawRecipientFields = Array.isArray(config.recipient_fields) ? config.recipient_fields : [];
        const normalizedRecipientFields = Array.from(new Set(
          rawRecipientFields.map((item: any) => {
            const value = String(item || '').trim();
            if (!value) return '';
            if (noteRecipientOptionValueSet.has(value) || parseWorkflowNoteRecipientFieldKey(value)) return value;
            const field = noteScopedFieldMap.get(value);
            if (field && (isProfileRecipientField(field) || isRoleRecipientField(field))) {
              return createWorkflowNoteRecipientFieldKey(value, isRoleRecipientField(field) ? 'role' : 'user');
            }
            return value;
          }).filter(Boolean)
        ));
        if (JSON.stringify(normalizedRecipientFields) === JSON.stringify(rawRecipientFields)) {
          return action;
        }
        hasChanges = true;
        return {
          ...action,
          config: {
            ...config,
            recipient_fields: normalizedRecipientFields,
          },
        };
      }
      if (action.type === 'send_web_form_link') {
        const config = action.config || {};
        const normalizedRelatedModuleId = String(
          config.related_module_id
          || webFormRelationModuleOptions[0]?.value
          || currentModuleId
        ).trim();
        const normalizedDeliveryChannels = Array.from(
          new Set(
            (Array.isArray(config.delivery_channels) ? config.delivery_channels : [])
              .map((item: any) => String(item || '').trim().toLowerCase())
              .filter((item) => ['sms', 'email', 'bot', 'note'].includes(item))
          )
        );
        const defaultConfig = getDefaultActionConfig('send_web_form_link');
        const normalizedChannelConfigs = {
          ...(defaultConfig.channel_configs || {}),
          ...((config.channel_configs && typeof config.channel_configs === 'object') ? config.channel_configs : {}),
        };
        const shouldPatch =
          normalizedRelatedModuleId !== String(config.related_module_id || '')
          || JSON.stringify(normalizedDeliveryChannels) !== JSON.stringify(Array.isArray(config.delivery_channels) ? config.delivery_channels : [])
          || JSON.stringify(normalizedChannelConfigs) !== JSON.stringify(config.channel_configs || {});
        if (!shouldPatch) return action;
        hasChanges = true;
        return {
          ...action,
          config: {
            ...defaultConfig,
            ...config,
            related_module_id: normalizedRelatedModuleId,
            delivery_channels: normalizedDeliveryChannels.length > 0 ? normalizedDeliveryChannels : ['sms'],
            channel_configs: normalizedChannelConfigs,
          },
        };
      }
      if (action.type !== 'create_related_record') return action;
      const config = action.config || {};
      const sourceModuleId = String(
        config.source_module_id
        || defaultCreateRelatedSourceModuleId
      );
      const targetModuleId = String(config.target_module_id || '').trim();
      if (!targetModuleId) {
        if (sourceModuleId === String(config.source_module_id || '')) return action;
        hasChanges = true;
        return {
          ...action,
          config: {
            ...config,
            source_module_id: sourceModuleId,
          },
        };
      }

      const defaultRelationFieldKey = getDefaultCreateRelatedRecordRelationFieldKey(
        targetModuleId,
        sourceModuleId,
        processRelatedTargetModuleIds,
      );
      const relationFieldKey = String(config.relation_field_key || defaultRelationFieldKey || '');

      const rawMappings = Array.isArray(config.field_mappings)
        ? (config.field_mappings as CreateRelatedFieldMapping[])
        : [];
      const ensuredMappings = ensureRequiredMappings(
        targetModuleId,
        relationFieldKey,
        rawMappings
      );

      const relationChanged = relationFieldKey !== String(config.relation_field_key || '');
      const mappingsChanged = ensuredMappings.length !== rawMappings.length;
      const sourceChanged = sourceModuleId !== String(config.source_module_id || '');
      if (!relationChanged && !mappingsChanged && !sourceChanged) return action;
      hasChanges = true;
      return {
        ...action,
        config: {
          ...config,
          source_module_id: sourceModuleId,
          relation_field_key: relationFieldKey,
          field_mappings: ensuredMappings,
        },
      };
    });

    if (hasChanges) {
      onChange(next);
    }
  }, [safeValue, onChange, defaultCreateRelatedSourceModuleId, ensureRequiredMappings, noteRecipientOptionValueSet, noteScopedFieldMap, processRelatedTargetModuleIds]);

  const renderActionFields = (action: WorkflowAction) => {
    const actionType = action.type;
    const config = action.config || {};

    if (actionType === 'send_saas_invoice' && canUseSaasActions) return <label className="block">
      دورهٔ اشتراک اقلام پلن
      <AdaptiveSelectField aria-label="دورهٔ اشتراک اقلام پلن" className="w-full"
        options={[1, 3, 6, 12].map((value) => ({ value, label: `${value.toLocaleString('fa-IR')} ماه` }))}
        value={Number(config.subscription_term_months || 1)} disabled={disabled}
        onChange={(value) => updateActionConfig(action.id, { subscription_term_months: value })} />
    </label>;
    if (actionType === 'apply_saas_invoice_access' && canUseSaasActions && currentModuleId === 'invoices') {
      return <div>دسترسی پلن، امکانات و افزونه‌ها از اقلام فاکتوری خوانده می‌شود که پرداخت آن در حساب و اشتراک تأیید شده است.</div>;
    }

    if (isWorkflowMessageActionType(actionType)) {
      return (
        <WorkflowMessageActionFields
          action={action}
          canSendTicket={canUseSaasActions}
          disabled={disabled}
          recipientFieldOptions={unifiedMessageRecipientFieldOptions}
          recipientFieldPickerProps={{
            ...commonSelectProps,
            // این popup باید در لایهٔ مشترک مودال/دراور گردش‌کار باز شود؛
            // در غیر این صورت Select با z-index پیش‌فرض زیر مودال قرار می‌گیرد.
            preferLocalPopupContainer: true,
          }}
          renderIdentityRecipientPicker={renderIdentityRecipientPicker}
          onConfigPatch={(patch) => updateActionConfig(action.id, patch)}
          onChannelsChange={(channels: WorkflowMessageChannel[]) => {
            if (action.type === 'send_message') {
              updateActionConfig(action.id, { message_channels: channels });
              return;
            }
            updateAction(action.id, {
              type: 'send_message',
              config: buildUnifiedWorkflowMessageConfig(action, channels),
            });
          }}
          renderMessageTemplateButton={(fieldKey, title) => renderMessageTemplateButton(action.id, fieldKey, title)}
          renderVariableTools={(targets) => renderVariableTools(action, targets)}
          onInsertVariable={(fieldKey, variableKey) => insertVariableToken(action, fieldKey, variableKey)}
          onMessageTextSelection={(fieldKey, element) => rememberTextSelection(action.id, fieldKey, element)}
          instagramShowcases={instagramShowcaseOptions}
          webFormOptions={webFormOptions}
          webFormRelationModuleOptions={webFormRelationModuleOptions}
        />
      );
    }

    if (actionType === 'send_note' || actionType === 'send_note_sms') {
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Select
              {...commonSelectProps}
              mode="multiple"
              value={Array.isArray(config.recipient_fields) ? config.recipient_fields : []}
              disabled={disabled}
              options={noteRecipientFieldOptions}
              onChange={(nextVal) => updateActionConfig(action.id, { recipient_fields: nextVal })}
              placeholder="گیرنده‌های یادداشت از روی فیلدها"
              className="w-full"
              maxTagCount="responsive"
            />
            {renderIdentityRecipientPicker(
              config.recipient_assignees,
              (nextVal) => updateActionConfig(action.id, { recipient_assignees: nextVal }),
              'انتخاب کاربر/نقش/گروه داخلی تکمیلی (اختیاری)',
            )}
          </div>
          <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
            <div>
              <div className="text-sm font-medium">ارسال تصاویر و فایل‌های ستاره‌دار</div>
              <div className="text-xs text-gray-500">همه فایل‌های ستاره‌دار همین رکورد، بدون محدودیت به یک تصویر، پیوست می‌شوند.</div>
            </div>
            <Switch
              checked={shouldIncludeStarredWorkflowAttachments(config)}
              disabled={disabled}
              onChange={(checked) => updateActionConfig(action.id, { include_starred_attachments: checked })}
            />
          </div>
          <div className="flex justify-end">
            {renderMessageTemplateButton(action.id, 'note_text', 'پیام‌های آماده یادداشت')}
          </div>
          <Input.TextArea
            rows={4}
            value={config.note_text}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { note_text: e.target.value })}
            {...textCaretProps(action.id, 'note_text')}
            placeholder="متن یادداشت"
          />
          {renderVariableTools(action, [{ key: 'note_text', label: 'متن یادداشت' }])}
        </div>
      );
    }
    if (actionType === 'send_web_form_link') {
      const assignToPortal = config.assign_to_customer_portal === true;
      const selectedChannels = !assignToPortal && Array.isArray(config.delivery_channels)
        ? config.delivery_channels.map((item: any) => String(item || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const channelConfigs = config.channel_configs && typeof config.channel_configs === 'object'
        ? config.channel_configs
        : {};
      const smsConfig = channelConfigs.sms || {};
      const emailConfig = channelConfigs.email || {};
      const botConfig = channelConfigs.bot || {};
      const noteConfig = channelConfigs.note || {};
      const relationModuleLocked = webFormRelationModuleOptions.length <= 1;
      const activeWebFormOptions = webFormOptions;

      const updateChannelConfig = (channelKey: 'sms' | 'email' | 'bot' | 'note' | 'instagram', patch: Record<string, any>) => {
        updateActionConfig(action.id, {
          channel_configs: {
            ...channelConfigs,
            [channelKey]: {
              ...((channelConfigs as any)?.[channelKey] || {}),
              ...patch,
            },
          },
        });
      };
      const webFormVariableOptions = Array.from(new Map([
        ...variableFieldOptions.map((item) => [String(item.value), item] as const),
        ...getWorkflowActionOutputVariables('send_web_form_link').map((item) => [item.key, { label: item.labelFa, value: item.key }] as const),
      ]).values());
      const renderWebFormVariablePicker = (
        channelKey: 'sms' | 'email' | 'bot' | 'note',
        targets: Array<{ key: string; label: string }>
      ) => (
        <div>
          <AdaptiveSelectField
            {...commonSelectProps}
            options={webFormVariableOptions}
            disabled={disabled}
            onChange={(nextValue) => {
              const variableKey = String(nextValue || '').trim();
              const targetKey = targets[0]?.key;
              if (!variableKey || !targetKey) return;
              const source = String((channelConfigs as any)?.[channelKey]?.[targetKey] || '');
              const token = `{{${variableKey}}}`;
              if (!source.includes(token)) updateChannelConfig(channelKey, { [targetKey]: source ? `${source} ${token}` : token });
            }}
            placeholder="درج متغیر"
            pickerTitle="متغیرهای مجاز این وب‌فرم"
          />
        </div>
      );

      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="space-y-1">
              <div className="text-xs text-gray-500">وب‌فرم</div>
              <Select
                {...commonSelectProps}
                value={config.web_form_id || undefined}
                disabled={disabled}
                options={activeWebFormOptions}
                onChange={(nextVal) => updateActionConfig(action.id, { web_form_id: nextVal })}
                placeholder="انتخاب وب‌فرم"
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-gray-500">مرتبط با</div>
              <Select
                {...commonSelectProps}
                value={config.related_module_id || undefined}
                disabled={disabled || relationModuleLocked}
                options={webFormRelationModuleOptions}
                onChange={(nextVal) => updateActionConfig(action.id, { related_module_id: nextVal })}
                placeholder="ماژول مرتبط"
              />
            </div>
          </div>

          <Checkbox checked={assignToPortal} disabled={disabled} onChange={(event) => updateActionConfig(action.id, { assign_to_customer_portal: event.target.checked })}>
            اختصاص نظرسنجی در پنل مشتری
          </Checkbox>
          {!assignToPortal && <div className="space-y-1">
            <div className="text-xs text-gray-500">کانال‌های ارسال</div>
            <Checkbox.Group
              disabled={disabled}
              value={selectedChannels}
              options={[
                { label: 'پیامک', value: 'sms' },
                { label: 'ایمیل', value: 'email' },
                { label: 'بات', value: 'bot' },
                { label: 'یادداشت', value: 'note' },
              ]}
              onChange={(nextVal) => updateActionConfig(action.id, { delivery_channels: nextVal })}
            />
          </div>}

          {selectedChannels.includes('sms') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">ارسال پیامک</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={Array.isArray(smsConfig.recipient_fields) ? smsConfig.recipient_fields : []}
                  disabled={disabled}
                  options={smsRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('sms', { recipient_fields: nextVal })}
                  placeholder="فیلدهای مقصد شماره تماس"
                />
                {renderIdentityRecipientPicker(
                  smsConfig.recipient_assignees,
                  (nextVal) => updateChannelConfig('sms', { recipient_assignees: nextVal }),
                  'کاربر/نقش/گروه تکمیلی',
                )}
              </div>
              <Select
                {...commonSelectProps}
                mode="tags"
                value={Array.isArray(smsConfig.manual_numbers) ? smsConfig.manual_numbers : []}
                disabled={disabled}
                onChange={(nextVal) => updateChannelConfig('sms', { manual_numbers: nextVal })}
                tokenSeparators={[',', ';', ' ']}
                placeholder="شماره‌های دستی"
              />
              <Input.TextArea
                rows={3}
                value={smsConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('sms', { message: e.target.value })}
                placeholder="متن پیامک"
              />
              {renderWebFormVariablePicker('sms', [{ key: 'message', label: 'متن پیامک' }])}
            </div>
          ) : null}

          {selectedChannels.includes('email') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">ارسال ایمیل</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={Array.isArray(emailConfig.recipient_fields) ? emailConfig.recipient_fields : []}
                  disabled={disabled}
                  options={emailRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('email', { recipient_fields: nextVal })}
                  placeholder="فیلدهای ایمیل مقصد"
                />
                <Select
                  {...commonSelectProps}
                  mode="tags"
                  value={Array.isArray(emailConfig.manual_emails) ? emailConfig.manual_emails : []}
                  disabled={disabled}
                  onChange={(nextVal) => updateChannelConfig('email', { manual_emails: nextVal })}
                  tokenSeparators={[',', ';', ' ']}
                  placeholder="ایمیل‌های دستی"
                />
              </div>
              <Input
                value={emailConfig.subject}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('email', { subject: e.target.value })}
                placeholder="موضوع ایمیل"
              />
              <Input.TextArea
                rows={3}
                value={emailConfig.body}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('email', { body: e.target.value })}
                placeholder="متن ایمیل"
              />
              {renderWebFormVariablePicker('email', [{ key: 'body', label: 'متن ایمیل' }])}
            </div>
          ) : null}

          {selectedChannels.includes('bot') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">ارسال با بات</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={getWorkflowRecipientConfig(botConfig).recipientFields}
                  disabled={disabled}
                  options={botRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('bot', { recipient_fields: nextVal, related_recipient_fields: [] })}
                  placeholder="گیرنده‌های بات از روی فیلدها"
                  maxTagCount="responsive"
                />
                {renderIdentityRecipientPicker(
                  getWorkflowRecipientConfig(botConfig).recipientAssignees,
                  (nextVal) => updateChannelConfig('bot', { recipient_assignees: nextVal, recipient_targets: [] }),
                  'انتخاب کاربر/نقش/گروه (اختیاری)',
                )}
              </div>
              <Input
                value={botConfig.title}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('bot', { title: e.target.value })}
                placeholder="عنوان پیام"
              />
              <Input.TextArea
                rows={3}
                value={botConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('bot', { message: e.target.value })}
                placeholder="متن پیام"
              />
              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
                <span className="text-sm">ارسال تصاویر و فایل‌های ستاره‌دار رکورد</span>
                <Switch
                  checked={shouldIncludeStarredWorkflowAttachments(botConfig)}
                  disabled={disabled}
                  onChange={(checked) => updateChannelConfig('bot', { include_starred_attachments: checked })}
                />
              </div>
              {renderWebFormVariablePicker('bot', [{ key: 'message', label: 'متن پیام بات' }])}
            </div>
          ) : null}

          {selectedChannels.includes('note') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">ارسال یادداشت</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={Array.isArray(noteConfig.recipient_fields) ? noteConfig.recipient_fields : []}
                  disabled={disabled}
                  options={noteRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('note', { recipient_fields: nextVal })}
                  placeholder="گیرنده‌های یادداشت"
                  maxTagCount="responsive"
                />
                {renderIdentityRecipientPicker(
                  noteConfig.recipient_assignees,
                  (nextVal) => updateChannelConfig('note', { recipient_assignees: nextVal }),
                  'کاربر/نقش/گروه تکمیلی',
                )}
              </div>
              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
                <span className="text-sm">ارسال تصاویر و فایل‌های ستاره‌دار رکورد</span>
                <Switch
                  checked={shouldIncludeStarredWorkflowAttachments(noteConfig)}
                  disabled={disabled}
                  onChange={(checked) => updateChannelConfig('note', { include_starred_attachments: checked })}
                />
              </div>
              <Input.TextArea
                rows={3}
                value={noteConfig.note_text}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('note', { note_text: e.target.value })}
                placeholder="متن یادداشت"
              />
              {renderWebFormVariablePicker('note', [{ key: 'note_text', label: 'متن یادداشت' }])}
            </div>
          ) : null}
        </div>
      );
    }
    if (actionType === 'run_ai_prompt') {
      const outputMode = String(config.output_mode || 'text');
      const selectedAgentKey = String(config.agent_key || '').trim() || undefined;
      const selectedTools = Array.isArray(config.ai_tools) ? config.ai_tools.map((v: any) => String(v)) : [];
      const selectedContextFields = Array.isArray(config.ai_context_fields) ? config.ai_context_fields.map((v: any) => String(v)) : [];
      const outputSchemaFields = Array.isArray(config.output_schema_fields) ? config.output_schema_fields.map((v: any) => String(v)) : [];
      const targetModuleId = outputMode === 'update_record'
        ? currentModuleId
        : String(config.target_module_id || '');
      const targetModule = targetModuleId ? MODULES[targetModuleId] : undefined;
      const targetFields = (targetModule?.fields || []).filter(
        (field) => !!field?.key && field?.nature !== 'system' && field?.readonly !== true
      );
      const targetWritableOptions = targetFields.map((field) => ({
        label: getFieldLabel(field),
        value: field.key,
      }));
      const selectedChannels = Array.isArray(config.delivery_channels)
        ? config.delivery_channels.map((item: any) => String(item || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const channelConfigs = config.channel_configs && typeof config.channel_configs === 'object'
        ? config.channel_configs
        : {};
      const noteConfig = channelConfigs.note || {};
      const smsConfig = channelConfigs.sms || {};
      const emailConfig = channelConfigs.email || {};
      const botConfig = channelConfigs.bot || {};
      const instagramConfig = channelConfigs.instagram || {};
      const whatsappConfig = channelConfigs.whatsapp || {};
      const updateChannelConfig = (channelKey: 'sms' | 'email' | 'bot' | 'note' | 'instagram' | 'whatsapp', patch: Record<string, any>) => {
        updateActionConfig(action.id, {
          channel_configs: {
            ...channelConfigs,
            [channelKey]: {
              ...((channelConfigs as any)?.[channelKey] || {}),
              ...patch,
            },
          },
        });
      };
      const aiChannelVariableOptions = Array.from(new Map([
        ...variableFieldOptions.map((item) => [String(item.value), item] as const),
        ...getWorkflowActionOutputVariables('run_ai_prompt').map((item) => [
          item.key,
          { label: item.labelFa, value: item.key },
        ] as const),
      ]).values());
      const renderAiChannelVariablePicker = (
        channelKey: 'sms' | 'email' | 'bot' | 'note' | 'instagram' | 'whatsapp',
        targetKey: string,
      ) => (
        <div>
          <AdaptiveSelectField
            {...commonSelectProps}
            options={aiChannelVariableOptions}
            disabled={disabled}
            onChange={(nextValue) => {
              const variableKey = String(nextValue || '').trim();
              if (!variableKey) return;
              const source = String((channelConfigs as any)?.[channelKey]?.[targetKey] || '');
              const token = `{{${variableKey}}}`;
              if (!source.includes(token)) {
                updateChannelConfig(channelKey, { [targetKey]: source ? `${source} ${token}` : token });
              }
            }}
            placeholder="درج متغیر"
            pickerTitle="متغیرهای مجاز خروجی هوش مصنوعی"
          />
        </div>
      );
      const updateRecordCreationSchema = (nextModuleId: string, nextAllowedFieldKeys?: string[]) => {
        const allowedKeys = Array.isArray(nextAllowedFieldKeys) ? nextAllowedFieldKeys : [];
        const schemaAllowedKeys = outputMode === 'update_record' && allowedKeys.length === 0
          ? ['__no_ai_update_fields_selected__']
          : allowedKeys;
        updateActionConfig(action.id, {
          target_module_id: nextModuleId,
          allowed_field_keys: allowedKeys,
          relation_field_key: '',
          record_creation_schema: nextModuleId ? buildAiRecordCreationSchema(nextModuleId, schemaAllowedKeys) : null,
        });
      };
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-violet-200/80 bg-violet-50/35 p-3 dark:border-violet-800/40 dark:bg-violet-950/20 md:grid-cols-2">
            <div className="space-y-1.5 rounded-lg bg-white/80 p-2.5 dark:bg-[#1e1e1e]/80">
              <div className="flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
                <RobotOutlined />
                <span>ایجنت و مدل</span>
                <ApiOutlined className="ms-auto opacity-70" />
              </div>
              <AdaptiveSelectField
                {...commonSelectProps}
                value={selectedAgentKey}
                disabled={disabled}
                options={AI_AGENT_CATALOG.map((agent) => ({ label: agent.titleFa, value: agent.key }))}
                onChange={(nextVal) => updateActionConfig(action.id, { agent_key: nextVal || null })}
                placeholder="انتخاب ایجنت سازمانی (اختیاری)"
                pickerTitle="انتخاب ایجنت هوش مصنوعی"
              />
              <Input
                size="small"
                value={config.model_key || ''}
                disabled={disabled}
                onChange={(e) => updateActionConfig(action.id, { model_key: e.target.value })}
                placeholder="مدل سفارشی (خالی = مدل پیش‌فرض سازمان)"
              />
            </div>

            <div className="space-y-1.5 rounded-lg bg-white/80 p-2.5 dark:bg-[#1e1e1e]/80">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                <DatabaseOutlined />
                <span>حافظه و دانش سازمانی</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-600 dark:text-gray-300">
                <span>اتصال به دانش و دستورالعمل‌های ایجنت</span>
                <Switch
                  size="small"
                  checked={config.include_org_knowledge !== false}
                  disabled={disabled}
                  onChange={(checked) => updateActionConfig(action.id, { include_org_knowledge: checked })}
                />
              </div>
              <AdaptiveSelectField
                {...commonSelectProps}
                mode="multiple"
                value={selectedContextFields}
                disabled={disabled}
                options={currentModuleFields
                  .filter((f: any) => f?.key && !String(f.key).startsWith('__'))
                  .map((f: any) => ({
                    label: getFieldLabel(f),
                    value: String(f.key),
                  }))}
                onChange={(nextVal) => updateActionConfig(action.id, { ai_context_fields: Array.isArray(nextVal) ? nextVal : [] })}
                placeholder="فیلدهای زمینهٔ رکورد (خالی = همهٔ فیلدهای مهم)"
                pickerTitle="فیلدهای حافظه/زمینه"
              />
            </div>

            <div className="space-y-1.5 rounded-lg bg-white/80 p-2.5 dark:bg-[#1e1e1e]/80">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <ToolOutlined />
                <span>ابزارهای مجاز ایجنت</span>
              </div>
              <Checkbox.Group
                value={selectedTools}
                disabled={disabled}
                onChange={(nextVal) => updateActionConfig(action.id, { ai_tools: nextVal })}
                className="flex flex-col gap-1"
              >
                {AI_AGENT_TOOL_OPTIONS.map((tool) => (
                  <Checkbox key={tool.value} value={tool.value} className="!text-[11px]">
                    {tool.label}
                  </Checkbox>
                ))}
              </Checkbox.Group>
            </div>

            <div className="space-y-1.5 rounded-lg bg-white/80 p-2.5 dark:bg-[#1e1e1e]/80">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                <FileTextOutlined />
                <span>خروجی ساختاریافته</span>
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">
                کلیدهای خروجی برای گام بعدی (<code dir="ltr">{'{{ai_output.key}}'}</code>):
              </div>
              <AdaptiveSelectField
                {...commonSelectProps}
                mode="tags"
                value={outputSchemaFields}
                disabled={disabled}
                options={[]}
                onChange={(nextVal) => updateActionConfig(action.id, { output_schema_fields: Array.isArray(nextVal) ? nextVal : [] })}
                placeholder="مثلاً: summary, priority"
                pickerTitle="کلیدهای خروجی ساختاریافته"
              />
            </div>
          </div>

          <Alert
            type="info"
            showIcon
            message="این اقدام به‌صورت خودکار اجرا می‌شود؛ برای workflowهای زمان‌بندی‌شده تایید انسانی درخواست نمی‌شود."
          />
          <Input.TextArea
            rows={5}
            value={config.prompt_template}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { prompt_template: e.target.value })}
            placeholder="پرامپت هوش مصنوعی؛ می‌توانید از متغیرهایی مثل {{name}} استفاده کنید"
          />
          {renderVariableTools(action, [{ key: 'prompt_template', label: 'پرامپت هوش مصنوعی' }])}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            <Select
              {...commonSelectProps}
              value={outputMode}
              disabled={disabled}
              options={[
                { label: 'فقط پیام/تحلیل', value: 'text' },
                { label: 'ساخت رکورد جدید', value: 'create_record' },
                { label: 'ویرایش رکورد جاری', value: 'update_record' },
                { label: 'اجرای/ساخت فرآیند و فعالیت', value: 'process_operation' },
              ]}
              onChange={(nextVal) => {
                if (nextVal === 'update_record') {
                  const schema = buildAiRecordCreationSchema(currentModuleId, ['__no_ai_update_fields_selected__']);
                  updateActionConfig(action.id, {
                    output_mode: nextVal,
                    target_module_id: currentModuleId,
                    allowed_field_keys: [],
                    relation_field_key: '',
                    record_creation_schema: schema,
                  });
                  return;
                }
                updateActionConfig(action.id, { output_mode: nextVal });
              }}
              placeholder="نوع خروجی"
            />
            <Select
              {...commonSelectProps}
              value={targetModuleId || undefined}
              disabled={disabled || outputMode !== 'create_record'}
              options={moduleOptions}
              onChange={(nextVal) => updateRecordCreationSchema(String(nextVal || ''), [])}
              placeholder={outputMode === 'update_record' ? 'ماژول رکورد جاری' : 'ماژول رکورد جدید'}
            />
            <Select
              {...commonSelectProps}
              mode="multiple"
              value={Array.isArray(config.allowed_field_keys) ? config.allowed_field_keys : []}
              disabled={disabled || !['create_record', 'update_record'].includes(outputMode) || !targetModuleId}
              options={targetWritableOptions}
              onChange={(nextVal) => updateRecordCreationSchema(targetModuleId, nextVal.map((item: any) => String(item)))}
              placeholder={outputMode === 'update_record'
                ? 'فیلدهایی که AI اجازه ویرایش دارد'
                : 'فیلدهایی که AI اجازه پر کردن دارد'}
              maxTagCount="responsive"
            />
          </div>
          {outputMode === 'update_record'
            && (!Array.isArray(config.allowed_field_keys) || config.allowed_field_keys.length === 0) ? (
              <Alert
                type="warning"
                showIcon
                message="برای ویرایش رکورد، حداقل یک فیلد مجاز را انتخاب کنید."
              />
            ) : null}

          <div className="space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 dark:border-amber-500/20 dark:bg-amber-500/5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  نیاز به تأیید انسانی پیش از اجرا (داشبورد ایجنت‌ها)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  اگر روشن باشد، خروجی آمادهٔ هوش مصنوعی قبل از اجرا به‌عنوان اقدام پیشنهادی در داشبورد تأییدکنندگان قرار می‌گیرد.
                </div>
              </div>
              <Switch
                checked={config.require_human_approval === true}
                disabled={disabled}
                onChange={(checked) => updateActionConfig(action.id, { require_human_approval: checked })}
              />
            </div>
            {config.require_human_approval === true ? (
              <div className="space-y-1 pt-1">
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  تأییدکنندگان مجاز (در صورت خالی بودن، مسئول رکورد یا مدیران ایجنت تأییدکننده خواهند بود)
                </div>
                {renderIdentityRecipientPicker(
                  config.approval_assignees,
                  (nextVal) => updateActionConfig(action.id, { approval_assignees: nextVal }),
                  'انتخاب کاربر/نقش/گروه تأییدکننده',
                )}
              </div>
            ) : null}
          </div>

          <div className="space-y-1">
            <div className="text-xs text-gray-500">کانال‌های اطلاع‌رسانی خروجی AI</div>
            <Checkbox.Group
              disabled={disabled}
              value={selectedChannels}
              options={[
                { label: 'نمایش در اعلان/یادداشت', value: 'note' },
                { label: 'پیامک', value: 'sms' },
                { label: 'ایمیل', value: 'email' },
                { label: 'بات', value: 'bot' },
                { label: 'دایرکت اینستاگرامِ همان گفتگو', value: 'instagram' },
                { label: 'واتساپ', value: 'whatsapp' },
              ]}
              onChange={(nextVal) => updateActionConfig(action.id, { delivery_channels: nextVal })}
            />
          </div>

          {selectedChannels.includes('note') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">اعلان داخل سامانه</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={Array.isArray(noteConfig.recipient_fields) ? noteConfig.recipient_fields : []}
                  disabled={disabled}
                  options={noteRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('note', { recipient_fields: nextVal })}
                  placeholder="گیرنده‌های یادداشت"
                  maxTagCount="responsive"
                />
                {renderIdentityRecipientPicker(
                  noteConfig.recipient_assignees,
                  (nextVal) => updateChannelConfig('note', { recipient_assignees: nextVal }),
                  'کاربر/نقش/گروه',
                )}
              </div>
              <Input.TextArea
                rows={3}
                value={noteConfig.note_text}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('note', { note_text: e.target.value })}
                placeholder="متن یادداشت؛ از {{ai_answer}} استفاده کنید"
              />
              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
                <span className="text-sm">ارسال تصاویر و فایل‌های ستاره‌دار رکورد</span>
                <Switch
                  checked={shouldIncludeStarredWorkflowAttachments(noteConfig)}
                  disabled={disabled}
                  onChange={(checked) => updateChannelConfig('note', { include_starred_attachments: checked })}
                />
              </div>
              {renderAiChannelVariablePicker('note', 'note_text')}
            </div>
          ) : null}

          {selectedChannels.includes('sms') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">پیامک</div>
              <Select
                {...commonSelectProps}
                mode="multiple"
                value={Array.isArray(smsConfig.recipient_fields) ? smsConfig.recipient_fields : []}
                disabled={disabled}
                options={smsRecipientFieldOptions}
                onChange={(nextVal) => updateChannelConfig('sms', { recipient_fields: nextVal })}
                placeholder="فیلدهای مقصد شماره تماس"
                maxTagCount="responsive"
              />
              <Input.TextArea
                rows={3}
                value={smsConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('sms', { message: e.target.value })}
                placeholder="متن پیامک؛ از {{ai_answer}} استفاده کنید"
              />
              {renderAiChannelVariablePicker('sms', 'message')}
            </div>
          ) : null}

          {selectedChannels.includes('email') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">ایمیل</div>
              <Select
                {...commonSelectProps}
                mode="multiple"
                value={Array.isArray(emailConfig.recipient_fields) ? emailConfig.recipient_fields : []}
                disabled={disabled}
                options={emailRecipientFieldOptions}
                onChange={(nextVal) => updateChannelConfig('email', { recipient_fields: nextVal })}
                placeholder="فیلدهای ایمیل مقصد"
                maxTagCount="responsive"
              />
              <Input
                value={emailConfig.subject}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('email', { subject: e.target.value })}
                placeholder="موضوع ایمیل"
              />
              <Input.TextArea
                rows={3}
                value={emailConfig.body}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('email', { body: e.target.value })}
                placeholder="متن ایمیل؛ از {{ai_answer}} استفاده کنید"
              />
              {renderAiChannelVariablePicker('email', 'body')}
            </div>
          ) : null}

          {selectedChannels.includes('bot') ? (
            <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-white/10">
              <div className="text-sm font-medium">بات</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={getWorkflowRecipientConfig(botConfig).recipientFields}
                  disabled={disabled}
                  options={botRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('bot', { recipient_fields: nextVal, related_recipient_fields: [] })}
                  placeholder="گیرنده‌های بات از روی فیلدها"
                  maxTagCount="responsive"
                />
                {renderIdentityRecipientPicker(
                  getWorkflowRecipientConfig(botConfig).recipientAssignees,
                  (nextVal) => updateChannelConfig('bot', { recipient_assignees: nextVal, recipient_targets: [] }),
                  'انتخاب کاربر/نقش/گروه (اختیاری)',
                )}
              </div>
              <Input.TextArea
                rows={3}
                value={botConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('bot', { message: e.target.value })}
                placeholder="متن بات؛ از {{ai_answer}} استفاده کنید"
              />
              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
                <span className="text-sm">ارسال تصاویر و فایل‌های ستاره‌دار رکورد</span>
                <Switch
                  checked={shouldIncludeStarredWorkflowAttachments(botConfig)}
                  disabled={disabled}
                  onChange={(checked) => updateChannelConfig('bot', { include_starred_attachments: checked })}
                />
              </div>
              {renderAiChannelVariablePicker('bot', 'message')}
            </div>
          ) : null}
          {selectedChannels.includes('instagram') && currentModuleId === 'instagram_interaction_events' ? (
            <div className="space-y-2 rounded-xl border border-pink-200 bg-pink-50/50 p-3 dark:border-pink-400/20 dark:bg-pink-500/10">
              <div className="text-sm font-medium">دایرکت اینستاگرام</div>
              <div className="text-xs text-gray-500">پاسخ AI فقط به همان گفتگویی ارسال می‌شود که رویداد دایرکت آن گردش‌کار را اجرا کرده است.</div>
              <Input.TextArea
                rows={3}
                value={instagramConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('instagram', { message: e.target.value })}
                placeholder="متن دایرکت؛ از {{ai_answer}} استفاده کنید"
              />
              {renderAiChannelVariablePicker('instagram', 'message')}
            </div>
          ) : selectedChannels.includes('instagram') ? (
            <Alert type="warning" showIcon message="ارسال دایرکتِ پاسخ AI فقط برای گردش‌کاری فعال است که منبع آن «رویدادهای اینستاگرام» باشد." />
          ) : null}
          {selectedChannels.includes('whatsapp') ? (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-400/20 dark:bg-emerald-500/10">
              <div className="text-sm font-medium">واتساپ</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <Select
                  {...commonSelectProps}
                  mode="multiple"
                  value={Array.isArray(whatsappConfig.recipient_fields) ? whatsappConfig.recipient_fields : []}
                  disabled={disabled}
                  options={unifiedMessageRecipientFieldOptions}
                  onChange={(nextVal) => updateChannelConfig('whatsapp', { recipient_fields: nextVal })}
                  placeholder="گیرنده‌های واتساپ از روی فیلدها"
                  maxTagCount="responsive"
                />
                {renderIdentityRecipientPicker(
                  whatsappConfig.recipient_assignees,
                  (nextVal) => updateChannelConfig('whatsapp', { recipient_assignees: nextVal }),
                  'کاربر/نقش/گروه تکمیلی (اختیاری)',
                )}
              </div>
              <Select
                {...commonSelectProps}
                mode="tags"
                value={Array.isArray(whatsappConfig.manual_numbers) ? whatsappConfig.manual_numbers : []}
                disabled={disabled}
                onChange={(nextVal) => updateChannelConfig('whatsapp', { manual_numbers: nextVal })}
                tokenSeparators={[',', ';', ' ']}
                placeholder="شماره‌های دستی واتساپ"
              />
              <Input.TextArea
                rows={3}
                value={whatsappConfig.message}
                disabled={disabled}
                onChange={(e) => updateChannelConfig('whatsapp', { message: e.target.value })}
                placeholder="متن واتساپ؛ از {{ai_answer}} استفاده کنید"
              />
              {renderAiChannelVariablePicker('whatsapp', 'message')}
            </div>
          ) : null}
        </div>
      );
    }
    if (actionType === 'send_sms') {
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Select
              {...commonSelectProps}
              mode="multiple"
              value={Array.isArray(config.recipient_fields) ? config.recipient_fields : []}
              disabled={disabled}
              options={smsRecipientFieldOptions}
              onChange={(nextVal) => updateActionConfig(action.id, { recipient_fields: nextVal })}
              placeholder="فیلدهای مقصد شماره تماس"
            />
            {renderIdentityRecipientPicker(
              config.recipient_assignees,
              (nextVal) => updateActionConfig(action.id, { recipient_assignees: nextVal }),
              'انتخاب کاربر/نقش/گروه داخلی تکمیلی (اختیاری)',
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Select
              {...commonSelectProps}
              mode="tags"
              value={Array.isArray(config.manual_numbers) ? config.manual_numbers : []}
              disabled={disabled}
              onChange={(nextVal) => updateActionConfig(action.id, { manual_numbers: nextVal })}
              tokenSeparators={[',', ';', ' ']}
              placeholder="شماره‌های دستی"
            />
          </div>
          <div className="flex justify-end">
            {renderMessageTemplateButton(action.id, 'message', 'پیام‌های آماده پیامک')}
          </div>
          <Input.TextArea
            rows={4}
            value={config.message}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { message: e.target.value })}
            {...textCaretProps(action.id, 'message')}
            placeholder="متن پیامک"
          />
          {renderVariableTools(action, [{ key: 'message', label: 'متن پیامک' }])}
        </div>
      );
    }
    if (actionType === 'send_instagram_message') {
      if (currentModuleId === 'instagram_interaction_events') {
        return (
          <div className="space-y-2">
            <div className="rounded-lg border border-pink-200 bg-pink-50/60 p-2 text-xs text-slate-700 dark:border-pink-400/20 dark:bg-pink-500/10 dark:text-slate-200">
              برای رویداد «دایرکت جدید»، پیام به همان گفتگو برمی‌گردد. برای رویداد کامنت، از اقدام «پاسخ به کامنت اینستاگرام» استفاده کنید.
            </div>
            <Select {...commonSelectProps} value={config.showcase_id || undefined} disabled={disabled} options={instagramShowcaseOptions} onChange={(value) => updateActionConfig(action.id, { showcase_id: value })} placeholder="ویترین محصولات (اختیاری)" />
            <div className="flex justify-end">{renderMessageTemplateButton(action.id, 'message', 'پیام‌های آماده اینستاگرام')}</div>
            <Input.TextArea rows={4} value={config.message} disabled={disabled} onChange={(event) => updateActionConfig(action.id, { message: event.target.value })} {...textCaretProps(action.id, 'message')} placeholder="متن پیام اینستاگرام" />
            {renderVariableTools(action, [{ key: 'message', label: 'متن پیام اینستاگرام' }])}
          </div>
        );
      }
      const relatedRecordOptions = currentModuleFields
        .filter((field) => [FieldType.RELATION, FieldType.MULTI_RELATION].includes(field.type))
        .filter((field) => ['customers', 'suppliers', 'employees'].includes(getRelationTargetModuleId(field)))
        .map((field) => ({ value: field.key, label: `رکورد مرتبط: ${getFieldLabel(field)}`, targetModuleId: getRelationTargetModuleId(field) }));
      return (
        <div className="space-y-2">
          <div className="rounded-lg border border-pink-200 bg-pink-50/60 p-2 text-xs text-slate-700 dark:border-pink-400/20 dark:bg-pink-500/10 dark:text-slate-200">
            سامانه گفتگوی اینستاگرامِ متصل به رکورد انتخاب‌شده را پیدا می‌کند. متن از متغیرهای همین گردش‌کار پشتیبانی می‌کند و ویترین متناسب با سرویس‌دهندهٔ اتصال به متن و دکمه‌های تعاملی تبدیل می‌شود.
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <Select {...commonSelectProps} value={config.recipient_source || 'current_record'} disabled={disabled} options={[{ value: 'current_record', label: 'رکورد فعلی' }, { value: 'related_record', label: 'رکورد مرتبط' }]} onChange={(value) => updateActionConfig(action.id, { recipient_source: value })} />
            {config.recipient_source === 'related_record' ? <Select {...commonSelectProps} value={config.related_record_field || undefined} disabled={disabled} options={relatedRecordOptions} onChange={(value) => { const selected = relatedRecordOptions.find((option) => option.value === value); updateActionConfig(action.id, { related_record_field: value, related_record_module_id: selected?.targetModuleId || '' }); }} placeholder="فیلد مشتری/تأمین‌کننده/کارمند" /> : <Select {...commonSelectProps} value={config.showcase_id || undefined} disabled={disabled} options={instagramShowcaseOptions} onChange={(value) => updateActionConfig(action.id, { showcase_id: value })} placeholder="ویترین محصولات (اختیاری)" />}
          </div>
          {config.recipient_source === 'related_record' ? <Select {...commonSelectProps} value={config.showcase_id || undefined} disabled={disabled} options={instagramShowcaseOptions} onChange={(value) => updateActionConfig(action.id, { showcase_id: value })} placeholder="ویترین محصولات (اختیاری)" /> : null}
          <div className="flex justify-end">{renderMessageTemplateButton(action.id, 'message', 'پیام‌های آماده اینستاگرام')}</div>
          <Input.TextArea rows={4} value={config.message} disabled={disabled} onChange={(event) => updateActionConfig(action.id, { message: event.target.value })} {...textCaretProps(action.id, 'message')} placeholder="متن پیام اینستاگرام" />
          {renderVariableTools(action, [{ key: 'message', label: 'متن پیام اینستاگرام' }])}
        </div>
      );
    }
    if (actionType === 'reply_instagram_comment') {
      return (
        <div className="space-y-2">
          <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-2 text-xs text-slate-700 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-slate-200">
            این اقدام فقط در گردش‌کاری اجرا می‌شود که رویداد «کامنت جدید» را دریافت کرده باشد؛ پاسخ به همان کامنت ثبت‌شده ارسال می‌شود.
          </div>
          <div className="flex justify-end">{renderMessageTemplateButton(action.id, 'message', 'پیام‌های آماده اینستاگرام')}</div>
          <Input.TextArea rows={4} value={config.message} disabled={disabled} onChange={(event) => updateActionConfig(action.id, { message: event.target.value })} {...textCaretProps(action.id, 'message')} placeholder="متن پاسخ به کامنت" />
          {renderVariableTools(action, [{ key: 'message', label: 'متن پاسخ به کامنت' }])}
        </div>
      );
    }
    if (actionType === 'send_email') {
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Select
              {...commonSelectProps}
              mode="multiple"
              value={Array.isArray(config.recipient_fields) ? config.recipient_fields : []}
              disabled={disabled}
              options={emailRecipientFieldOptions}
              onChange={(nextVal) => updateActionConfig(action.id, { recipient_fields: nextVal })}
              placeholder="فیلد(های) ایمیل مقصد"
            />
            <Select
              {...commonSelectProps}
              mode="tags"
              value={Array.isArray(config.manual_emails) ? config.manual_emails : []}
              disabled={disabled}
              onChange={(nextVal) => updateActionConfig(action.id, { manual_emails: nextVal })}
              tokenSeparators={[',', ';', ' ']}
              placeholder="ایمیل اختیاری"
            />
          </div>
          <Input
            value={config.subject}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { subject: e.target.value })}
            {...textCaretProps(action.id, 'subject')}
            placeholder="موضوع ایمیل"
          />
          <div className="flex justify-end">
            {renderMessageTemplateButton(action.id, 'body', 'پیام‌های آماده ایمیل')}
          </div>
          <Input.TextArea
            rows={4}
            value={config.body}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { body: e.target.value })}
            {...textCaretProps(action.id, 'body')}
            placeholder="متن ایمیل"
          />
          {renderVariableTools(action, [
            { key: 'subject', label: 'موضوع ایمیل' },
            { key: 'body', label: 'متن ایمیل' },
          ])}
        </div>
      );
    }

    if (
      actionType === 'send_bot_message'
      || actionType === 'send_telegram_bot'
      || actionType === 'send_bale_bot'
      || actionType === 'send_rubika_bot'
    ) {
      return (
        <div className="space-y-2">
          <div className="rounded-lg border border-[rgba(var(--brand-200-rgb),0.65)] bg-[rgba(var(--brand-50-rgb),0.45)] p-2 text-xs text-gray-700 dark:border-[rgba(var(--brand-300-rgb),0.18)] dark:bg-white/5 dark:text-gray-300">
            فقط مسئول و مشتری یا تامین‌کنندهٔ مرتبط را انتخاب کنید. سامانه گروه پیش‌فرض هر مخاطب را از تنظیمات خودش می‌خواند و در صورت فعال‌بودن جایگزین، گروه فعال بعدی را انتخاب می‌کند.
          </div>
          <div>
            <Select
              {...commonSelectProps}
              mode="multiple"
              value={getWorkflowRecipientConfig(config).recipientFields}
              disabled={disabled}
              options={botRecipientFieldOptions}
              onChange={(nextVal) => updateActionConfig(action.id, { recipient_fields: nextVal, related_recipient_fields: [] })}
              placeholder="گیرنده‌های پیام بات از روی فیلدها"
              maxTagCount="responsive"
            />
          </div>
          <Input
            value={config.title}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { title: e.target.value })}
            {...textCaretProps(action.id, 'title')}
            placeholder="عنوان پیام (اختیاری)"
          />
          <div className="flex justify-end">
            {renderMessageTemplateButton(action.id, 'message', 'پیام‌های آماده')}
          </div>
          <Input.TextArea
            rows={4}
            value={config.message}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { message: e.target.value })}
            {...textCaretProps(action.id, 'message')}
            placeholder="متن پیام"
          />
          <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
            <div>
              <div className="text-sm font-medium">ارسال تصاویر و فایل‌های ستاره‌دار</div>
              <div className="text-xs text-gray-500">همه فایل‌های ستاره‌دار رکورد همراه پیام بات ارسال می‌شوند.</div>
            </div>
            <Switch
              checked={shouldIncludeStarredWorkflowAttachments(config)}
              disabled={disabled}
              onChange={(checked) => updateActionConfig(action.id, { include_starred_attachments: checked })}
            />
          </div>
          {renderVariableTools(action, [
            { key: 'title', label: 'عنوان پیام' },
            { key: 'message', label: 'متن پیام' },
          ])}
        </div>
      );
    }

    if (actionType === 'lock_record') {
      const relationLockOptions = [
        ...currentModuleFields
        .filter((field: any) => String(field?.relationConfig?.targetModule || '').trim() && !parseProcessLinkedFieldKey(String(field?.key || '')))
        .map((field: any) => ({
          label: `${getFieldLabel(field)} (${MODULES[String(field.relationConfig.targetModule)]?.titles?.faSingular || MODULES[String(field.relationConfig.targetModule)]?.titles?.fa || field.relationConfig.targetModule})`,
          value: String(field.key),
          targetModuleId: String(field.relationConfig.targetModule),
        })),
        ...processLockLinkedRecordOptions.map((item) => ({
          ...item,
          targetModuleId: parseProcessLinkedFieldKey(String(item.value || ''))?.moduleId || '',
        })),
      ];
      const hasProcessTaskTargets = processStageOptions.length > 0;
      const lockTargetOptions = [
        { label: 'رکورد جاری', value: 'current_record' },
        { label: 'رکورد مرتبط', value: 'related_record' },
        ...(hasProcessTaskTargets ? [
          { label: 'فعالیت فعلی', value: 'process_current_task' },
          { label: 'فعالیت قبلی', value: 'process_previous_task' },
          { label: 'فعالیت خاص', value: 'process_specific_task' },
        ] : []),
      ];
      const selectedTargetScope = String(config.target_scope || 'current_record').trim();
      return (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
          <div className="space-y-1 md:col-span-5">
            <div className="text-xs text-gray-500">هدف قفل</div>
            <Select
              {...commonSelectProps}
              value={selectedTargetScope || 'current_record'}
              disabled={disabled}
              options={lockTargetOptions}
              onChange={(nextVal) => updateActionConfig(action.id, {
                target_scope: nextVal,
                relation_field_key: '',
                stage_node_key: '',
              })}
              placeholder="هدف قفل"
            />
          </div>
          <div className="space-y-1 md:col-span-4">
            <div className="text-xs text-gray-500">رکورد مرتبط</div>
            <AdaptiveSelectField
              {...commonSelectProps}
              value={config.relation_field_key || undefined}
              disabled={disabled || selectedTargetScope !== 'related_record' || relationLockOptions.length === 0}
              options={relationLockOptions}
              onChange={(nextVal) => {
                const selected = relationLockOptions.find((item) => String(item.value) === String(nextVal));
                updateActionConfig(action.id, {
                  relation_field_key: nextVal,
                  relation_module_id: selected?.targetModuleId || '',
                });
              }}
              placeholder={relationLockOptions.length > 0 ? 'انتخاب رابطه' : 'رابطه‌ای در این ماژول پیدا نشد'}
              pickerTitle="رکورد مرتبط برای قفل"
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <div className="text-xs text-gray-500">فعالیت خاص</div>
            <AdaptiveSelectField
              {...commonSelectProps}
              value={config.stage_node_key || undefined}
              disabled={disabled || selectedTargetScope !== 'process_specific_task' || processStageOptions.length === 0}
              options={processStageOptions}
              onChange={(nextVal) => updateActionConfig(action.id, { stage_node_key: nextVal })}
              placeholder={processStageOptions.length > 0 ? 'انتخاب فعالیت' : 'فعالیتی پیدا نشد'}
              pickerTitle="فعالیت خاص برای قفل"
            />
          </div>
          <div className="space-y-2 md:col-span-12">
            <Input
              value={config.reason}
              disabled={disabled}
              onChange={(event) => updateActionConfig(action.id, { reason: event.target.value })}
              placeholder="دلیل قفل شدن رکورد"
            />
            {renderVariableTools(action, [{ key: 'reason', label: 'دلیل قفل' }])}
          </div>
        </div>
      );
    }

    if (actionType === 'condition_branch') {
      const condAll = Array.isArray(config.conditions_all) ? config.conditions_all : [];
      const condAny = Array.isArray(config.conditions_any) ? config.conditions_any : [];
      const thenActions = Array.isArray(config.then_actions) ? config.then_actions : [];
      const elseActions = Array.isArray(config.else_actions) ? config.else_actions : [];
      return (
        <div className="space-y-3" dir="rtl">
          <Input
            value={config.label || ''}
            disabled={disabled}
            onChange={(e) => updateActionConfig(action.id, { label: e.target.value })}
            placeholder="عنوان خوانا برای این شرط (مثلاً: آیا مشتری VIP است؟)"
          />
          <Collapse
            size="small"
            defaultActiveKey={['all']}
            items={[
              {
                key: 'all',
                label: `همه این شرط‌ها باید برقرار باشند (${condAll.length})`,
                children: (
                  <WorkflowConditionsGroup
                    checklistOperators
                    value={condAll}
                    onChange={(next) => updateActionConfig(action.id, { conditions_all: next })}
                    fields={variableFields || currentModuleFields}
                    dynamicOptions={dynamicOptions}
                    relationOptions={relationOptions}
                    disabled={disabled}
                    overlayZIndexBase={overlayZIndexBase + 15}
                    popupContainer={popupContainerProp}
                    adaptiveMode={adaptiveMode}
                  />
                ),
              },
              {
                key: 'any',
                label: `کافی است یکی از این شرط‌ها برقرار باشد (${condAny.length})`,
                children: (
                  <WorkflowConditionsGroup
                    checklistOperators
                    value={condAny}
                    onChange={(next) => updateActionConfig(action.id, { conditions_any: next })}
                    fields={variableFields || currentModuleFields}
                    dynamicOptions={dynamicOptions}
                    relationOptions={relationOptions}
                    disabled={disabled}
                    overlayZIndexBase={overlayZIndexBase + 15}
                    popupContainer={popupContainerProp}
                    adaptiveMode={adaptiveMode}
                  />
                ),
              },
            ]}
          />
          {nestingDepth < 2 ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-emerald-200/80 border-r-4 border-r-emerald-500 bg-emerald-50/30 p-3 dark:border-emerald-800/50 dark:bg-emerald-950/15">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">✅ اگر درست بود (بله)</div>
                <WorkflowActionsBuilder
                  value={thenActions}
                  onChange={(next) => updateActionConfig(action.id, { then_actions: next })}
                  currentModuleId={currentModuleId}
                  currentModuleFields={currentModuleFields}
                  variableFields={variableFields}
                  moduleOptions={moduleOptions}
                  dynamicOptions={dynamicOptions}
                  relationOptions={relationOptions}
                  relationSourceModuleOptions={relationSourceModuleOptions}
                  processTargetModuleIds={processTargetModuleIds}
                  additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                  nextStageFields={nextStageFields}
                  enableNextStageActions={enableNextStageActions}
                  processStageOptions={processStageOptions}
                  activationStageOptions={activationStageOptions}
                  disabled={disabled}
                  overlayZIndexBase={overlayZIndexBase + 20}
                  popupContainer={popupContainerProp}
                  adaptiveMode={adaptiveMode}
                  nestingDepth={nestingDepth + 1}
                />
              </div>
              <div className="space-y-2 rounded-xl border border-rose-200/80 border-r-4 border-r-rose-500 bg-rose-50/30 p-3 dark:border-rose-800/50 dark:bg-rose-950/15">
                <div className="text-xs font-bold text-rose-700 dark:text-rose-300">❌ اگر نادرست بود (خیر)</div>
                <WorkflowActionsBuilder
                  value={elseActions}
                  onChange={(next) => updateActionConfig(action.id, { else_actions: next })}
                  currentModuleId={currentModuleId}
                  currentModuleFields={currentModuleFields}
                  variableFields={variableFields}
                  moduleOptions={moduleOptions}
                  dynamicOptions={dynamicOptions}
                  relationOptions={relationOptions}
                  relationSourceModuleOptions={relationSourceModuleOptions}
                  processTargetModuleIds={processTargetModuleIds}
                  additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                  nextStageFields={nextStageFields}
                  enableNextStageActions={enableNextStageActions}
                  processStageOptions={processStageOptions}
                  activationStageOptions={activationStageOptions}
                  disabled={disabled}
                  overlayZIndexBase={overlayZIndexBase + 20}
                  popupContainer={popupContainerProp}
                  adaptiveMode={adaptiveMode}
                  nestingDepth={nestingDepth + 1}
                />
              </div>
            </div>
          ) : null}
        </div>
      );
    }

    if (actionType === 'switch_branch') {
      const cases = Array.isArray(config.cases) ? config.cases : [];
      const defaultActions = Array.isArray(config.default_actions) ? config.default_actions : [];
      const isDiagramInspector = Boolean(hideReorderControls);

      const updateCase = (caseId: string, patch: Record<string, any>) => {
        updateActionConfig(action.id, {
          cases: cases.map((c: any) => (String(c?.id) === String(caseId) ? { ...c, ...patch } : c)),
        });
      };

      return (
        <div className="space-y-3" dir="rtl">
          <div className="rounded-lg bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-sky-800 dark:bg-sky-950/30 dark:text-sky-200">
            برای هر مسیر، یک نام و شرط‌های ورود تعریف کنید. {isDiagramInspector ? 'اقدام‌های هر مسیر را در نودهای بعدی روی دیاگرام متصل کنید.' : 'اقدام‌های هر مسیر را زیر همان مسیر اضافه کنید.'}
          </div>

          <div className="space-y-2.5">
            {cases.map((caseItem: any, cIdx: number) => {
              const caseAll = Array.isArray(caseItem?.conditions_all) ? caseItem.conditions_all : [];
              const caseAny = Array.isArray(caseItem?.conditions_any) ? caseItem.conditions_any : [];
              return (
                <div
                  key={String(caseItem?.id || cIdx)}
                  className="space-y-2 rounded-xl border border-sky-200/80 border-r-4 border-r-sky-500 bg-sky-50/25 p-3 dark:border-sky-800/50 dark:bg-sky-950/15"
                >
                  <div className="flex items-center gap-2">
                    <Input
                      size="small"
                      value={caseItem?.label || ''}
                      disabled={disabled}
                      onChange={(e) => updateCase(caseItem.id, { label: e.target.value })}
                      placeholder={`نام مسیر ${cIdx + 1} (مثلاً: مشتری VIP)`}
                      className="flex-1"
                    />
                    <Button
                      danger
                      type="text"
                      size="small"
                      icon={<DeleteOutlined />}
                      disabled={disabled}
                      onClick={() => updateActionConfig(action.id, { cases: cases.filter((c: any) => String(c?.id) !== String(caseItem?.id)) })}
                    />
                  </div>
                  <Collapse
                    size="small"
                    defaultActiveKey={['all']}
                    items={[
                      {
                        key: 'all',
                        label: `شرط‌های الزامی ورود به «${caseItem?.label || `مسیر ${cIdx + 1}`}» (${caseAll.length})`,
                        children: (
                          <WorkflowConditionsGroup
                            checklistOperators
                            value={caseAll}
                            onChange={(next) => updateCase(caseItem.id, { conditions_all: next })}
                            fields={variableFields || currentModuleFields}
                            dynamicOptions={dynamicOptions}
                            relationOptions={relationOptions}
                            disabled={disabled}
                            overlayZIndexBase={overlayZIndexBase + 15}
                            popupContainer={popupContainerProp}
                            adaptiveMode={adaptiveMode}
                          />
                        ),
                      },
                      {
                        key: 'any',
                        label: `یا یکی از شرط‌های ورود (${caseAny.length})`,
                        children: (
                          <WorkflowConditionsGroup
                            checklistOperators
                            value={caseAny}
                            onChange={(next) => updateCase(caseItem.id, { conditions_any: next })}
                            fields={variableFields || currentModuleFields}
                            dynamicOptions={dynamicOptions}
                            relationOptions={relationOptions}
                            disabled={disabled}
                            overlayZIndexBase={overlayZIndexBase + 15}
                            popupContainer={popupContainerProp}
                            adaptiveMode={adaptiveMode}
                          />
                        ),
                      },
                    ]}
                  />
                  {!isDiagramInspector && nestingDepth < 2 ? (
                    <div className="pt-1">
                      <div className="mb-1.5 text-[11px] font-semibold text-gray-500">اقدام‌های مسیر «{caseItem?.label || `مسیر ${cIdx + 1}`}»:</div>
                      <WorkflowActionsBuilder
                        value={Array.isArray(caseItem?.actions) ? caseItem.actions : []}
                        onChange={(next) => updateCase(caseItem.id, { actions: next })}
                        currentModuleId={currentModuleId}
                        currentModuleFields={currentModuleFields}
                        variableFields={variableFields}
                        moduleOptions={moduleOptions}
                        dynamicOptions={dynamicOptions}
                        relationOptions={relationOptions}
                        relationSourceModuleOptions={relationSourceModuleOptions}
                        processTargetModuleIds={processTargetModuleIds}
                        additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                        nextStageFields={nextStageFields}
                        enableNextStageActions={enableNextStageActions}
                        processStageOptions={processStageOptions}
                        activationStageOptions={activationStageOptions}
                        disabled={disabled}
                        overlayZIndexBase={overlayZIndexBase + 20}
                        popupContainer={popupContainerProp}
                        adaptiveMode={adaptiveMode}
                        nestingDepth={nestingDepth + 1}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}

            <Button
              size="small"
              type="dashed"
              icon={<PlusOutlined />}
              disabled={disabled}
              onClick={() => updateActionConfig(action.id, {
                cases: [
                  ...cases,
                  { id: createWorkflowId(), label: `مسیر ${cases.length + 1}`, conditions_all: [], conditions_any: [], actions: [] },
                ],
              })}
            >
              افزودن مسیر جدید
            </Button>

            {!isDiagramInspector && nestingDepth < 2 ? (
              <div className="space-y-2 rounded-xl border border-gray-300/80 border-r-4 border-r-gray-400 bg-gray-50/40 p-3 dark:border-gray-700 dark:bg-white/5">
                <div className="text-xs font-bold text-gray-600 dark:text-gray-300">مسیر پیش‌فرض (در صورت عدم تطابق با هیچ مسیر بالا)</div>
                <WorkflowActionsBuilder
                  value={defaultActions}
                  onChange={(next) => updateActionConfig(action.id, { default_actions: next })}
                  currentModuleId={currentModuleId}
                  currentModuleFields={currentModuleFields}
                  variableFields={variableFields}
                  moduleOptions={moduleOptions}
                  dynamicOptions={dynamicOptions}
                  relationOptions={relationOptions}
                  relationSourceModuleOptions={relationSourceModuleOptions}
                  processTargetModuleIds={processTargetModuleIds}
                  additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                  nextStageFields={nextStageFields}
                  enableNextStageActions={enableNextStageActions}
                  processStageOptions={processStageOptions}
                  activationStageOptions={activationStageOptions}
                  disabled={disabled}
                  overlayZIndexBase={overlayZIndexBase + 20}
                  popupContainer={popupContainerProp}
                  adaptiveMode={adaptiveMode}
                  nestingDepth={nestingDepth + 1}
                />
              </div>
            ) : null}
          </div>
        </div>
      );
    }

    if (actionType === 'execute_workflow') {
      const selectedTarget = callableWorkflows.find((w) => w.id === String(config.target_workflow_id || ''));
      const wfOptions = callableWorkflows
        .filter((w) => !currentModuleId || w.module_id === currentModuleId)
        .map((w) => ({
          value: w.id,
          label: `${w.name}${w.is_active ? '' : ' (غیرفعال)'}`,
        }));

      return (
        <div className="space-y-2.5" dir="rtl">
          <div className="space-y-1">
            <div className="text-xs text-gray-500">گردش کار مقصد (در همین ماژول)</div>
            <AdaptiveSelectField
              {...commonSelectProps}
              value={config.target_workflow_id || undefined}
              disabled={disabled}
              options={wfOptions}
              onChange={(nextVal) => {
                const picked = callableWorkflows.find((w) => w.id === String(nextVal));
                updateActionConfig(action.id, {
                  target_workflow_id: nextVal || '',
                  target_workflow_name: picked?.name || '',
                  target_module_id: picked?.module_id || currentModuleId,
                });
              }}
              placeholder="انتخاب گردش کار جهت اجرا"
              pickerTitle="انتخاب گردش کار مقصد"
            />
          </div>

          {selectedTarget ? (
            <Alert
              type="info"
              showIcon
              className="!rounded-xl !text-xs"
              message={`تریگر عادی این گردش کار: ${getWorkflowTriggerLabelFa(selectedTarget.trigger_type, selectedTarget.module_id)}`}
              description={
                selectedTarget.conditions_count > 0
                  ? `این گردش کار ${selectedTarget.conditions_count} شرط تعریف‌شده دارد. با گزینهٔ زیر تعیین کنید هنگام فراخوانی فقط اقدام‌هایش اجرا شوند یا شرط‌هایش هم بررسی گردند.`
                  : 'این گردش کار شرط اولیه‌ای ندارد و مستقیم اقدام‌های آن اجرا می‌شوند.'
              }
            />
          ) : null}

          <div className="flex items-center justify-between rounded-xl border border-gray-200/80 bg-white/70 px-3 py-2 dark:border-gray-700 dark:bg-white/5">
            <div>
              <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">فقط اقدام‌های گردش کار مقصد اجرا شوند</div>
              <div className="text-[11px] text-gray-500">در صورت خاموش بودن، شرط‌های گردش کار مقصد نیز پیش از اجرا بررسی می‌شوند.</div>
            </div>
            <Switch
              checked={config.ignore_conditions !== false}
              disabled={disabled}
              onChange={(checked) => updateActionConfig(action.id, { ignore_conditions: checked })}
            />
          </div>
        </div>
      );
    }

    if (actionType === 'request_approval') {
      const relationApprovalOptions = [
        ...currentModuleFields
          .filter((field: any) => String(field?.relationConfig?.targetModule || '').trim() && !parseProcessLinkedFieldKey(String(field?.key || '')))
          .map((field: any) => ({
            label: `${getFieldLabel(field)} (${MODULES[String(field.relationConfig.targetModule)]?.titles?.faSingular || MODULES[String(field.relationConfig.targetModule)]?.titles?.fa || field.relationConfig.targetModule})`,
            value: String(field.key),
            targetModuleId: String(field.relationConfig.targetModule),
          })),
        ...processLockLinkedRecordOptions.map((item) => ({
          ...item,
          targetModuleId: parseProcessLinkedFieldKey(String(item.value || ''))?.moduleId || '',
        })),
      ];
      const hasProcessTaskTargets = processStageOptions.length > 0;
      const approvalTargetOptions = [
        { label: 'رکورد جاری', value: 'current_record' },
        { label: 'رکورد مرتبط', value: 'related_record' },
        ...(hasProcessTaskTargets ? [
          { label: 'فعالیت فعلی', value: 'process_current_task' },
          { label: 'فعالیت قبلی', value: 'process_previous_task' },
          { label: 'فعالیت خاص', value: 'process_specific_task' },
        ] : []),
      ];
      const selectedTargetScope = String(config.target_scope || 'current_record').trim();
      const targetModuleIdForEditableFields = (() => {
        if (selectedTargetScope === 'related_record') return String(config.relation_module_id || currentModuleId);
        if (selectedTargetScope.startsWith('process_')) return 'tasks';
        return currentModuleId;
      })();
      const editableFieldOptions = (
        targetModuleIdForEditableFields === currentModuleId
          ? currentModuleFields
          : (MODULES[targetModuleIdForEditableFields]?.fields || currentModuleFields)
      )
        .filter((field: any) => field?.key && !String(field.key).startsWith('__'))
        .map((field: any) => ({
          label: getFieldLabelFa(field, { moduleId: targetModuleIdForEditableFields, fallback: String(field.key) }),
          value: String(field.key),
        }));
      const approverAssignees = Array.isArray(config.approver_assignees) ? config.approver_assignees.map((v: any) => String(v || '')).filter(Boolean) : [];
      const approverFields = Array.isArray(config.approver_fields) ? config.approver_fields.map((v: any) => String(v || '')).filter(Boolean) : [];
      const overrideManagerAssignees = Array.isArray(config.override_manager_assignees) ? config.override_manager_assignees.map((v: any) => String(v || '')).filter(Boolean) : [];
      const overrideManagerFields = Array.isArray(config.override_manager_fields) ? config.override_manager_fields.map((v: any) => String(v || '')).filter(Boolean) : [];
      const allowEditWhilePending = Boolean(config.allow_edit_while_pending);
      const editMode = String(config.edit_mode || 'role_based') === 'specific_fields' ? 'specific_fields' : 'role_based';
      const onApproveActions = Array.isArray(config.on_approve_actions) ? config.on_approve_actions : [];
      const onRejectActions = Array.isArray(config.on_reject_actions) ? config.on_reject_actions : [];

      return (
        <div className="space-y-3" dir="rtl">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">هدف تاییدیه</div>
              <Select
                {...commonSelectProps}
                value={selectedTargetScope || 'current_record'}
                disabled={disabled}
                options={approvalTargetOptions}
                onChange={(nextVal) => updateActionConfig(action.id, {
                  target_scope: nextVal,
                  relation_field_key: '',
                  relation_module_id: '',
                  stage_node_key: '',
                })}
              />
            </div>
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">رکورد مرتبط</div>
              <AdaptiveSelectField
                {...commonSelectProps}
                value={config.relation_field_key || undefined}
                disabled={disabled || selectedTargetScope !== 'related_record' || relationApprovalOptions.length === 0}
                options={relationApprovalOptions}
                onChange={(nextVal) => {
                  const selected = relationApprovalOptions.find((item) => String(item.value) === String(nextVal));
                  updateActionConfig(action.id, {
                    relation_field_key: nextVal,
                    relation_module_id: selected?.targetModuleId || '',
                  });
                }}
                placeholder="انتخاب رابطه"
                pickerTitle="رکورد مرتبط برای تایید"
              />
            </div>
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">قانون تصمیم‌گیری</div>
              <Select
                {...commonSelectProps}
                value={config.decision_mode === 'all_approvers' ? 'all_approvers' : 'first_response'}
                disabled={disabled}
                options={[
                  { label: 'اولین تایید یا رد کافی است', value: 'first_response' },
                  { label: 'اجماع همهٔ تاییدکنندگان', value: 'all_approvers' },
                ]}
                onChange={(nextVal) => updateActionConfig(action.id, { decision_mode: nextVal })}
              />
            </div>
            {selectedTargetScope === 'process_specific_task' ? (
              <div className="space-y-1 md:col-span-12">
                <div className="text-xs text-gray-500">فعالیت خاص</div>
                <AdaptiveSelectField
                  {...commonSelectProps}
                  value={config.stage_node_key || undefined}
                  disabled={disabled || processStageOptions.length === 0}
                  options={processStageOptions}
                  onChange={(nextVal) => updateActionConfig(action.id, { stage_node_key: nextVal })}
                  placeholder="انتخاب فعالیت"
                  pickerTitle="فعالیت خاص برای تایید"
                />
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-200/70 bg-amber-50/40 p-3 dark:border-amber-800/40 dark:bg-amber-950/20 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">تاییدکنندگان (اشخاص و نقش‌ها)</div>
              <AdaptiveIdentityPicker
                mode="multiple"
                scopes={['user', 'role']}
                value={approverAssignees}
                disabled={disabled}
                onChange={(nextVal) => {
                  const nextList = Array.isArray(nextVal) ? nextVal.map((v) => String(v || '')).filter(Boolean) : [];
                  const patch: Record<string, any> = { approver_assignees: nextList };
                  if (!config.override_managers_customized) {
                    patch.override_manager_assignees = nextList;
                  }
                  updateActionConfig(action.id, patch);
                }}
                placeholder="انتخاب کاربر یا نقش تاییدکننده"
                pickerTitle="انتخاب تاییدکنندگان"
                className="w-full"
                getPopupContainer={identityPickerPopupContainer}
                modalContainer={identityPickerPopupContainer}
                preferLocalPopupContainer
                overlayZIndexBase={overlayZIndexBase}
                adaptiveMode={adaptiveMode}
              />
              <div className="pt-1 text-[11px] text-gray-500">یا متغیر مسئول رکورد / مراحل / رکوردهای مرتبط:</div>
              <AdaptiveSelectField
                {...commonSelectProps}
                mode="multiple"
                value={approverFields}
                disabled={disabled}
                options={recipientFieldOptions}
                onChange={(nextVal) => {
                  const nextList = Array.isArray(nextVal) ? nextVal.map((v) => String(v || '')).filter(Boolean) : [];
                  const patch: Record<string, any> = { approver_fields: nextList };
                  if (!config.override_managers_customized) {
                    patch.override_manager_fields = nextList;
                  }
                  updateActionConfig(action.id, patch);
                }}
                placeholder="انتخاب متغیر مسئول (اختیاری)"
                pickerTitle="متغیرهای تاییدکننده"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">مدیران تاییدیه (حق لغو و دور زدن)</div>
              <AdaptiveIdentityPicker
                mode="multiple"
                scopes={['user', 'role']}
                value={overrideManagerAssignees}
                disabled={disabled}
                onChange={(nextVal) => updateActionConfig(action.id, {
                  override_manager_assignees: Array.isArray(nextVal) ? nextVal.map((v) => String(v || '')).filter(Boolean) : [],
                  override_managers_customized: true,
                })}
                placeholder="پیش‌فرض از فهرست تاییدکنندگان"
                pickerTitle="انتخاب مدیران تاییدیه"
                className="w-full"
                getPopupContainer={identityPickerPopupContainer}
                modalContainer={identityPickerPopupContainer}
                preferLocalPopupContainer
                overlayZIndexBase={overlayZIndexBase}
                adaptiveMode={adaptiveMode}
              />
              <div className="pt-1 text-[11px] text-gray-500">یا متغیر مسئول مدیر تاییدیه:</div>
              <AdaptiveSelectField
                {...commonSelectProps}
                mode="multiple"
                value={overrideManagerFields}
                disabled={disabled}
                options={recipientFieldOptions}
                onChange={(nextVal) => updateActionConfig(action.id, {
                  override_manager_fields: Array.isArray(nextVal) ? nextVal.map((v) => String(v || '')).filter(Boolean) : [],
                  override_managers_customized: true,
                })}
                placeholder="متغیر مسئول مدیر تاییدیه (اختیاری)"
                pickerTitle="متغیرهای مدیر تاییدیه"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-gray-200/80 bg-gray-50/60 p-3 dark:border-gray-700 dark:bg-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">امکان ویرایش رکورد در زمان انتظار تایید</div>
                <div className="text-[11px] text-gray-500">این محدودیت فقط برای سایر کاربران اعمال می‌شود؛ تاییدکنندگان دسترسی معمول خود را دارند.</div>
              </div>
              <Switch
                checked={allowEditWhilePending}
                disabled={disabled}
                onChange={(checked) => updateActionConfig(action.id, { allow_edit_while_pending: checked })}
              />
            </div>

            {allowEditWhilePending ? (
              <div className="grid grid-cols-1 gap-2 pt-1 md:grid-cols-12">
                <div className="space-y-1 md:col-span-4">
                  <div className="text-xs text-gray-500">فیلدهای قابل ویرایش</div>
                  <Select
                    {...commonSelectProps}
                    value={editMode}
                    disabled={disabled}
                    options={[
                      { label: 'مطابق با دسترسی کاربر', value: 'role_based' },
                      { label: 'فیلدهای خاص', value: 'specific_fields' },
                    ]}
                    onChange={(nextVal) => updateActionConfig(action.id, { edit_mode: nextVal })}
                  />
                </div>
                {editMode === 'specific_fields' ? (
                  <div className="space-y-1 md:col-span-8">
                    <div className="text-xs text-gray-500">انتخاب فیلدهای مجاز به ویرایش</div>
                    <AdaptiveSelectField
                      {...commonSelectProps}
                      mode="multiple"
                      value={Array.isArray(config.editable_fields) ? config.editable_fields : []}
                      disabled={disabled}
                      options={editableFieldOptions}
                      onChange={(nextVal) => updateActionConfig(action.id, { editable_fields: Array.isArray(nextVal) ? nextVal : [] })}
                      placeholder="مثلاً فقط فیلد توضیحات یا مبلغ قابل اصلاح باشد"
                      pickerTitle="فیلدهای قابل ویرایش در زمان انتظار تایید"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t border-gray-200/70 pt-2 dark:border-gray-700/70">
              <div className="text-xs text-gray-600 dark:text-gray-300">الزامی بودن ثبت یادداشت هنگام رد تاییدیه</div>
              <Switch
                checked={config.require_reject_note !== false}
                disabled={disabled}
                onChange={(checked) => updateActionConfig(action.id, { require_reject_note: checked })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Input
              value={config.reason}
              disabled={disabled}
              onChange={(event) => updateActionConfig(action.id, { reason: event.target.value })}
              placeholder="متن یا دلیل درخواست تایید (نمایش در نوار بالای رکورد)"
            />
            {renderVariableTools(action, [{ key: 'reason', label: 'دلیل درخواست تایید' }])}
          </div>

          {nestingDepth < 1 ? (
            <div className="grid grid-cols-1 gap-3 pt-1 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3 dark:border-emerald-800/40 dark:bg-emerald-950/15">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">اقدام‌های پس از تایید</div>
                <WorkflowActionsBuilder
                  value={onApproveActions}
                  onChange={(next) => updateActionConfig(action.id, { on_approve_actions: next })}
                  currentModuleId={currentModuleId}
                  currentModuleFields={currentModuleFields}
                  variableFields={variableFields}
                  moduleOptions={moduleOptions}
                  dynamicOptions={dynamicOptions}
                  relationOptions={relationOptions}
                  relationSourceModuleOptions={relationSourceModuleOptions}
                  processTargetModuleIds={processTargetModuleIds}
                  additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                  nextStageFields={nextStageFields}
                  enableNextStageActions={enableNextStageActions}
                  processStageOptions={processStageOptions}
                  activationStageOptions={activationStageOptions}
                  disabled={disabled}
                  overlayZIndexBase={overlayZIndexBase + 20}
                  popupContainer={popupContainerProp}
                  adaptiveMode={adaptiveMode}
                  nestingDepth={nestingDepth + 1}
                />
              </div>
              <div className="space-y-2 rounded-xl border border-rose-200/80 bg-rose-50/30 p-3 dark:border-rose-800/40 dark:bg-rose-950/15">
                <div className="text-xs font-bold text-rose-700 dark:text-rose-300">اقدام‌های پس از رد</div>
                <WorkflowActionsBuilder
                  value={onRejectActions}
                  onChange={(next) => updateActionConfig(action.id, { on_reject_actions: next })}
                  currentModuleId={currentModuleId}
                  currentModuleFields={currentModuleFields}
                  variableFields={variableFields}
                  moduleOptions={moduleOptions}
                  dynamicOptions={dynamicOptions}
                  relationOptions={relationOptions}
                  relationSourceModuleOptions={relationSourceModuleOptions}
                  processTargetModuleIds={processTargetModuleIds}
                  additionalRecipientFieldOptions={additionalRecipientFieldOptions}
                  nextStageFields={nextStageFields}
                  enableNextStageActions={enableNextStageActions}
                  processStageOptions={processStageOptions}
                  activationStageOptions={activationStageOptions}
                  disabled={disabled}
                  overlayZIndexBase={overlayZIndexBase + 20}
                  popupContainer={popupContainerProp}
                  adaptiveMode={adaptiveMode}
                  nestingDepth={nestingDepth + 1}
                />
              </div>
            </div>
          ) : null}
        </div>
      );
    }

    if (
      actionType === 'update_record'
      || actionType === 'send_to_next_stages'
      || actionType === 'send_to_specific_stage'
    ) {
      const isProcessStageTransfer = ['send_to_next_stages', 'send_to_specific_stage'].includes(actionType);
      const targetOptions = isProcessStageTransfer
        ? nextStageFieldOptions
        : updatableFieldOptions;
      return (
        <div className="space-y-2">
          {actionType === 'send_to_specific_stage' ? (
            <div className="space-y-1">
              <div className="text-xs text-gray-500">مرحله مقصد</div>
              <AdaptiveSelectField
                {...commonSelectProps}
                value={config.stage_node_key || undefined}
                disabled={disabled || processStageOptions.length === 0}
                options={processStageOptions}
                onChange={(nextVal) => updateActionConfig(action.id, { stage_node_key: nextVal })}
                placeholder="انتخاب مرحله خاص"
                pickerTitle="مرحله مقصد"
              />
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
          <div className="space-y-1 md:col-span-5">
            <div className="text-xs text-gray-500">فیلد مقصد</div>
            <Select
              {...commonSelectProps}
              value={config.field}
              disabled={disabled || (isProcessStageTransfer && targetOptions.length === 0)}
              options={targetOptions}
              onChange={(nextVal) => {
                const targetField = (isProcessStageTransfer ? nextStageFields : currentModuleFields)
                  ?.find((field) => field.key === String(nextVal || '').trim());
                updateActionConfig(action.id, {
                  field: nextVal,
                  target_field_type: targetField?.type || '',
                  value: null,
                  source_field: '',
                  date_criterion: 'manual',
                  formula_name: '',
                  formula_expression_text: '',
                  formula_expression_config: null,
                  value_mode: 'static',
                });
              }}
              placeholder={isProcessStageTransfer && targetOptions.length === 0 ? 'فیلد قابل انتقالی پیدا نشد' : 'فیلد مقصد'}
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <div className="text-xs text-gray-500">نوع مقدار</div>
            <Select
              {...commonSelectProps}
              value={config.value_mode || 'static'}
              disabled={disabled}
              options={[
                { label: 'مقدار ثابت', value: 'static' },
                { label: 'از فیلد رکورد جاری', value: 'from_source' },
                { label: 'از فیلد رکورد مرتبط', value: 'from_related' },
                ...(canFieldUseFormula(
                  (isProcessStageTransfer
                    ? (Array.isArray(nextStageFields) ? nextStageFields : [])
                    : currentModuleFields
                  ).find((field) => field.key === String(config.field || '').trim())
                ) ? [{ label: 'محاسبه با فرمول', value: 'formula' }] : []),
              ]}
              onChange={(nextVal) => updateActionConfig(action.id, {
                value_mode: nextVal,
                value: null,
                source_field: '',
                formula_name: '',
                formula_expression_text: '',
                formula_expression_config: null,
              })}
              placeholder="نوع مقدار"
            />
          </div>
          <div className="space-y-1 md:col-span-4">
            <div className="text-xs text-gray-500">
              {(config.value_mode || 'static') === 'from_related'
                ? 'فیلد رکورد مرتبط'
                : (config.value_mode || 'static') === 'from_source'
                  ? 'فیلد رکورد جاری'
                  : (config.value_mode || 'static') === 'formula'
                    ? 'فرمول محاسبه'
                  : 'مقدار نهایی'}
            </div>
            {renderUpdateValueInput(action)}
          </div>
          </div>
        </div>
      );
    }

    if (actionType === 'update_related_record') {
      const targetModuleId = String(config.target_module_id || '').trim();
      const targetModule = targetModuleId ? MODULES[targetModuleId] : undefined;
      const targetFields = (targetModule?.fields || []).filter(
        (field) => !!field?.key && field?.nature !== 'system' && field?.readonly !== true
      );
      const targetField = targetFields.find((field) => field.key === String(config.field || '').trim());
      const recordIdFieldOptions = currentModuleFields
        .filter((field) => !!field?.key)
        .map((field) => ({ label: getFieldLabel(field), value: field.key }));
      return (
        <div className="space-y-2">
          <Alert
            type="info"
            showIcon
            message={targetModuleId === 'billboard_status_changes'
              ? 'فقط درخواست در انتظار تأیید ویرایش می‌شود؛ اعمال وضعیت روی تابلو پس از تأیید و از مسیر کنترل‌شده انجام می‌شود.'
              : 'رکورد مقصد فقط در همان سازمان و با شناسه موجود در فیلد انتخاب‌شده ویرایش می‌شود.'}
          />
          <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">ماژول رکورد مرتبط</div>
              <Select
                {...commonSelectProps}
                value={config.target_module_id || undefined}
                disabled={disabled}
                options={moduleOptions}
                onChange={(nextVal) => updateActionConfig(action.id, {
                  target_module_id: nextVal,
                  field: '',
                  value: null,
                  source_field: '',
                })}
                placeholder="انتخاب ماژول"
              />
            </div>
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">فیلد شناسه رکورد مرتبط</div>
              {currentModuleId === 'advertising_campaign_responses' ? (
                <div className="flex h-10 items-center rounded-md border border-gray-200 px-3 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">
                  مخاطب تطبیق‌یافته پیام ورودی
                </div>
              ) : (
                <Select
                  {...commonSelectProps}
                  value={config.target_record_id_field || undefined}
                  disabled={disabled}
                  options={recordIdFieldOptions}
                  onChange={(nextVal) => updateActionConfig(action.id, { target_record_id_field: nextVal })}
                  placeholder="مثلاً شناسه رکورد منبع"
                />
              )}
            </div>
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">فیلد مقصد</div>
              <Select
                {...commonSelectProps}
                value={config.field || undefined}
                disabled={disabled || !targetModuleId}
                options={targetFields.map((field) => ({ label: getFieldLabel(field), value: field.key }))}
                onChange={(nextVal) => {
                  const selectedField = targetFields.find((field) => field.key === String(nextVal || '').trim());
                  updateActionConfig(action.id, {
                    field: nextVal,
                    target_field_type: selectedField?.type || '',
                    value: null,
                    source_field: '',
                    value_mode: 'static',
                  });
                }}
                placeholder="فیلد قابل ویرایش"
              />
            </div>
            <div className="space-y-1 md:col-span-4">
              <div className="text-xs text-gray-500">نوع مقدار</div>
              <Select
                {...commonSelectProps}
                value={config.value_mode || 'static'}
                disabled={disabled || !config.field}
                options={[
                  { label: 'مقدار ثابت', value: 'static' },
                  { label: 'از فیلد رکورد جاری', value: 'from_source' },
                  { label: 'از فیلد رکورد مرتبط', value: 'from_related' },
                  ...(canFieldUseFormula(targetField) ? [{ label: 'محاسبه با فرمول', value: 'formula' }] : []),
                ]}
                onChange={(nextVal) => updateActionConfig(action.id, {
                  value_mode: nextVal,
                  value: null,
                  source_field: '',
                })}
              />
            </div>
            <div className="space-y-1 md:col-span-8">
              <div className="text-xs text-gray-500">مقدار نهایی</div>
              {renderUpdateValueInput(action)}
            </div>
          </div>
        </div>
      );
    }

    if (actionType === 'copy_process_template' || actionType === 'execute_process') {
      if (!canUseProcessTemplateActions) {
        return (
          <Alert
            type="warning"
            showIcon
            message="این ماژول از کپی یا اجرای خودکار فرآیند پشتیبانی نمی‌کند."
          />
        );
      }

      return (
        <div className="space-y-2">
          <Select
            {...commonSelectProps}
            value={config.template_id}
            disabled={disabled}
            options={processTemplateOptions}
            onChange={(nextVal) => updateActionConfig(action.id, { template_id: nextVal })}
            placeholder="الگوی فرآیند"
          />
          {processTemplateOptions.length === 0 ? (
            <div className="text-xs text-gray-500">
              هنوز الگوی فعالی برای این ماژول پیدا نشد.
            </div>
          ) : null}
        </div>
      );
    }

    if (actionType === 'activate_next_process_stage') {
      return (
        <Alert
          type="info"
          showIcon
          message="اولین مرحله بعدی در همین ردیف یا شاخه‌های متصل، فقط یک بار ساخته می‌شود."
        />
      );
    }

    if (actionType === 'activate_specific_process_stage') {
      return (
        <div className="space-y-2">
          <AdaptiveSelectField
            {...commonSelectProps}
            value={config.stage_node_key || undefined}
            disabled={disabled}
            options={effectiveActivationStageOptions}
            onChange={(nextVal) => updateActionConfig(action.id, { stage_node_key: nextVal })}
            placeholder="مرحله موردنظر"
            pickerTitle="انتخاب مرحله فرآیند"
          />
          {effectiveActivationStageOptions.length === 0 ? (
            <div className="text-xs text-gray-500">مرحله قابل انتخابی در این فرآیند وجود ندارد.</div>
          ) : null}
        </div>
      );
    }

    if (actionType === 'create_standalone_record') {
      const targetModuleId = String(config.target_module_id || '');
      const targetModule = targetModuleId ? MODULES[targetModuleId] : undefined;
      const targetFields = (targetModule?.fields || []).filter(
        (field) => !!field?.key && field?.nature !== 'system' && field?.readonly !== true
      );
      const targetWritableOptions = targetFields.map((field) => ({
        label: getFieldLabel(field),
        value: field.key,
      }));
      const fieldMappings: CreateRelatedFieldMapping[] = Array.isArray(config.field_mappings)
        ? config.field_mappings
        : [];

      return (
        <div className="space-y-2">
          <div className="space-y-1">
            <div className="text-xs text-gray-500">ماژول رکورد جدید</div>
            <Select
              {...commonSelectProps}
              value={config.target_module_id}
              disabled={disabled}
              options={moduleOptions}
              onChange={(nextVal) => {
                updateActionConfig(action.id, {
                  target_module_id: nextVal,
                  field_mappings: [],
                });
              }}
              placeholder="انتخاب ماژول"
            />
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-2 space-y-2">
            {targetModuleId === 'billboard_status_changes' ? (
              <Alert
                type="info"
                showIcon
                message="برای ثبت خودکار تغییر وضعیت، «تابلو» و «وضعیت مقصد» را نگاشت کنید. این تغییر بلافاصله اعمال و با عنوان خودکار در سوابق ثبت می‌شود؛ تاریخ شروع و پایان فقط برای «در حال اکران» الزامی‌اند."
              />
            ) : null}
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">فیلدهای رکورد جدید</div>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                disabled={disabled || !targetModuleId}
                onClick={() =>
                  updateActionConfig(action.id, {
                    field_mappings: [
                      ...fieldMappings,
                      { id: createWorkflowId(), field: '', mode: 'static', value: '' },
                    ],
                  })
                }
              >
                افزودن فیلد
              </Button>
            </div>

            {fieldMappings.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="فیلدی تنظیم نشده است" />
            ) : (
              fieldMappings.map((mapping) => {
                const targetField = targetFields.find((f) => f.key === mapping.field);
                return (
                  <div
                    key={mapping.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start rounded-lg border border-gray-100 dark:border-gray-800 p-2"
                  >
                    <div className="md:col-span-4">
                      <div className="mb-1 text-xs text-gray-500">فیلد مقصد</div>
                      <Select
                        {...commonSelectProps}
                        value={mapping.field}
                        disabled={disabled || !targetModuleId}
                        options={targetWritableOptions}
                        onChange={(nextVal) => {
                          const selectedField = targetFields.find((field) => field.key === String(nextVal || '').trim());
                          updateActionConfig(action.id, {
                            field_mappings: fieldMappings.map((item) =>
                              item.id === mapping.id
                                ? { ...item, field: nextVal, field_type: selectedField?.type || '', value: '', source_field: '', date_criterion: 'manual', mode: 'static' }
                                : item
                            ),
                          });
                        }}
                        placeholder="فیلد مقصد"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <div className="mb-1 text-xs text-gray-500">نوع مقدار</div>
                      <Select
                        {...commonSelectProps}
                        value={mapping.mode}
                        disabled={disabled || !mapping.field}
                        options={[
                          { label: 'مقدار ثابت', value: 'static' },
                          { label: 'از فیلد رکورد جاری', value: 'from_source' },
                          { label: 'از فیلد رکورد مرتبط', value: 'from_related' },
                          ...(canFieldUseFormula(targetField) ? [{ label: 'محاسبه با فرمول', value: 'formula' }] : []),
                        ]}
                        onChange={(nextVal) =>
                          updateActionConfig(action.id, {
                            field_mappings: fieldMappings.map((item) =>
                              item.id === mapping.id
                                ? { ...item, mode: nextVal, value: '', source_field: '' }
                                : item
                            ),
                          })
                        }
                        placeholder="نوع"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <div className="mb-1 text-xs text-gray-500">مقدار</div>
                      {mapping.mode === 'from_source' || mapping.mode === 'from_related' ? (
                        <Select
                          {...commonSelectProps}
                          value={mapping.source_field}
                          disabled={disabled}
                          options={getCompatibleSourceFieldOptions(
                            targetField,
                            mapping.mode === 'from_related' ? 'related' : 'source',
                          )}
                          onChange={(nextVal) => {
                            const sourceField = (mapping.mode === 'from_related' ? relatedVariableFields : sourceVariableFields)
                              .find((field) => field.key === String(nextVal || '').trim());
                            updateActionConfig(action.id, {
                              field_mappings: fieldMappings.map((item) =>
                                item.id === mapping.id ? { ...item, source_field: nextVal, source_field_type: sourceField?.type || '' } : item
                              ),
                            });
                          }}
                          placeholder={mapping.mode === 'from_related' ? 'فیلد رکورد مرتبط' : 'فیلد رکورد جاری'}
                        />
                      ) : mapping.mode === 'formula' ? (
                        <Button
                          size="small"
                          icon={<SnippetsOutlined />}
                          disabled={disabled}
                          onClick={() =>
                            setFormulaModalTarget({
                              mode: 'mapping',
                              actionId: action.id,
                              mappingId: mapping.id,
                              fieldKey: mapping.field,
                            })
                          }
                        >
                          {mapping.formula_name || 'تعریف فرمول'}
                        </Button>
                      ) : (
                        renderTypedValueInput(
                          targetField,
                          mapping.value,
                          (nextVal) => updateActionConfig(action.id, {
                              field_mappings: fieldMappings.map((item) =>
                                item.id === mapping.id ? { ...item, value: nextVal } : item
                              ),
                            }),
                          String(mapping.date_criterion || 'manual') as any,
                          (date_criterion) => updateActionConfig(action.id, {
                            field_mappings: fieldMappings.map((item) =>
                              item.id === mapping.id ? { ...item, date_criterion } : item
                            ),
                          }),
                        )
                      )}
                    </div>
                    <div className="flex justify-end md:col-span-1">
                      <Button
                        type="text"
                        danger
                        size="small"
                        icon={<DeleteOutlined />}
                        disabled={disabled}
                        onClick={() =>
                          updateActionConfig(action.id, {
                            field_mappings: fieldMappings.filter((item) => item.id !== mapping.id),
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    if (actionType === 'create_related_record') {
      const targetModuleId = String(config.target_module_id || '').trim();
      const sourceModuleId = String(
        config.source_module_id
        || defaultCreateRelatedSourceModuleId
      );
      const allowedTargetModuleOptions = getRelatedTargetModuleOptions(sourceModuleId);
      const targetModule = targetModuleId ? MODULES[targetModuleId] : undefined;
      const targetFields = (targetModule?.fields || []).filter(
        (field) => !!field?.key && field?.nature !== 'system'
      );
      const relationFields = getCreateRelatedRecordRelationFieldOptions(
        targetModuleId,
        sourceModuleId,
        processRelatedTargetModuleIds,
      );
      const targetWritableOptions = targetFields.map((field) => ({
        label: getFieldLabel(field),
        value: field.key,
      }));
      const fieldMappings = ensureRequiredMappings(
        targetModuleId,
        String(config.relation_field_key || ''),
        getRelatedFieldMappings(action)
      );
      const requiredFieldKeys = new Set(
        getRequiredTargetFields(targetModuleId, String(config.relation_field_key || '')).map(
          (field) => field.key
        )
      );

      return (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div className="space-y-1">
              <div className="text-xs text-gray-500">ماژول رکورد مرجع</div>
              <Select
                {...commonSelectProps}
                value={config.source_module_id || sourceModuleId}
                disabled={disabled}
                options={createRelatedSourceModuleOptions}
                onChange={(nextVal) => {
                  const nextSourceModuleId = String(nextVal || '');
                  const nextTargetModuleOptions = getRelatedTargetModuleOptions(nextSourceModuleId);
                  const nextTargetModuleId = nextTargetModuleOptions.some((option) => option.value === targetModuleId)
                    ? targetModuleId
                    : '';
                  const defaultRelationField = getDefaultCreateRelatedRecordRelationFieldKey(
                    nextTargetModuleId,
                    nextSourceModuleId,
                    processRelatedTargetModuleIds,
                  );
                  updateActionConfig(action.id, {
                    source_module_id: nextSourceModuleId,
                    target_module_id: nextTargetModuleId,
                    relation_field_key: defaultRelationField,
                    field_mappings: ensureRequiredMappings(
                      nextTargetModuleId,
                      defaultRelationField,
                      nextTargetModuleId ? getRelatedFieldMappings(action) : []
                    ),
                  });
                }}
                placeholder="ماژول رکورد مرجع"
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-gray-500">ماژول رکورد جدید</div>
              <Select
                {...commonSelectProps}
                value={config.target_module_id}
                disabled={disabled}
                options={allowedTargetModuleOptions}
                onChange={(nextVal) => {
                  const nextTargetModuleId = String(nextVal || '').trim();
                  const defaultRelationField = getDefaultCreateRelatedRecordRelationFieldKey(
                    nextTargetModuleId,
                    sourceModuleId,
                    processRelatedTargetModuleIds,
                  );
                  updateActionConfig(action.id, {
                    source_module_id: sourceModuleId,
                    target_module_id: nextVal,
                    relation_field_key: defaultRelationField,
                    field_mappings: ensureRequiredMappings(
                      nextTargetModuleId,
                      defaultRelationField,
                      []
                    ),
                  });
                }}
                placeholder="ماژول رکورد جدید"
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-gray-500">فیلد ارتباط با رکورد مرجع</div>
              <Select
                {...commonSelectProps}
                value={config.relation_field_key}
                disabled={disabled || !targetModuleId || isCreateRelatedRecordTaskTarget(targetModuleId)}
                options={relationFields}
                onChange={(nextVal) => {
                  const nextRelationFieldKey = String(nextVal || '');
                  updateActionConfig(action.id, {
                    relation_field_key: nextVal,
                    field_mappings: ensureRequiredMappings(
                      targetModuleId,
                      nextRelationFieldKey,
                      getRelatedFieldMappings(action)
                    ),
                  });
                }}
                placeholder="فیلد ارتباط با رکورد مرجع"
              />
            </div>
          </div>

          {canUseSaasActions && targetModuleId === 'invoices' && ['saas_orgs', 'saas_demo_requests'].includes(sourceModuleId)
            ? <SaasWorkflowInvoiceItems disabled={disabled} items={Array.isArray(config.saas_invoice_items) ? config.saas_invoice_items : []}
                onChange={(items) => updateActionConfig(action.id, { saas_invoice_items: items })} /> : null}
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-2 space-y-2">
            {targetModuleId === 'billboard_status_changes' ? (
              <Alert
                type="info"
                showIcon
                message="این اقدام درخواست تغییر وضعیت را از روی تابلوی مرتبط ایجاد می‌کند. تاریخ شروع و پایان فقط برای وضعیت «در حال اکران» الزامی‌اند."
              />
            ) : null}
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">فیلدهای رکورد جدید</div>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                disabled={disabled || !targetModuleId}
                onClick={() =>
                  updateRelatedFieldMappings(action.id, (current) => [
                    ...current,
                    {
                      id: createWorkflowId(),
                      field: '',
                      mode: 'static',
                      value: '',
                    },
                  ])
                }
              >
                افزودن فیلد
              </Button>
            </div>

            {fieldMappings.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="فیلدی انتخاب نشده است" />
            ) : (
              fieldMappings.map((mapping) => {
                const targetField = targetFields.find((field) => field.key === mapping.field);
                const isRequiredField = requiredFieldKeys.has(mapping.field);
                return (
                  <div
                    key={mapping.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start rounded-lg border border-gray-100 dark:border-gray-800 p-2"
                  >
                    <div className="md:col-span-5">
                      <div className="mb-1 text-xs text-gray-500">فیلد مقصد</div>
                      <Select
                        {...commonSelectProps}
                        value={mapping.field}
                        disabled={disabled || !targetModuleId}
                        options={targetWritableOptions}
                        onChange={(nextVal) => {
                          const selectedField = targetFields.find((field) => field.key === String(nextVal || '').trim());
                          updateRelatedFieldMappings(action.id, (current) =>
                            current.map((item) =>
                              item.id === mapping.id
                                ? {
                                    ...item,
                                    field: nextVal,
                                    field_type: selectedField?.type || '',
                                    value: '',
                                    source_field: '',
                                    date_criterion: 'manual',
                                    mode: 'static',
                                    formula_name: '',
                                    formula_expression_text: '',
                                    formula_expression_config: null,
                                  }
                                : item
                            )
                          );
                        }}
                        placeholder="فیلد مقصد"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <div className="mb-1 text-xs text-gray-500">نوع مقدار</div>
                      <Select
                        {...commonSelectProps}
                        value={mapping.mode}
                        disabled={disabled || !mapping.field}
                        options={[
                          { label: 'مقدار ثابت', value: 'static' },
                          { label: 'از فیلد رکورد جاری', value: 'from_source' },
                          { label: 'از فیلد رکورد مرتبط', value: 'from_related' },
                          ...(canFieldUseFormula(targetField) ? [{ label: 'محاسبه با فرمول', value: 'formula' }] : []),
                        ]}
                        onChange={(nextVal) =>
                          updateRelatedFieldMappings(action.id, (current) =>
                            current.map((item) =>
                              item.id === mapping.id
                                ? {
                                    ...item,
                                    mode: nextVal,
                                    value: '',
                                    source_field: '',
                                    formula_name: '',
                                    formula_expression_text: '',
                                    formula_expression_config: null,
                                  }
                                : item
                            )
                          )
                        }
                        placeholder="نوع مقدار"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <div className="mb-1 text-xs text-gray-500">
                        {mapping.mode === 'from_related'
                          ? 'فیلد رکورد مرتبط'
                          : mapping.mode === 'from_source'
                            ? 'فیلد رکورد جاری'
                            : mapping.mode === 'formula'
                              ? 'فرمول محاسبه'
                            : 'مقدار فیلد'}
                      </div>
                      {mapping.mode === 'from_source' || mapping.mode === 'from_related' ? (
                        <Select
                          {...commonSelectProps}
                          value={mapping.source_field}
                          disabled={disabled || !mapping.field}
                          options={getCompatibleSourceFieldOptions(
                            targetField,
                            mapping.mode === 'from_related' ? 'related' : 'source',
                          )}
                          onChange={(nextVal) => {
                            const sourceField = (mapping.mode === 'from_related' ? relatedVariableFields : sourceVariableFields)
                              .find((field) => field.key === String(nextVal || '').trim());
                            updateRelatedFieldMappings(action.id, (current) =>
                              current.map((item) =>
                                item.id === mapping.id ? { ...item, source_field: nextVal, source_field_type: sourceField?.type || '' } : item
                              )
                            );
                          }}
                          placeholder={mapping.mode === 'from_related' ? 'فیلد از رکورد مرتبط' : 'فیلد از رکورد جاری'}
                        />
                      ) : mapping.mode === 'formula' ? (
                        <div className="space-y-2">
                          <Button
                            block
                            disabled={disabled || !canFieldUseFormula(targetField)}
                            onClick={() => setFormulaModalTarget({
                              mode: 'mapping',
                              actionId: action.id,
                              mappingId: mapping.id,
                              fieldKey: String(mapping.field || ''),
                            })}
                          >
                            {String(mapping?.formula_expression_text || '').trim() ? 'ویرایش فرمول' : 'ساخت فرمول'}
                          </Button>
                          <div className="rounded-md border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500 dark:border-gray-700">
                            {String(mapping?.formula_expression_text || '').trim() || 'هنوز فرمولی ثبت نشده است.'}
                          </div>
                        </div>
                      ) : (
                        renderTypedValueInput(
                          targetField,
                          mapping.value,
                          (nextVal) => updateRelatedFieldMappings(action.id, (current) =>
                            current.map((item) =>
                              item.id === mapping.id ? { ...item, value: nextVal } : item
                            )
                          ),
                          String(mapping.date_criterion || 'manual') as any,
                          (date_criterion) => updateRelatedFieldMappings(action.id, (current) =>
                            current.map((item) => item.id === mapping.id ? { ...item, date_criterion } : item)
                          ),
                        )
                      )}
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <Button
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        disabled={disabled || isRequiredField}
                        title={isRequiredField ? 'فیلد اجباری' : undefined}
                        onClick={() =>
                          updateRelatedFieldMappings(action.id, (current) =>
                            current.filter((item) => item.id !== mapping.id)
                          )
                        }
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    if (actionType === 'publish_story') {
      return (
        <div className="space-y-3">
          <div className="rounded-lg border border-[rgba(var(--brand-200-rgb),0.65)] bg-[rgba(var(--brand-50-rgb),0.45)] p-2 text-xs text-gray-700 dark:border-[rgba(var(--brand-300-rgb),0.18)] dark:bg-white/5 dark:text-gray-300">
            این استوری همیشه با هویت «سیستم» منتشر می‌شود و برای آواتار آن از لوگوی سازمان استفاده خواهد شد.
          </div>

          {/* نوع اسلاید */}
          <div className="space-y-1">
            <div className="text-xs text-gray-500">نوع اسلاید</div>
            <Select
              {...commonSelectProps}
              value={config.slide_type || 'gradient'}
              disabled={disabled}
              options={[
                { label: 'گرادینت رنگی', value: 'gradient' },
              ]}
              onChange={(v) => updateActionConfig(action.id, { slide_type: v })}
            />
          </div>

          {/* انتخاب گرادینت */}
          <div className="space-y-1">
            <div className="text-xs text-gray-500">گرادینت پس‌زمینه</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {STORY_GRADIENT_PRESET_LIST.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  title={g.label}
                  onClick={() => !disabled && updateActionConfig(action.id, { gradient_key: g.key })}
                  style={{
                    width: 28, height: 28, borderRadius: 6,
                    background: g.gradient, cursor: disabled ? 'not-allowed' : 'pointer',
                    border: config.gradient_key === g.key ? '2px solid #3730A3' : '2px solid transparent',
                    padding: 0,
                    transition: 'border 0.15s',
                  }}
                />
              ))}
            </div>
          </div>

          {/* قالب متن */}
          <div className="space-y-1">
            <div className="text-xs text-gray-500">متن استوری (می‌توانید از متغیرهایی مثل {'{{field_name}}'} استفاده کنید)</div>
            <Input
              disabled={disabled}
              value={config.text_template || ''}
              onChange={(e) => updateActionConfig(action.id, { text_template: e.target.value })}
              placeholder="متن استوری..."
              style={{ direction: 'rtl' }}
            />
          </div>

          <div className="space-y-1">
            <div className="text-xs text-gray-500">منشن کاربران</div>
            <AdaptiveIdentityPicker
              mode="multiple"
              scopes={['user']}
              valueMode="raw"
              value={Array.isArray(config.mention_user_ids) ? config.mention_user_ids : []}
              disabled={disabled}
              onChange={(nextVal) => updateActionConfig(action.id, { mention_user_ids: Array.isArray(nextVal) ? nextVal : [] })}
              placeholder="@ انتخاب کاربران برای منشن"
            />
          </div>

          {/* مدت انقضا */}
          <div className="space-y-1">
            <div className="text-xs text-gray-500">انقضا (ساعت، خالی = بدون انقضا)</div>
            <InputNumber
              disabled={disabled}
              min={1}
              max={8760}
              value={config.expires_hours ?? null}
              onChange={(v) => updateActionConfig(action.id, { expires_hours: v })}
              placeholder="مثلاً ۲۴"
              style={{ width: '100%' }}
            />
          </div>

          {/* مخاطبان */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">نمایش برای همه اعضا:</span>
            <Switch
              disabled={disabled}
              checked={config.is_org_wide !== false}
              onChange={(v) => updateActionConfig(action.id, { is_org_wide: v })}
              size="small"
            />
          </div>

          {config.is_org_wide === false && (
            <div className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-white/10">
              <div className="space-y-1">
                <div className="text-xs text-gray-500">کاربران مجاز</div>
                <AdaptiveIdentityPicker
                  mode="multiple"
                  scopes={['user']}
                  valueMode="raw"
                  value={Array.isArray(config.viewer_user_ids) ? config.viewer_user_ids : []}
                  disabled={disabled}
                  onChange={(nextVal) => updateActionConfig(action.id, { viewer_user_ids: Array.isArray(nextVal) ? nextVal : [] })}
                  placeholder="انتخاب کاربران مجاز"
                />
              </div>

              <div className="space-y-1">
                <div className="text-xs text-gray-500">نقش‌های مجاز</div>
                <AdaptiveIdentityPicker
                  mode="multiple"
                  scopes={['role']}
                  valueMode="raw"
                  value={Array.isArray(config.viewer_role_ids) ? config.viewer_role_ids : []}
                  disabled={disabled}
                  onChange={(nextVal) => updateActionConfig(action.id, { viewer_role_ids: Array.isArray(nextVal) ? nextVal : [] })}
                  placeholder="انتخاب نقش‌های مجاز"
                />
              </div>
            </div>
          )}

          {/* اطلاع‌رسانی پیامکی */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">اطلاع‌رسانی پیامکی:</span>
            <Switch
              disabled={disabled}
              checked={!!config.notify_sms}
              onChange={(v) => updateActionConfig(action.id, { notify_sms: v })}
              size="small"
            />
          </div>

          {config.notify_sms && (
            <div className="space-y-1 border border-gray-200 rounded-lg p-2">
              <div className="text-xs text-gray-500">متن پیامک</div>
              <Input
                disabled={disabled}
                value={config.sms_template || ''}
                onChange={(e) => updateActionConfig(action.id, { sms_template: e.target.value })}
                placeholder="متن پیامک اطلاع‌رسانی..."
                style={{ direction: 'rtl' }}
              />
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-3">
      {renderedActions.length === 0 ? (
        <Empty description="اقدامی ثبت نشده است" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        renderedActions.map((action) => {
          const actionIndex = safeValue.findIndex((item) => item.id === action.id);
          const visual = getActionVisual(action.type);
          const isMuted = isActionDisabled(action);
          const issues = getWorkflowActionValidationIssues(action);
          const errorPolicy = getActionErrorPolicy(action);
          return (
          <div
            key={action.id}
            className={`rounded-2xl border bg-white p-3.5 shadow-sm transition space-y-2.5 dark:bg-[#1e1e1e] ${
              isMuted
                ? 'border-dashed border-gray-300 opacity-60 dark:border-gray-700'
                : issues.length > 0
                  ? 'border-rose-300/90 dark:border-rose-800/70'
                  : 'border-gray-200/90 dark:border-gray-700/80'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 pb-2 dark:border-gray-700/60">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-base"
                style={{ background: `${visual.accentColor}1d`, color: visual.accentColor }}
              >
                {visual.icon}
              </span>
              <div className="min-w-0 flex-1 flex items-center gap-2">
                <Tag
                  className="!m-0 !hidden !rounded-full !text-[10px] sm:!inline-flex"
                  style={{
                    background: `${visual.accentColor}14`,
                    color: visual.accentColor,
                    borderColor: `${visual.accentColor}40`,
                  }}
                >
                  {visual.categoryLabel}
                </Tag>
                <div className="min-w-0 flex-1">
                  <Select
                    {...commonSelectProps}
                    value={action.type}
                    disabled={disabled}
                    options={effectiveActionTypeOptions}
                    onChange={(nextType: WorkflowActionType) =>
                      updateAction(action.id, {
                        type: nextType,
                        config: getDefaultActionConfig(nextType),
                      })
                    }
                    className="w-full"
                  />
                </div>
                {issues.length > 0 ? (
                  <Tooltip title={issues.join(' · ')}>
                    <ExclamationCircleFilled className="shrink-0 text-base text-rose-500" />
                  </Tooltip>
                ) : null}
              </div>
              {!hideReorderControls ? (
                <Space size={2}>
                  <Tooltip title={isMuted ? 'فعال‌سازی مجدد' : 'رد کردن موقت (Mute)'}>
                    <Button
                      type="text"
                      size="small"
                      icon={isMuted ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                      disabled={disabled}
                      onClick={() => updateActionConfig(action.id, { disabled: !isMuted })}
                    />
                  </Tooltip>
                  <Tooltip title="تکثیر">
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      disabled={disabled}
                      onClick={() => duplicateAction(action.id)}
                    />
                  </Tooltip>
                  <Button
                    type="text"
                    size="small"
                    icon={<ArrowUpOutlined />}
                    disabled={disabled || actionIndex <= 0}
                    onClick={() => moveAction(actionIndex, -1)}
                  />
                  <Button
                    type="text"
                    size="small"
                    icon={<ArrowDownOutlined />}
                    disabled={disabled || actionIndex === safeValue.length - 1}
                    onClick={() => moveAction(actionIndex, 1)}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    disabled={disabled}
                    onClick={() => removeAction(action.id)}
                  />
                </Space>
              ) : null}
            </div>
            <Input
              size="small"
              value={String((action.config as any)?.node_title ?? (action.config as any)?.label ?? '')}
              disabled={disabled}
              onChange={(event) => updateActionConfig(action.id, { node_title: event.target.value, label: event.target.value })}
              placeholder="عنوان دلخواه این نود (در نمای دیاگرام و کلاسیک نمایش داده می‌شود)"
              className="!rounded-lg"
            />
            {renderActionFields(action)}
            <Collapse
              ghost
              size="small"
              className="!border-t !border-dashed !border-gray-200/80 dark:!border-gray-700/60"
              items={[{
                key: 'error_policy',
                label: (
                  <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                    رفتار هنگام خطا:{' '}
                    <strong className="text-gray-700 dark:text-gray-200">
                      {errorPolicy.mode === 'retry'
                        ? `تلاش مجدد (${errorPolicy.retries} بار)`
                        : errorPolicy.mode === 'continue'
                          ? 'رد شدن و ادامه مسیر'
                          : 'توقف مسیر'}
                    </strong>
                  </span>
                ),
                children: (
                  <div className="grid grid-cols-1 gap-2 pt-1 md:grid-cols-3">
                    <Select
                      size="small"
                      value={errorPolicy.mode}
                      disabled={disabled}
                      options={[
                        { label: 'توقف مسیر', value: 'stop' },
                        { label: 'رد شدن و ادامه', value: 'continue' },
                        { label: 'تلاش مجدد', value: 'retry' },
                      ]}
                      onChange={(mode) => updateActionConfig(action.id, {
                        error_policy: { ...errorPolicy, mode },
                      })}
                    />
                    {errorPolicy.mode === 'retry' ? (
                      <Select
                        size="small"
                        value={errorPolicy.retries}
                        disabled={disabled}
                        options={[
                          { label: '۱ بار تلاش مجدد', value: 1 },
                          { label: '۲ بار تلاش مجدد', value: 2 },
                          { label: '۳ بار تلاش مجدد', value: 3 },
                        ]}
                        onChange={(retries) => updateActionConfig(action.id, {
                          error_policy: { ...errorPolicy, retries },
                        })}
                      />
                    ) : <div />}
                    <div className="flex items-center justify-between text-[11px] text-gray-600 dark:text-gray-300">
                      <span>اعلان خطا به مدیر</span>
                      <Switch
                        size="small"
                        checked={errorPolicy.notify_on_error}
                        disabled={disabled}
                        onChange={(checked) => updateActionConfig(action.id, {
                          error_policy: { ...errorPolicy, notify_on_error: checked },
                        })}
                      />
                    </div>
                  </div>
                ),
              }]}
            />
            {customerClubReminderTiming ? (() => {
              const timing = action.config?.customer_club_reminder_timing || {};
              const direction = timing.direction === 'before' ? 'before' : 'after';
              const reference = String(timing.reference || 'credit_added');
              return (
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-dashed border-gray-300 p-2 md:grid-cols-[auto_minmax(120px,1fr)_minmax(120px,1fr)_minmax(180px,1fr)] md:items-end dark:border-gray-600">
                  <div className="text-xs font-medium text-gray-600 dark:text-gray-300">تعیین زمان یادآوری:</div>
                  <InputNumber
                    className="w-full persian-number"
                    min={0}
                    precision={0}
                    disabled={disabled}
                    value={Number.isFinite(Number(timing.value)) ? Number(timing.value) : 0}
                    onChange={(value) => updateActionConfig(action.id, { customer_club_reminder_timing: { ...timing, value: Math.max(0, Number(value || 0)), unit: timing.unit === 'hour' ? 'hour' : 'day', direction, reference } })}
                  />
                  <Select
                    value={timing.unit === 'hour' ? 'hour' : 'day'}
                    disabled={disabled}
                    options={[{ label: 'روز', value: 'day' }, { label: 'ساعت', value: 'hour' }]}
                    onChange={(unit) => updateActionConfig(action.id, { customer_club_reminder_timing: { ...timing, value: Math.max(0, Number(timing.value || 0)), unit, direction, reference } })}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={direction}
                      disabled={disabled}
                      options={[{ label: 'قبل از', value: 'before' }, { label: 'بعد از', value: 'after' }]}
                      onChange={(nextDirection) => updateActionConfig(action.id, { customer_club_reminder_timing: { ...timing, value: Math.max(0, Number(timing.value || 0)), unit: timing.unit === 'hour' ? 'hour' : 'day', direction: nextDirection, reference: nextDirection === 'before' && reference === 'credit_added' ? 'plan_expiry' : reference } })}
                    />
                    <Select
                      value={reference}
                      disabled={disabled}
                      options={[
                        { label: 'ثبت اعتبار', value: 'credit_added', disabled: direction === 'before' },
                        { label: 'انقضای طرح', value: 'plan_expiry' },
                        { label: 'انقضای اعتبار', value: 'credit_expiry' },
                        { label: 'انقضای تخفیف', value: 'discount_expiry' },
                      ]}
                      onChange={(nextReference) => updateActionConfig(action.id, { customer_club_reminder_timing: { ...timing, value: Math.max(0, Number(timing.value || 0)), unit: timing.unit === 'hour' ? 'hour' : 'day', direction, reference: nextReference } })}
                    />
                  </div>
                </div>
              );
            })() : null}
          </div>
          );
        })
      )}
      {!hideAddButton ? (
        <Button
          type="dashed"
          icon={<PlusOutlined />}
          onClick={() => setPaletteOpen(true)}
          disabled={disabled}
          className="!rounded-xl !border-[rgba(var(--brand-400-rgb),0.8)] !text-[rgba(var(--brand-700-rgb),1)]"
        >
          افزودن اقدام یا شرط
        </Button>
      ) : null}
      <WorkflowNodePalette
        open={paletteOpen}
        mode="inline"
        onClose={() => setPaletteOpen(false)}
        allowedTypes={effectiveActionTypeOptions}
        onSelect={addActionByType}
        zIndex={overlayZIndexBase + 50}
      />
      {templateModalTarget ? (
        <MessageComposerModal
          open
          mode="template"
          moduleId={currentModuleId || null}
          readyTextScope="workflow_automation"
          templateOnlyTitle={templateModalTarget.title}
          templateVariableOptions={templateVariableOptions}
          zIndex={templateModalZIndex}
          onCancel={() => setTemplateModalTarget(null)}
          onApplyTemplate={(value) => {
            appendTemplateTextToActionField(templateModalTarget.actionId, templateModalTarget.fieldKey, value);
            setTemplateModalTarget(null);
          }}
          onInsertVariable={(token) => {
            appendTemplateTextToActionField(templateModalTarget.actionId, templateModalTarget.fieldKey, token);
          }}
        />
      ) : null}
      {formulaModalTarget ? (
        <FormulaEditorModal
          open
          inlineMode
          defaultScope="workflow"
          defaultContextType="generic"
          defaultOutputType="number"
          variableOptions={formulaVariableOptions}
          inlineInitialName={
            formulaModalTarget.mode === 'action'
              ? String(safeValue.find((item) => item.id === formulaModalTarget.actionId)?.config?.formula_name || '').trim()
              : String(
                  getRelatedFieldMappings(
                    safeValue.find((item) => item.id === formulaModalTarget.actionId) || { id: '', type: 'create_related_record', config: {} } as WorkflowAction
                  ).find((item) => item.id === formulaModalTarget.mappingId)?.formula_name || ''
                ).trim()
          }
          inlineInitialExpressionText={
            formulaModalTarget.mode === 'action'
              ? String(safeValue.find((item) => item.id === formulaModalTarget.actionId)?.config?.formula_expression_text || '').trim()
              : String(
                  getRelatedFieldMappings(
                    safeValue.find((item) => item.id === formulaModalTarget.actionId) || { id: '', type: 'create_related_record', config: {} } as WorkflowAction
                  ).find((item) => item.id === formulaModalTarget.mappingId)?.formula_expression_text || ''
                ).trim()
          }
          onCancel={() => setFormulaModalTarget(null)}
          onInlineSaved={(formula) => {
            if (formulaModalTarget.mode === 'action') {
              updateActionConfig(formulaModalTarget.actionId, {
                formula_name: formula.name,
                formula_expression_text: formula.expressionText,
                formula_expression_config: formula.expressionConfig,
              });
            } else {
              updateRelatedFieldMappings(formulaModalTarget.actionId, (current) =>
                current.map((item) =>
                  item.id === formulaModalTarget.mappingId
                    ? {
                        ...item,
                        formula_name: formula.name,
                        formula_expression_text: formula.expressionText,
                        formula_expression_config: formula.expressionConfig,
                      }
                    : item
                )
              );
            }
            setFormulaModalTarget(null);
          }}
        />
      ) : null}
    </div>
  );
};

export default WorkflowActionsBuilder;
