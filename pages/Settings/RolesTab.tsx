import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  Checkbox,
  Button,
  Input,
  Empty,
  Divider,
  Switch,
  Collapse,
  Radio,
  Select,
  Badge,
  Modal,
} from 'antd';
import {
  SaveOutlined,
  LockOutlined,
  TeamOutlined,
  FilterOutlined,
  CaretDownOutlined,
  CopyOutlined,
  ExportOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import {
  buildDefaultPermissions,
  clearCurrentUserRoleContextCache,
  collectModulePermissionFields,
  mergePermissionsWithDefaults,
  SETTINGS_PERMISSION_KEY,
  DASHBOARD_PERMISSION_KEY,
  SETTINGS_TAB_PERMISSIONS,
  CONNECTION_SECTION_PERMISSIONS,
  PRINT_SIGNATURE_PERMISSION_FIELDS,
  DASHBOARD_WIDGET_PERMISSIONS,
  WORKFLOWS_PERMISSION_KEY,
  WORKFLOWS_PERMISSION_FIELDS,
  GOALS_PERMISSION_KEY,
  GOALS_PERMISSION_FIELDS,
  FILES_PERMISSION_KEY,
  FILES_PERMISSION_FIELDS,
  ACCOUNTING_PERMISSION_KEY,
  ACCOUNTING_PERMISSION_FIELDS,
  REPORTS_PERMISSION_KEY,
  REPORTS_PERMISSION_FIELDS,
  COMMUNICATIONS_PERMISSION_KEY,
  COMMUNICATIONS_GLOBAL_PERMISSION_FIELDS,
  BOT_GROUP_ACCESS_PERMISSION_KEY,
  CUSTOMER_CLUB_PERMISSION_KEY,
  CUSTOMER_CLUB_PERMISSION_FIELDS,
  STORIES_PERMISSION_KEY,
  STORIES_PERMISSION_FIELDS,
  SAAS_ADMIN_PERMISSION_KEY,
  SAAS_ADMIN_PERMISSION_FIELDS,
  SUPPORT_TICKETS_PERMISSION_KEY,
  SUPPORT_TICKETS_PERMISSION_FIELDS,
  SITE_BUILDER_PERMISSION_KEY,
  SITE_BUILDER_PERMISSION_FIELDS,
  AI_AGENTS_PERMISSION_KEY,
  AI_AGENTS_STAFF_BOT_PERMISSION_KEY,
  getAiAgentPermissionFieldKey,
  type AiAgentPermissionAction,
  isSaasAdminModuleId,
  MOBILE_FOOTER_PERMISSION_KEY,
  DASHBOARD_QUICK_ACCESS_DEFAULT_MODULES,
  PREFERRED_ROLE_MODULE_SLOT_KEYS,
  hasViewConditionGroupConditions,
  normalizeViewConditionGroup,
  type PermissionMap,
  type RecordScope,
  type ViewConditionGroup,
} from '../../utils/permissions';
import { AI_AGENT_CATALOG, getAiAgentPlanFeatureKey, type AgentKey } from '../../utils/aiAgentCatalog';
import { AiAgentAvatar } from '../../components/ai/AiAgentIcon';
import { fetchSessionBootstrap } from '../../utils/sessionCache';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { MODULE_SETTINGS_APPLIED_EVENT } from '../../utils/moduleSettingsRuntime';
import { FieldNature } from '../../types';
import {
  buildStandardSelectPopupRootStyle,
  KALAM_SELECT_FIELD_CLASSNAME,
  mergeClassNames,
  resolveSelectPopupContainer,
} from '../../utils/popupContainer';
import WorkflowConditionsGroup from '../../components/workflows/WorkflowConditionsGroup';
import ChannelPermissionsMatrix from '../../components/settings/ChannelPermissionsMatrix';
import { syncLegacyFieldsFromChannelPolicy } from '../../utils/channelPermissions';
import { loadWorkflowConditionEditorOptions } from '../../utils/workflowConditionOptions';
import { getWorkflowConditionFields } from '../../utils/workflowHelpers';
import { getDefaultWorkflowOperator, getWorkflowOperatorOptions } from '../../utils/filterUtils';
import { WORKFLOW_ASSIGNEE_FIELD_KEY } from '../../utils/workflowTypes';
import { OrgChart } from './OrgChart';
import { useRoleDragDrop } from './useRoleDragDrop';
import {
  DEFAULT_ROLE_ICON_KEY,
  ROLE_ICON_OPTIONS,
  normalizeRoleIconKey,
  renderRoleIcon,
  type RoleIconKey,
} from '../../utils/roleIconCatalog';
import { clearIdentityDirectoryCache } from '../../utils/identityDirectory';
import { clearReferenceDataCache } from '../../utils/referenceData';
import { isCmsModuleId } from '../../utils/cmsModules';
import FieldPermissionTable from '../../components/settings/FieldPermissionTable';
import { canModuleAction, normalizePermissionSearch, type PermissionAction } from '../../utils/fieldAccess';
import { usePermissionAvailability } from '../../hooks/usePermissionAvailability';
import { isPermissionFieldAvailable, isPermissionSectionAvailable } from '../../utils/permissionAvailability';
import { getFieldLabelFa } from '../../utils/fieldLabel';
import { useSearchParams } from 'react-router-dom';
import PermissionSectionList from '../../components/settings/PermissionSectionList';

const CURRENT_USER_OPTION_VALUE = '__current_user__';
const CURRENT_ROLE_OPTION_VALUE = '__current_role__';
const SPECIAL_ASSIGNEE_OPTIONS = [
  { label: 'کاربر در حال مشاهده', value: CURRENT_USER_OPTION_VALUE },
  { label: 'نقش در حال مشاهده', value: CURRENT_ROLE_OPTION_VALUE },
];

type ModuleConditionOptions = {
  dynamicOptions: Record<string, Array<{ label: string; value: string }>>;
  relationOptions: Record<string, Array<{ label: string; value: string }>>;
  loading: boolean;
  loaded: boolean;
};

const { Panel } = Collapse;
const SETTINGS_PAGE_FIELD_PERMISSIONS = SETTINGS_TAB_PERMISSIONS.filter((item) => item.key !== 'ai_knowledge');
const SETTINGS_TOOL_FIELD_PERMISSIONS = SETTINGS_TAB_PERMISSIONS.filter((item) => item.key === 'ai_knowledge');
const SETTINGS_PRINT_FIELD_PERMISSIONS = [...PRINT_SIGNATURE_PERMISSION_FIELDS];

type PermissionFieldItem = {
  key: string;
  label: string;
  readonly?: boolean;
  group: 'custom' | 'standard' | 'system' | 'structure' | 'action';
};

const FIELD_GROUP_ORDER: PermissionFieldItem['group'][] = ['custom', 'standard', 'system', 'structure', 'action'];
const FIELD_GROUP_LABELS: Record<PermissionFieldItem['group'], string> = {
  custom: 'فیلدهای سفارشی سازمان',
  standard: 'فیلدهای اصلی',
  system: 'فیلدهای سیستمی',
  structure: 'بخش‌ها و جدول‌ها',
  action: 'دکمه‌ها و عملیات',
};

const isRoleTreeColumnMissingError = (error: any) => {
  const text = String(error?.message || error?.details || error || '').toLowerCase();
  return text.includes('parent_id') || text.includes('sort_order');
};

const isRoleIconColumnMissingError = (error: any) => {
  const text = String(error?.message || error?.details || error || '').toLowerCase();
  return text.includes('icon_key');
};

const RolesTab: React.FC = () => {
  const { message, modal } = App.useApp();
  const permissionsPanelRef = useRef<HTMLDivElement>(null);

  // ─── State ────────────────────────────────────────────────────────────────
  const [roles, setRoles] = useState<any[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<PermissionMap>({});
  const [selectedRoleTitle, setSelectedRoleTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentOrgId, setCurrentOrgId] = useState<string | null>(null);
  const { availability, error: availabilityError } = usePermissionAvailability(currentOrgId);
  const [moduleSearch, setModuleSearch] = useState('');
  const [searchParams] = useSearchParams();
  const [isSaasAdminOrg, setIsSaasAdminOrg] = useState(false);
  const [supportsRoleTreeSchema, setSupportsRoleTreeSchema] = useState<boolean | null>(null);
  const [supportsRoleIconSchema, setSupportsRoleIconSchema] = useState<boolean | null>(null);
  const [selectedRoleIconKey, setSelectedRoleIconKey] = useState<RoleIconKey>(DEFAULT_ROLE_ICON_KEY);
  const [roleIconPickerOpen, setRoleIconPickerOpen] = useState(false);
  const [copyFromOpen, setCopyFromOpen] = useState(false);
  const [copyFromRoleId, setCopyFromRoleId] = useState<string | null>(null);
  const [copyToOpen, setCopyToOpen] = useState(false);
  const [copyToRoleIds, setCopyToRoleIds] = useState<string[]>([]);
  const [copyCommsFromOpen, setCopyCommsFromOpen] = useState(false);
  const [copyCommsFromRoleId, setCopyCommsFromRoleId] = useState<string | null>(null);
  const [copyCommsToOpen, setCopyCommsToOpen] = useState(false);
  const [copyCommsToRoleIds, setCopyCommsToRoleIds] = useState<string[]>([]);
  const [copyBusy, setCopyBusy] = useState(false);
  const [permissionSchemaVersion, setPermissionSchemaVersion] = useState(0);
  const [fieldSearchByModule, setFieldSearchByModule] = useState<Record<string, string>>({});
  const [conditionEditorOpen, setConditionEditorOpen] = useState<Record<string, boolean>>({});
  const [moduleConditionOptions, setModuleConditionOptions] = useState<Record<string, ModuleConditionOptions>>({});
  const conditionOptionsLoadingRef = useRef<Set<string>>(new Set());

  // ─── Derived ──────────────────────────────────────────────────────────────
  const defaultPermissions = useMemo(() => buildDefaultPermissions(MODULES), [permissionSchemaVersion]);
  const mobileFooterModuleOptions = useMemo(
    () =>
      Object.values(MODULES)
        .filter((module) => !isSaasAdminModuleId(module.id) && !isCmsModuleId(module.id) && availability?.modules[module.id] === true)
        .map((module) => ({
          label: module.titles.faSingular || module.titles.fa,
          value: module.id,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'fa')),
    [availability]
  );

  const selectedRole = useMemo(
    () => roles.find((role) => String(role?.id || '') === String(selectedRoleId || '')) || null,
    [roles, selectedRoleId]
  );

  const mobileFooterFields = useMemo(() => {
    const merged = mergePermissionsWithDefaults(permissions, defaultPermissions);
    return merged[MOBILE_FOOTER_PERMISSION_KEY]?.fields || {};
  }, [defaultPermissions, permissions]);

  // ─── Effects ──────────────────────────────────────────────────────────────
  useEffect(() => { void loadCurrentUser(); }, []);
  useEffect(() => { fetchRoles(); }, [currentOrgId]);
  useEffect(() => { void refreshSaasAdminOrgFlag(); }, [currentOrgId]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handle = () => setPermissionSchemaVersion((v) => v + 1);
    window.addEventListener(MODULE_SETTINGS_APPLIED_EVENT, handle as EventListener);
    return () => window.removeEventListener(MODULE_SETTINGS_APPLIED_EVENT, handle as EventListener);
  }, []);

  useEffect(() => {
    if (!selectedRoleId) return;
    const role = roles.find((r) => r.id === selectedRoleId);
    setPermissions(mergePermissionsWithDefaults(role?.permissions || {}, defaultPermissions));
    setSelectedRoleTitle(String(role?.title || ''));
    setSelectedRoleIconKey(normalizeRoleIconKey(role?.icon_key));
  }, [selectedRoleId, roles, defaultPermissions]);

  // ─── Data helpers ──────────────────────────────────────────────────────────
  const getRoleDisplayTitle = (role: any) =>
    String(role?.title || role?.name || '').trim() || 'بدون عنوان';

  const sortRoles = (items: any[]) =>
    [...items].sort(
      (a, b) =>
        Number(a?.sort_order || 0) - Number(b?.sort_order || 0) ||
        new Date(String(a?.created_at || 0)).getTime() -
          new Date(String(b?.created_at || 0)).getTime()
    );

  const syncExpandedParents = (items: any[]) => {
    const parentKeys = items
      .map((role: any) => String(role?.parent_id || '').trim())
      .filter(Boolean);
    setExpandedKeys((prev) => Array.from(new Set([...(prev || []), ...parentKeys])));
  };

  const loadCurrentUser = async () => {
    const snapshot = await fetchSessionBootstrap(supabase, { force: true });
    setCurrentOrgId(snapshot.orgId || null);
  };

  const refreshSaasAdminOrgFlag = async () => {
    const orgId = String(currentOrgId || '').trim();
    if (!orgId) {
      setIsSaasAdminOrg(false);
      return;
    }

    const { data, error } = await supabase
      .from('org_roles')
      .select('permissions')
      .eq('org_id', orgId)
      .limit(200);

    if (error || !Array.isArray(data)) {
      setIsSaasAdminOrg(false);
      return;
    }

    setIsSaasAdminOrg(data.some((role: any) => {
      const saasAdminPermissions = role?.permissions?.[SAAS_ADMIN_PERMISSION_KEY] || {};
      return saasAdminPermissions.view === true
        || saasAdminPermissions.edit === true
        || Object.values(saasAdminPermissions.fields || {}).some((value) => value === true);
    }));
  };

  const fetchRoles = async () => {
    if (!currentOrgId) { setRoles([]); return; }

    const runQuery = async (tree: boolean, withIcon: boolean) =>
      tree
        ? supabase
            .from('org_roles')
            .select(`id, org_id, title, permissions, created_at, parent_id, sort_order, is_system${withIcon ? ', icon_key' : ''}`)
            .eq('org_id', currentOrgId)
            .order('created_at')
        : supabase
            .from('org_roles')
            .select(`id, org_id, title, permissions, created_at, is_system${withIcon ? ', icon_key' : ''}`)
            .eq('org_id', currentOrgId)
            .order('created_at');

    const preferTree = supportsRoleTreeSchema !== false;
    const preferIcon = supportsRoleIconSchema !== false;
    const primary = await runQuery(preferTree, preferIcon);
    let data = primary.data;
    let error = primary.error;

    if (error && preferIcon && isRoleIconColumnMissingError(error)) {
      setSupportsRoleIconSchema(false);
      const withoutIcon = await runQuery(preferTree, false);
      data = withoutIcon.data;
      error = withoutIcon.error;
    } else if (!error && preferIcon) {
      setSupportsRoleIconSchema(true);
    }

    if (error && isRoleTreeColumnMissingError(error) && preferTree) {
      setSupportsRoleTreeSchema(false);
      const fallback = await runQuery(false, supportsRoleIconSchema !== false);
      data = (fallback.data || []).map((r: any) => ({ ...r, parent_id: null, sort_order: 0 }));
      error = fallback.error;
    } else if (!error && preferTree) {
      setSupportsRoleTreeSchema(true);
    } else if (!error && !preferTree) {
      data = (data || []).map((r: any) => ({ ...r, parent_id: null, sort_order: 0 }));
    }

    if (error) {
      console.error('RolesTab.fetchRoles error:', error);
      message.error('خطا در بارگذاری لیست نقش‌ها');
      setRoles([]);
      return;
    }

    const roleMap = new Map<string, any>();
    (data || []).forEach((role: any) => {
      const id = String(role?.id || '');
      if (id) roleMap.set(id, role);
    });

    const [{ data: profileRows }, { data: inviteRows }] = await Promise.all([
      supabase.from('profiles').select('role_id').eq('org_id', currentOrgId).not('role_id', 'is', null),
      supabase.from('phone_signup_invites').select('role_id').eq('org_id', currentOrgId).not('role_id', 'is', null),
    ]);

    const assignedIds = Array.from(
      new Set(
        [...(profileRows || []), ...(inviteRows || [])]
          .map((r: any) => String(r?.role_id || '').trim())
          .filter(Boolean)
      )
    ).filter((id) => !roleMap.has(id));

    if (assignedIds.length > 0) {
      const q = supportsRoleTreeSchema === false
        ? await supabase.from('org_roles').select('id, org_id, title, permissions, created_at, is_system').in('id', assignedIds)
        : await supabase.from('org_roles').select('id, org_id, title, permissions, created_at, parent_id, sort_order, is_system').in('id', assignedIds);
      let ar = q.data;
      if (q.error && isRoleTreeColumnMissingError(q.error)) {
        setSupportsRoleTreeSchema(false);
        const fb = await supabase.from('org_roles').select('id, org_id, title, permissions, created_at, is_system').in('id', assignedIds);
        ar = (fb.data || []).map((r: any) => ({ ...r, parent_id: null, sort_order: 0 }));
      } else if (!q.error && supportsRoleTreeSchema === false) {
        ar = (ar || []).map((r: any) => ({ ...r, parent_id: null, sort_order: 0 }));
      }
      (ar || []).forEach((role: any) => {
        const id = String(role?.id || '');
        if (id) roleMap.set(id, role);
      });
    }

    const merged = sortRoles(Array.from(roleMap.values()));
    setRoles(merged);
    syncExpandedParents(merged);
  };

  const getSortedSiblings = (parentId?: string | null, excludeRoleId?: string | null) =>
    sortRoles(
      roles
        .filter((r) => String(r?.parent_id || '') === String(parentId || ''))
        .filter((r) => !excludeRoleId || String(r?.id || '') !== String(excludeRoleId))
    );

  const updateRoleTreeLocally = (roleId: string, updates: { parent_id?: string | null; sort_order?: number }) => {
    setRoles((prev) => {
      const next = sortRoles(prev.map((r) => (String(r?.id || '') === roleId ? { ...r, ...updates } : r)));
      syncExpandedParents(next);
      return next;
    });
  };

  // ─── CRUD ─────────────────────────────────────────────────────────────────
  const handleAddRole = async (parentRoleId: string | null, roleName: string) => {
    const name = roleName.trim();
    if (!name) return;
    if (!currentOrgId) { message.error('سازمان جاری قابل تشخیص نیست'); return; }

    const normalizedParentId = parentRoleId || null;
    const siblingSortOrders = roles
      .filter((r) => String(r?.parent_id || '') === String(normalizedParentId || ''))
      .map((r) => Number(r?.sort_order || 0));
    const nextSort = siblingSortOrders.length > 0 ? Math.max(...siblingSortOrders) + 1 : 0;

    const primary = await supabase.from('org_roles').insert([{
      title: name,
      permissions: defaultPermissions,
      org_id: currentOrgId,
      parent_id: normalizedParentId,
      sort_order: nextSort,
    }]);
    let err = primary.error;
    if (err && isRoleTreeColumnMissingError(err)) {
      const fb = await supabase.from('org_roles').insert([{
        title: name,
        permissions: defaultPermissions,
        org_id: currentOrgId,
      }]);
      err = fb.error;
    }
    if (!err) {
      message.success(normalizedParentId ? 'زیرجایگاه اضافه شد' : 'جایگاه اضافه شد');
      fetchRoles();
    }
  };

  const handleDeleteRole = (id: string) => {
    const role = roles.find((r) => String(r?.id) === id);
    const title = getRoleDisplayTitle(role);
    modal.confirm({
      title: 'حذف جایگاه',
      content: `جایگاه «${title}» حذف شود؟`,
      okButtonProps: { danger: true },
      okText: 'حذف',
      cancelText: 'انصراف',
      onOk: async () => {
        const { error } = await supabase.from('org_roles').delete().eq('id', id);
        if (!error) {
          message.success('حذف شد');
          if (selectedRoleId === id) setSelectedRoleId(null);
          fetchRoles();
        } else {
          message.error('خطا: ممکن است کاربرانی به این نقش متصل باشند.');
        }
      },
    });
  };

  const handleUpdateRoleTitle = async () => {
    if (!selectedRoleId) return;
    const nextTitle = String(selectedRoleTitle || '').trim();
    if (!nextTitle) { message.error('عنوان نقش نمی‌تواند خالی باشد'); return; }
    let result = await supabase
      .from('org_roles')
      .update({ title: nextTitle, icon_key: selectedRoleIconKey })
      .eq('id', selectedRoleId);
    if (result.error && isRoleIconColumnMissingError(result.error)) {
      setSupportsRoleIconSchema(false);
      result = await supabase.from('org_roles').update({ title: nextTitle }).eq('id', selectedRoleId);
    }
    if (result.error) { message.error(toFaErrorMessage(result.error, 'بروزرسانی مشخصات نقش ناموفق بود.')); return; }
    message.success('مشخصات نقش بروزرسانی شد');
    setRoles((prev) => prev.map((r) => (r.id === selectedRoleId ? { ...r, title: nextTitle, icon_key: selectedRoleIconKey } : r)));
    clearReferenceDataCache();
    clearIdentityDirectoryCache(currentOrgId);
  };

  // ─── Edit + scroll ─────────────────────────────────────────────────────────
  const handleEditClick = (roleId: string) => {
    setSelectedRoleId(roleId);
    setTimeout(() => {
      permissionsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  // ─── Permissions ──────────────────────────────────────────────────────────
  const handlePermissionChange = (
    moduleId: string,
    type: 'view' | 'create' | 'edit' | 'delete' | 'field' | 'field_value' | 'scope',
    fieldKey?: string,
    checked?: boolean | string
  ) => {
    setPermissions((prev) => {
      const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
      if (!merged[moduleId]) merged[moduleId] = { view: true, edit: true, delete: true, fields: {} };
      const next = { ...merged };
      const target = { ...(next[moduleId] || {}), fields: { ...(next[moduleId]?.fields || {}) } };
      if (type === 'field' && fieldKey) {
        target.fields![fieldKey] = checked !== false;
      } else if (type === 'field_value' && fieldKey) {
        target.fields![fieldKey] = checked;
      } else if (type === 'scope') {
        target.record_scope = String(checked || 'all') as RecordScope;
      } else {
        (target as any)[type] = checked !== false;
        if ((type === 'create' || type === 'edit') && checked) target.view = true;
        if (type === 'delete' && checked) target.view = true;
        if (type === 'view' && !checked && !target.record_scope) target.record_scope = 'own';
      }
      next[moduleId] = target;
      return next;
    });
  };

  const handleFieldActionChange = (moduleId: string, key: string, action: PermissionAction, checked: boolean) => {
    setPermissions((previous) => {
      const current = mergePermissionsWithDefaults(previous, defaultPermissions);
      const permission = current[moduleId] || {};
      return { ...current, [moduleId]: {
        ...permission,
        fields: { ...permission.fields, ...(action === 'view' ? { [key]: checked } : {}) },
        field_actions: { ...permission.field_actions, [key]: { ...permission.field_actions?.[key], [action]: checked } },
      } };
    });
  };

  const handleAiAgentPermissionToggle = (
    agentKey: AgentKey,
    action: AiAgentPermissionAction,
    checked: boolean,
  ) => {
    setPermissions((prev) => {
      const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
      const current = merged[AI_AGENTS_PERMISSION_KEY] || { view: true, edit: false, delete: false, fields: {} };
      const nextFields: Record<string, any> = { ...(current.fields || {}) };
      const fieldKey = getAiAgentPermissionFieldKey(agentKey, action);
      nextFields[fieldKey] = checked;

      if (action === 'view' && !checked) {
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'chat')] = false;
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'toggle')] = false;
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'edit')] = false;
      }
      if ((action === 'chat' || action === 'toggle' || action === 'edit') && checked) {
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'view')] = true;
      }
      if (action === 'edit' && checked) {
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'toggle')] = true;
      }
      if (action === 'toggle' && !checked) {
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'edit')] = false;
      }

      const anyAgentVisible = AI_AGENT_CATALOG.some(
        (item) => nextFields[getAiAgentPermissionFieldKey(item.key, 'view')] !== false,
      );
      const anyAgentEditable = AI_AGENT_CATALOG.some(
        (item) => nextFields[getAiAgentPermissionFieldKey(item.key, 'edit')] === true,
      );

      return {
        ...merged,
        [AI_AGENTS_PERMISSION_KEY]: {
          ...current,
          view: anyAgentVisible ? current.view !== false : current.view,
          edit: anyAgentEditable ? current.edit === true : current.edit,
          fields: nextFields,
        },
      };
    });
  };

  const handleBulkAiAgentsToggle = (agentKeys: AgentKey[], enabled: boolean) => {
    setPermissions((prev) => {
      const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
      const current = merged[AI_AGENTS_PERMISSION_KEY] || { view: true, edit: false, delete: false, fields: {} };
      const nextFields: Record<string, any> = { ...(current.fields || {}) };
      agentKeys.forEach((agentKey) => {
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'view')] = enabled;
        nextFields[getAiAgentPermissionFieldKey(agentKey, 'chat')] = enabled;
        if (!enabled) {
          nextFields[getAiAgentPermissionFieldKey(agentKey, 'toggle')] = false;
          nextFields[getAiAgentPermissionFieldKey(agentKey, 'edit')] = false;
        }
      });
      return {
        ...merged,
        [AI_AGENTS_PERMISSION_KEY]: {
          ...current,
          view: enabled ? true : current.view,
          fields: nextFields,
        },
      };
    });
  };

  const handleViewConditionsChange = useCallback(
    (moduleId: string, group: ViewConditionGroup) => {
      const normalizedGroup = normalizeViewConditionGroup(group);
      setPermissions((prev) => {
        const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
        return {
          ...merged,
          [moduleId]: {
            ...(merged[moduleId] || {}),
            view_conditions: hasViewConditionGroupConditions(normalizedGroup) ? normalizedGroup : undefined,
          },
        };
      });
    },
    [defaultPermissions]
  );

  const loadConditionOptions = useCallback(
    async (moduleId: string) => {
      if (conditionOptionsLoadingRef.current.has(moduleId)) return;
      if (moduleConditionOptions[moduleId]?.loaded) return;
      conditionOptionsLoadingRef.current.add(moduleId);
      setModuleConditionOptions((prev) => ({
        ...prev,
        [moduleId]: { dynamicOptions: {}, relationOptions: {}, loading: true, loaded: false },
      }));
      try {
        const fields = getWorkflowConditionFields(moduleId);
        const result = await loadWorkflowConditionEditorOptions(moduleId, fields);
        const nextDynamic = { ...(result.dynamicOptions || {}) };
        for (const key of Object.keys(nextDynamic)) {
          if (key === WORKFLOW_ASSIGNEE_FIELD_KEY || key.includes(WORKFLOW_ASSIGNEE_FIELD_KEY)) {
            nextDynamic[key] = [...SPECIAL_ASSIGNEE_OPTIONS, ...(nextDynamic[key] || [])];
          }
        }
        setModuleConditionOptions((prev) => ({
          ...prev,
          [moduleId]: { dynamicOptions: nextDynamic, relationOptions: result.relationOptions || {}, loading: false, loaded: true },
        }));
      } catch {
        setModuleConditionOptions((prev) => ({
          ...prev,
          [moduleId]: { dynamicOptions: {}, relationOptions: {}, loading: false, loaded: true },
        }));
      } finally {
        conditionOptionsLoadingRef.current.delete(moduleId);
      }
    },
    [moduleConditionOptions]
  );

  const toggleConditionEditor = useCallback(
    (moduleId: string) => {
      setConditionEditorOpen((prev) => {
        const next = !prev[moduleId];
        if (next) void loadConditionOptions(moduleId);
        return { ...prev, [moduleId]: next };
      });
    },
    [loadConditionOptions]
  );

  const otherRoleOptions = useMemo(
    () =>
      roles
        .filter((role) => role?.id && role.id !== selectedRoleId)
        .map((role) => ({
          value: String(role.id),
          label: getRoleDisplayTitle(role),
        })),
    [roles, selectedRoleId],
  );

  const handleCopyPermissionsFrom = () => {
    if (!copyFromRoleId || !selectedRoleId) return;
    const sourceRole = roles.find((role) => String(role.id) === String(copyFromRoleId));
    if (!sourceRole) {
      message.warning('نقش مبدأ پیدا نشد.');
      return;
    }
    const cloned = JSON.parse(JSON.stringify(sourceRole.permissions || {}));
    const merged = mergePermissionsWithDefaults(cloned, defaultPermissions);
    setPermissions(merged);
    setCopyFromOpen(false);
    setCopyFromRoleId(null);
    message.success(`دسترسی‌ها از «${getRoleDisplayTitle(sourceRole)}» کپی شد؛ برای اعمال نهایی «ذخیره دسترسی‌ها» را بزنید.`);
  };

  const handleCopyPermissionsTo = async () => {
    if (!selectedRoleId || !currentOrgId || copyToRoleIds.length === 0) return;
    setCopyBusy(true);
    try {
      const normalized = mergePermissionsWithDefaults(
        JSON.parse(JSON.stringify(permissions || {})),
        defaultPermissions,
      );
      const targetIds = copyToRoleIds.filter((id) => id && id !== selectedRoleId);
      if (targetIds.length === 0) {
        message.warning('حداقل یک نقش مقصد انتخاب کنید.');
        return;
      }
      const { data, error } = await supabase
        .from('org_roles')
        .update({ permissions: normalized })
        .eq('org_id', currentOrgId)
        .in('id', targetIds)
        .select('id');
      if (error) throw error;
      const updatedIds = new Set((data || []).map((row: any) => String(row.id)));
      setRoles((prev) =>
        prev.map((role) => (updatedIds.has(String(role.id)) ? { ...role, permissions: normalized } : role)),
      );
      clearCurrentUserRoleContextCache();
      clearIdentityDirectoryCache();
      clearReferenceDataCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('erp:role-permissions-updated'));
      }
      message.success(`دسترسی‌ها به ${updatedIds.size.toLocaleString('fa-IR')} نقش کپی و ذخیره شد.`);
      setCopyToOpen(false);
      setCopyToRoleIds([]);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'کپی دسترسی‌ها ناموفق بود.'));
    } finally {
      setCopyBusy(false);
    }
  };

  const handleCopyCommsFrom = () => {
    if (!copyCommsFromRoleId || !selectedRoleId) return;
    const sourceRole = roles.find((role) => String(role.id) === String(copyCommsFromRoleId));
    if (!sourceRole) {
      message.warning('نقش مبدأ پیدا نشد.');
      return;
    }
    const sourceCommsRaw = sourceRole.permissions?.[COMMUNICATIONS_PERMISSION_KEY];
    const clonedComms = sourceCommsRaw ? JSON.parse(JSON.stringify(sourceCommsRaw)) : undefined;
    setPermissions((prev) => {
      const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
      return {
        ...merged,
        [COMMUNICATIONS_PERMISSION_KEY]: clonedComms ?? defaultPermissions[COMMUNICATIONS_PERMISSION_KEY],
      };
    });
    setCopyCommsFromOpen(false);
    setCopyCommsFromRoleId(null);
    message.success(`دسترسی‌های ارتباطات از «${getRoleDisplayTitle(sourceRole)}» کپی شد؛ برای اعمال نهایی «ذخیره دسترسی‌ها» را بزنید.`);
  };

  const handleCopyCommsTo = async () => {
    if (!selectedRoleId || !currentOrgId || copyCommsToRoleIds.length === 0) return;
    setCopyBusy(true);
    try {
      const normalized = mergePermissionsWithDefaults(
        JSON.parse(JSON.stringify(permissions || {})),
        defaultPermissions,
      );
      const commsSlice = JSON.parse(JSON.stringify(normalized[COMMUNICATIONS_PERMISSION_KEY] || {}));
      const targetIds = copyCommsToRoleIds.filter((id) => id && id !== selectedRoleId);
      if (targetIds.length === 0) {
        message.warning('حداقل یک نقش مقصد انتخاب کنید.');
        return;
      }
      const updatedMap = new Map<string, PermissionMap>();
      await Promise.all(
        targetIds.map(async (targetId) => {
          const targetRole = roles.find((role) => String(role.id) === String(targetId));
          const basePerms = mergePermissionsWithDefaults(
            JSON.parse(JSON.stringify(targetRole?.permissions || {})),
            defaultPermissions,
          );
          const nextPerms: PermissionMap = {
            ...basePerms,
            [COMMUNICATIONS_PERMISSION_KEY]: commsSlice,
          };
          const { data, error } = await supabase
            .from('org_roles')
            .update({ permissions: nextPerms })
            .eq('org_id', currentOrgId)
            .eq('id', targetId)
            .select('id')
            .maybeSingle();
          if (error) throw error;
          if (data?.id) updatedMap.set(String(data.id), nextPerms);
        }),
      );
      setRoles((prev) =>
        prev.map((role) => (updatedMap.has(String(role.id)) ? { ...role, permissions: updatedMap.get(String(role.id)) } : role)),
      );
      clearCurrentUserRoleContextCache();
      clearIdentityDirectoryCache();
      clearReferenceDataCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('erp:role-permissions-updated'));
      }
      message.success(`دسترسی‌های ارتباطات به ${updatedMap.size.toLocaleString('fa-IR')} نقش کپی و ذخیره شد.`);
      setCopyCommsToOpen(false);
      setCopyCommsToRoleIds([]);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'کپی دسترسی‌های ارتباطات ناموفق بود.'));
    } finally {
      setCopyBusy(false);
    }
  };

  const savePermissions = async () => {
    if (!selectedRoleId || !currentOrgId) return;
    setLoading(true);
    const normalized = mergePermissionsWithDefaults(permissions, defaultPermissions);
    const { data, error } = await supabase.from('org_roles').update({ permissions: normalized })
      .eq('org_id', currentOrgId).eq('id', selectedRoleId).select('id').maybeSingle();
    if (!error && data) {
      message.success('دسترسی‌ها بروزرسانی شد');
      setRoles((prev) => prev.map((r) => (r.id === selectedRoleId ? { ...r, permissions: normalized } : r)));
      setPermissions(normalized);
      clearCurrentUserRoleContextCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('erp:role-permissions-updated'));
      }
    } else {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ دسترسی‌ها تأیید نشد؛ مجوز مدیریت نقش را بررسی کنید.'));
    }
    setLoading(false);
  };

  const handleMobileFooterChange = (
    slotKey: (typeof PREFERRED_ROLE_MODULE_SLOT_KEYS)[number],
    moduleId: string
  ) => {
    setPermissions((prev) => {
      const merged = mergePermissionsWithDefaults(prev, defaultPermissions);
      const target = merged[MOBILE_FOOTER_PERMISSION_KEY] || { view: true, edit: true, delete: true, record_scope: 'all', fields: {} };
      return {
        ...merged,
        [MOBILE_FOOTER_PERMISSION_KEY]: { ...target, fields: { ...(target.fields || {}), [slotKey]: moduleId } },
      };
    });
  };

  const getMobileFooterOptions = (slotKey: (typeof PREFERRED_ROLE_MODULE_SLOT_KEYS)[number]) => {
    const selectedElsewhere = new Set(
      PREFERRED_ROLE_MODULE_SLOT_KEYS
        .filter((k) => k !== slotKey)
        .map((k) => String(mobileFooterFields[k] || '').trim())
        .filter(Boolean)
    );
    return [
      { label: 'بدون ماژول', value: '' },
      ...mobileFooterModuleOptions.map((opt) => ({ ...opt, disabled: selectedElsewhere.has(opt.value) })),
    ];
  };

  // ─── Field permissions helpers ─────────────────────────────────────────────
  const getModulePerms = (moduleId: string) => {
    const merged = mergePermissionsWithDefaults(permissions, defaultPermissions);
    return merged[moduleId] || { view: true, edit: true, delete: true, fields: {} };
  };

  const getPermissionFieldItems = (
    moduleId: string,
    fields: ReadonlyArray<{ key: string; label: string }>
  ): PermissionFieldItem[] => {
    const moduleDef = MODULES[moduleId];
    const items = new Map<string, PermissionFieldItem>();
    const fallbackLabelMap = new Map(fields.map((f) => [f.key, f.label]));

    const pushItem = (key: string, label: string | undefined, group: PermissionFieldItem['group']) => {
      const k = String(key || '').trim();
      if (!k) return;
      items.set(k, { key: k, label: String(label || fallbackLabelMap.get(k) || k).trim() || k, group });
    };

    (moduleDef?.fields || []).forEach((field: any) => {
      const nature = String(field?.nature || '').trim();
      const group: PermissionFieldItem['group'] = !nature ? 'custom' : nature === FieldNature.SYSTEM ? 'system' : 'standard';
      const key = String(field?.key || '');
      pushItem(key, getFieldLabelFa(field, { moduleId }), group);
      const item = items.get(key);
      if (item) item.readonly = field.readonly === true || nature === FieldNature.SYSTEM;
    });

    (moduleDef?.blocks || []).forEach((block: any) => {
      const blockId = String(block?.id || '').trim();
      const blockLabel = block?.titles?.fa || blockId;
      if (!blockId) return;
      pushItem(blockId, `بخش: ${blockLabel}`, 'structure');
      (block?.tableColumns || []).forEach((col: any) => {
        const colKey = String(col?.key || '').trim();
        if (!colKey) return;
        pushItem(colKey, col?.title || colKey, 'structure');
        pushItem(`${blockId}.${colKey}`, `${blockLabel}: ${col?.title || colKey}`, 'structure');
      });
    });

    (moduleDef?.actionButtons || []).forEach((action: any) => {
      const actionId = String(action?.id || '').trim();
      if (!actionId) return;
      pushItem(`__action_${actionId}`, `عملیات: ${action?.label || actionId}`, 'action');
    });

    fields.forEach((f) => {
      const k = String(f?.key || '').trim();
      if (!k || items.has(k)) return;
      const group = k.startsWith('__action_') || k === '__record_lock' || k === '__record_unlock'
        ? 'action'
        : (k.startsWith('__') || k.includes('.')) ? 'structure' : 'custom';
      pushItem(k, f.label, group);
    });

    return Array.from(items.values()).sort((a, b) => a.label.localeCompare(b.label, 'fa'));
  };

  const renderFieldSwitches = (
    moduleId: string,
    fields: ReadonlyArray<{ key: string; label: string }>,
    disabled: boolean
  ) => {
    const modPerms = getModulePerms(moduleId);
    const searchValue = normalizePermissionSearch(fieldSearchByModule[moduleId] || '');
    const groupedFields = FIELD_GROUP_ORDER.map((groupKey) => ({
      key: groupKey,
      label: FIELD_GROUP_LABELS[groupKey],
      items: getPermissionFieldItems(moduleId, fields).filter((f) => {
        if (f.group !== groupKey) return false;
        if (!isPermissionFieldAvailable(moduleId, f.key, availability)) return false;
        if (!searchValue) return true;
        return normalizePermissionSearch(`${f.label} ${f.key}`).includes(searchValue);
      }),
    })).filter((g) => g.items.length > 0);

    return (
      <div className="space-y-4">
        {(
          <Input
            allowClear aria-label="جستجوی فیلدها و بخش‌ها"
            value={fieldSearchByModule[moduleId] || ''}
            onChange={(e) => setFieldSearchByModule((prev) => ({ ...prev, [moduleId]: String(e.target.value || '') }))}
            placeholder="جستجوی فیلد یا بخش..."
            className="dark:bg-[#303030] dark:border-gray-700 dark:text-white"
          />
        )}
        {groupedFields.length === 0 && (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="فیلدی برای این جستجو پیدا نشد." />
        )}
        {groupedFields.map((group) => (
          <div key={`${moduleId}-${group.key}`} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500 dark:text-gray-400">{group.label}</span>
              <span className="text-[11px] text-gray-400 dark:text-gray-500">{group.items.length}</span>
            </div>
            {MODULES[moduleId] ? <FieldPermissionTable fields={group.items} permission={modPerms} disabled={disabled}
              onChange={(key, action, checked) => handleFieldActionChange(moduleId, key, action, checked)} /> : <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {group.items.map((field) => (
                <div key={field.key} className="flex items-center gap-2 text-sm bg-gray-50 dark:bg-white/5 p-2 rounded border border-transparent dark:border-gray-800">
                  <Switch
                    size="small"
                    checked={(moduleId === SUPPORT_TICKETS_PERMISSION_KEY && (field.key === 'view_all' || field.key === 'reply_all'))
                      || (moduleId === COMMUNICATIONS_PERMISSION_KEY && (field.key === 'remove_bot_direct' || field.key === 'block_bot_direct'))
                      ? modPerms.fields?.[field.key] === true
                      : modPerms.fields?.[field.key] !== false}
                    onChange={(checked) => handlePermissionChange(moduleId, 'field', field.key, checked)}
                    disabled={disabled}
                    className="bg-gray-300"
                  />
                  <span className="text-gray-600 dark:text-gray-400">{field.label}</span>
                </div>
              ))}
            </div>}
          </div>
        ))}
      </div>
    );
  };

  const renderRecordVisibilityControls = (
    moduleId: string,
    modPerms: any,
    disabled: boolean,
  ) => {
    const condOpen = conditionEditorOpen[moduleId] || false;
    const condOpts = moduleConditionOptions[moduleId];
    const existingConditions = normalizeViewConditionGroup(modPerms.view_conditions);
    const conditionsAll = existingConditions.conditions_all || [];
    const conditionsAny = existingConditions.conditions_any || [];
    const condCount = conditionsAll.length + conditionsAny.length;
    const condFields = getWorkflowConditionFields(moduleId);

    return (
      <>
        <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">نمایش رکوردها</Divider>
        <Radio.Group value={modPerms.record_scope || 'all'} onChange={(e) => handlePermissionChange(moduleId, 'scope', undefined, e.target.value)} className="mb-4 flex flex-col gap-2">
          <Radio value="all">مشاهده همه رکوردها</Radio>
          <Radio value="own">فقط رکوردهای مربوط به کاربر</Radio>
          <Radio value="team">رکوردهای مربوط به نقش (جایگاه)</Radio>
          <Radio value="subtree">رکوردهای افراد زیرمجموعه</Radio>
        </Radio.Group>

        <div className="mb-5">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-xl border border-dashed border-[rgba(var(--brand-300-rgb),0.6)] bg-[rgba(var(--brand-50-rgb),0.4)] px-3 py-2 text-sm text-[rgba(var(--brand-700-rgb),1)] transition hover:border-[rgba(var(--brand-500-rgb),0.7)] hover:bg-[rgba(var(--brand-50-rgb),0.7)] dark:border-[rgba(var(--brand-300-rgb),0.2)] dark:bg-white/5 dark:text-[rgba(var(--brand-200-rgb),1)] dark:hover:bg-white/10"
            onClick={() => toggleConditionEditor(moduleId)}
            disabled={disabled}
          >
            <FilterOutlined className="text-xs" />
            <span className="flex-1 text-right text-xs font-medium">شرط‌های پیشرفته</span>
            {condCount > 0 && !condOpen && <Badge count={condCount} size="small" color="rgb(var(--brand-500-rgb))" />}
            <CaretDownOutlined className={`text-xs transition-transform ${condOpen ? 'rotate-180' : ''}`} />
          </button>
          {condOpen && (
            <div className="mt-2 rounded-xl border border-[rgba(var(--brand-200-rgb),0.5)] bg-white/60 p-3 dark:border-[rgba(var(--brand-300-rgb),0.15)] dark:bg-white/5">
              <div className="mb-3"><span className="text-xs font-medium text-gray-500 dark:text-gray-400">رکوردهایی که این شرط‌ها را دارند قابل مشاهده می‌شوند</span></div>
              <div className="space-y-4">
                <div>
                  <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">حتماً همه این شرط‌ها برقرار باشند</div>
                  <WorkflowConditionsGroup
                    value={conditionsAll as any}
                    onChange={(next) => handleViewConditionsChange(moduleId, { ...existingConditions, conditions_all: next as any })}
                    fields={condFields}
                    dynamicOptions={condOpts?.dynamicOptions || {}}
                    relationOptions={condOpts?.relationOptions || {}}
                    getOperatorOptions={(field) => getWorkflowOperatorOptions(field).filter((opt) => ['eq','neq','contains','not_contains','in','not_in','is_null','not_null','is_true','is_false','gt','gte','lt','lte','after_date','before_date','multi_count_gt','multi_count_lt'].includes(String(opt.value || '')))}
                    getDefaultOperator={getDefaultWorkflowOperator}
                    overlayZIndexBase={2000}
                    disabled={disabled}
                  />
                </div>
                <div>
                  <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">کافی است یکی از این شرط‌ها برقرار باشد</div>
                  <WorkflowConditionsGroup
                    value={conditionsAny as any}
                    onChange={(next) => handleViewConditionsChange(moduleId, { ...existingConditions, conditions_any: next as any })}
                    fields={condFields}
                    dynamicOptions={condOpts?.dynamicOptions || {}}
                    relationOptions={condOpts?.relationOptions || {}}
                    getOperatorOptions={(field) => getWorkflowOperatorOptions(field).filter((opt) => ['eq','neq','contains','not_contains','in','not_in','is_null','not_null','is_true','is_false','gt','gte','lt','lte','after_date','before_date','multi_count_gt','multi_count_lt'].includes(String(opt.value || '')))}
                    getDefaultOperator={getDefaultWorkflowOperator}
                    overlayZIndexBase={2000}
                    disabled={disabled}
                  />
                </div>
              </div>
              {condCount === 0 && <div className="mt-2 text-xs text-gray-400 dark:text-gray-500">بدون شرط — همه رکوردها (با توجه به محدوده بالا) نمایش داده می‌شوند</div>}
            </div>
          )}
        </div>
      </>
    );
  };

  const renderModulePermissionPanel = (module: any) => {
    const modPerms = getModulePerms(module.id);
    const fields = collectModulePermissionFields(module);
    const disabled = modPerms.view === false;

    return (
      <Panel key={module.id} className="dark:border-gray-800" header={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full dark:text-gray-200">
          <span className="font-bold">{module.titles.fa}</span>
          <div className="flex flex-wrap gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
            <Checkbox className="dark:text-gray-400" checked={modPerms.view !== false} onChange={(e) => handlePermissionChange(module.id, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
            <Checkbox className="dark:text-gray-400" checked={canModuleAction(modPerms, 'create')} disabled={disabled} onChange={(e) => handlePermissionChange(module.id, 'create', undefined, e.target.checked)}>ایجاد</Checkbox>
            <Checkbox className="dark:text-gray-400" checked={modPerms.edit !== false} disabled={disabled} onChange={(e) => handlePermissionChange(module.id, 'edit', undefined, e.target.checked)}>ویرایش</Checkbox>
            <Checkbox className="dark:text-gray-400" checked={modPerms.delete !== false} disabled={disabled} onChange={(e) => handlePermissionChange(module.id, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
          </div>
        </div>
      }>
        <div className="pl-6 pt-2">
          {renderRecordVisibilityControls(module.id, modPerms, disabled)}
          {renderFieldSwitches(module.id, fields, disabled)}
        </div>
      </Panel>
    );
  };

  // ─── Drag-drop ─────────────────────────────────────────────────────────────
  const { activeId, overId, handleDragStart, handleDragOver, handleDragEnd, handleDragCancel } =
    useRoleDragDrop({
      roles,
      supportsRoleTreeSchema,
      updateRoleTreeLocally,
      getSortedSiblings,
      fetchRoles,
      messageApi: message,
    });

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-6">
      {/* ── Top: Org Chart ── */}
      <OrgChart
        roles={roles}
        selectedRoleId={selectedRoleId}
        expandedKeys={expandedKeys}
        supportsRoleTreeSchema={supportsRoleTreeSchema}
        activeId={activeId}
        overId={overId}
        onEditClick={handleEditClick}
        onDeleteRole={handleDeleteRole}
        onAddRole={handleAddRole}
        onSelectRole={setSelectedRoleId}
        onExpandChange={setExpandedKeys}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      />

      {/* ── Bottom: Permissions Panel ── */}
      <div
        ref={permissionsPanelRef}
        className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden"
      >
        {/* Sticky header */}
        {selectedRoleId && (
          <div
            className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-[#1a1a1a]"
            style={{ backdropFilter: 'blur(8px)' }}
          >
            <h3 className="text-base font-bold m-0 flex items-center gap-2 text-gray-800 dark:text-white">
              <LockOutlined style={{ color: 'rgb(var(--brand-500-rgb))' }} />
              ویرایش دسترسی‌های جایگاه:
              <span style={{ color: 'rgb(var(--brand-500-rgb))' }}>
                {getRoleDisplayTitle(selectedRole)}
              </span>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={<CopyOutlined />}
                disabled={otherRoleOptions.length === 0 || loading || copyBusy}
                onClick={() => {
                  setCopyFromRoleId(null);
                  setCopyFromOpen(true);
                }}
              >
                کپی از…
              </Button>
              <Button
                icon={<ExportOutlined />}
                disabled={otherRoleOptions.length === 0 || loading || copyBusy}
                onClick={() => {
                  setCopyToRoleIds([]);
                  setCopyToOpen(true);
                }}
              >
                کپی به…
              </Button>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                onClick={savePermissions}
                loading={loading}
                className="bg-green-600 border-none"
              >
                ذخیره دسترسی‌ها
              </Button>
            </div>
          </div>
        )}

        <div className="p-6">
          {selectedRoleId ? (
            <>
              {/* Role title editor */}
              <div className="mb-4 grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-2 items-end">
                <Input
                  value={selectedRoleTitle}
                  onChange={(e) => setSelectedRoleTitle(e.target.value)}
                  placeholder="عنوان نمایشی جایگاه (فارسی)"
                  className="dark:bg-[#303030] dark:border-gray-700 dark:text-white"
                />
                <Button
                  onClick={() => setRoleIconPickerOpen(true)}
                  icon={renderRoleIcon(selectedRoleIconKey)}
                  disabled={supportsRoleIconSchema === false}
                >
                  انتخاب آیکون
                </Button>
                <Button onClick={handleUpdateRoleTitle} icon={<SaveOutlined />}>ذخیره مشخصات</Button>
              </div>

              {/* Mobile footer module preferences */}
              <div className="mb-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-white/5 p-4">
                <div className="mb-1 text-sm font-bold text-gray-800 dark:text-gray-100">ماژول‌های پر استفاده و افزودن سریع این نقش</div>
                <div className="mb-4 text-xs text-gray-500 dark:text-gray-400">
                  سه ماژول اول در فوتر نسخه موبایل نمایش داده می‌شوند. تا ۸ ماژول برای افزودن سریع داشبورد قابل تعریف است.
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {PREFERRED_ROLE_MODULE_SLOT_KEYS.map((slotKey, index) => (
                    <div key={slotKey}>
                      <div className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                        {index < 3 ? `ماژول ${index + 1} فوتر موبایل` : index === 3 ? 'ماژول 4 داشبورد' : `افزودن سریع ${index + 1}`}
                      </div>
                      <Select
                        value={String(mobileFooterFields[slotKey] ?? DASHBOARD_QUICK_ACCESS_DEFAULT_MODULES[index] ?? '')}
                        options={getMobileFooterOptions(slotKey)}
                        placeholder="انتخاب ماژول"
                        className={mergeClassNames(KALAM_SELECT_FIELD_CLASSNAME, 'w-full')}
                        showSearch
                        optionFilterProp="label"
                        optionLabelProp="label"
                        allowClear={index >= 3}
                        getPopupContainer={resolveSelectPopupContainer}
                        styles={{ popup: { root: buildStandardSelectPopupRootStyle({ minWidth: 240 }) } }}
                        onChange={(value) => handleMobileFooterChange(slotKey, String(value || ''))}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Unified Communications & Messaging Permissions (top-level, single source of truth) */}
              {isPermissionSectionAvailable(COMMUNICATIONS_PERMISSION_KEY, availability) && (
                <div className="mb-6 rounded-2xl border border-gray-200 dark:border-white/10 bg-gray-50/70 dark:bg-[#141414] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-gray-800 dark:text-gray-100">
                        دسترسی واحد ارتباطات و پیام‌رسان‌ها
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        مرجع یگانهٔ تنظیم دسترسی پیامک‌های معمولی، تماس تلفنی، واتساپ، اینستاگرام، بات، ایمیل و گروه‌های داخلی در پیام‌رسانی و اعلان‌ها (بدون دسترسی موازی)
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <Button
                        size="small"
                        icon={<CopyOutlined />}
                        disabled={roles.length < 2}
                        onClick={() => {
                          setCopyCommsFromRoleId(null);
                          setCopyCommsFromOpen(true);
                        }}
                      >
                        کپی ارتباطات از نقش دیگر
                      </Button>
                      <Button
                        size="small"
                        icon={<ExportOutlined />}
                        disabled={roles.length < 2}
                        onClick={() => {
                          setCopyCommsToRoleIds([]);
                          setCopyCommsToOpen(true);
                        }}
                      >
                        کپی ارتباطات به نقش‌ها
                      </Button>
                      <Checkbox className="dark:text-gray-300" checked={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(COMMUNICATIONS_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-300" checked={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).edit !== false} disabled={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(COMMUNICATIONS_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش/ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-300" checked={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).delete !== false} disabled={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(COMMUNICATIONS_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                  <ChannelPermissionsMatrix
                    permissions={permissions}
                    disabled={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view === false}
                    onChangePolicy={(channel, nextPolicy, allPolicies) => {
                      setPermissions((prev) => {
                        const currentComm = (prev[COMMUNICATIONS_PERMISSION_KEY] || { view: true, edit: true, delete: false, fields: {} }) as Record<string, any>;
                        const currentPolicies = (currentComm.channel_policies && typeof currentComm.channel_policies === 'object')
                          ? currentComm.channel_policies
                          : {};
                        const syncedFields = syncLegacyFieldsFromChannelPolicy(currentComm.fields, channel, nextPolicy, allPolicies);
                        return {
                          ...prev,
                          [COMMUNICATIONS_PERMISSION_KEY]: {
                            ...currentComm,
                            fields: syncedFields,
                            channel_policies: {
                              ...currentPolicies,
                              [channel]: nextPolicy,
                            },
                          },
                        };
                      });
                    }}
                  />
                  <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 mt-5 border-gray-200 dark:border-gray-700">تنظیمات عمومی پیام‌رسانی</Divider>
                  {renderFieldSwitches(COMMUNICATIONS_PERMISSION_KEY, COMMUNICATIONS_GLOBAL_PERMISSION_FIELDS, getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view === false)}
                  <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 mt-5 border-gray-200 dark:border-gray-700">دسترسی به گروه‌های بات</Divider>
                  <Radio.Group
                    value={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).fields?.[BOT_GROUP_ACCESS_PERMISSION_KEY] === 'all' ? 'all' : 'inherited'}
                    onChange={(event) => handlePermissionChange(COMMUNICATIONS_PERMISSION_KEY, 'field_value', BOT_GROUP_ACCESS_PERMISSION_KEY, event.target.value)}
                    disabled={getModulePerms(COMMUNICATIONS_PERMISSION_KEY).view === false}
                    className="flex flex-col gap-2"
                  >
                    <Radio value="all">دسترسی به همه گروه‌ها</Radio>
                    <Radio value="inherited">ارث‌بری از تنظیمات دسترسی هر گروه بات</Radio>
                  </Radio.Group>
                </div>
              )}

              {/* Allowed AI Agents for this role (top-level section) */}
              {(isPermissionSectionAvailable(AI_AGENTS_PERMISSION_KEY, availability) || availability?.features?.ai_chat === true) && (() => {
                const planAgents = AI_AGENT_CATALOG.filter((agent) => availability?.features?.[getAiAgentPlanFeatureKey(agent.key)] === true);
                const visibleAgents = planAgents.length > 0 ? planAgents : AI_AGENT_CATALOG;
                const sectionViewEnabled = getModulePerms(AI_AGENTS_PERMISSION_KEY).view !== false;
                const sectionEditEnabled = getModulePerms(AI_AGENTS_PERMISSION_KEY).edit === true;
                const agentFields = getModulePerms(AI_AGENTS_PERMISSION_KEY).fields || {};
                return (
                  <div className="mb-6 rounded-2xl border border-gray-200 dark:border-white/10 bg-gray-50/70 dark:bg-[#141414] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-gray-800 dark:text-gray-100">
                          ایجنت‌های هوشمند مجاز برای این نقش
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-gray-400">
                          تعیین کنید کدام ایجنت‌های هوش مصنوعی برای کاربران این نقش باز و در دسترس باشند.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <Button
                          size="small"
                          disabled={!sectionViewEnabled || visibleAgents.length === 0}
                          onClick={() => handleBulkAiAgentsToggle(visibleAgents.map((a) => a.key), true)}
                        >
                          باز کردن همه
                        </Button>
                        <Button
                          size="small"
                          disabled={!sectionViewEnabled || visibleAgents.length === 0}
                          onClick={() => handleBulkAiAgentsToggle(visibleAgents.map((a) => a.key), false)}
                        >
                          بستن همه
                        </Button>
                        <Checkbox
                          className="dark:text-gray-300"
                          checked={sectionViewEnabled}
                          onChange={(e) => handlePermissionChange(AI_AGENTS_PERMISSION_KEY, 'view', undefined, e.target.checked)}
                        >
                          مشاهده بخش ایجنت‌ها
                        </Checkbox>
                        <Checkbox
                          className="dark:text-gray-300"
                          checked={sectionEditEnabled}
                          disabled={!sectionViewEnabled}
                          onChange={(e) => handlePermissionChange(AI_AGENTS_PERMISSION_KEY, 'edit', undefined, e.target.checked)}
                        >
                          مدیریت و تنظیمات کامل
                        </Checkbox>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {availability?.features.ai_staff_bot === true && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-800/40 px-3 py-2">
                          <div>
                            <div className="text-xs font-bold text-gray-800 dark:text-gray-200">دسترسی بات هوشمند همکار (تلگرام / بله / روبیکا)</div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400">
                              اجازه اتصال حساب همکار این نقش به بات پیام‌رسان سازمان و ارسال دستور در چت
                            </div>
                          </div>
                          <Switch
                            size="small"
                            disabled={!sectionViewEnabled}
                            checked={agentFields[AI_AGENTS_STAFF_BOT_PERMISSION_KEY] === true}
                            checkedChildren="مجاز"
                            unCheckedChildren="غیرمجاز"
                            onChange={(checked) => handlePermissionChange(AI_AGENTS_PERMISSION_KEY, 'field', AI_AGENTS_STAFF_BOT_PERMISSION_KEY, checked)}
                          />
                        </div>
                      )}

                      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white/70 dark:border-gray-700 dark:bg-gray-900/40">
                        <table className="w-full text-right text-xs">
                          <thead className="bg-gray-50 dark:bg-gray-800/70 text-gray-600 dark:text-gray-300">
                            <tr>
                              <th className="px-3 py-2 font-bold">ایجنت</th>
                              <th className="px-2 py-2 text-center font-bold">مجاز برای نقش</th>
                              <th className="px-2 py-2 text-center font-bold">گفتگو</th>
                              <th className="px-2 py-2 text-center font-bold">روشن/خاموش</th>
                              <th className="px-2 py-2 text-center font-bold">ویرایش و زمان‌بندی</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                            {visibleAgents.map((agent) => {
                              const canView = sectionViewEnabled && agentFields[getAiAgentPermissionFieldKey(agent.key, 'view')] !== false;
                              const canChat = canView && agentFields[getAiAgentPermissionFieldKey(agent.key, 'chat')] !== false;
                              const canToggle = canView && (sectionEditEnabled || agentFields[getAiAgentPermissionFieldKey(agent.key, 'toggle')] === true);
                              const canEdit = canView && (sectionEditEnabled || agentFields[getAiAgentPermissionFieldKey(agent.key, 'edit')] === true);
                              return (
                                <tr key={agent.key} className="bg-white dark:bg-gray-900/40">
                                  <td className="px-3 py-2">
                                    <div className="flex items-center gap-2">
                                      <AiAgentAvatar agentKey={agent.key} color={agent.badgeColor} size={24} />
                                      <div className="min-w-0">
                                        <div className="font-bold text-gray-800 dark:text-gray-100">{agent.titleFa}</div>
                                        <div className="text-[10.5px] text-gray-400 truncate max-w-[260px]">{agent.subtitleFa}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <Switch
                                      size="small"
                                      disabled={!sectionViewEnabled}
                                      checked={canView}
                                      checkedChildren="باز"
                                      unCheckedChildren="بسته"
                                      onChange={(checked) => handleAiAgentPermissionToggle(agent.key, 'view', checked)}
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <Checkbox
                                      disabled={!sectionViewEnabled || !canView}
                                      checked={canChat}
                                      onChange={(e) => handleAiAgentPermissionToggle(agent.key, 'chat', e.target.checked)}
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <Checkbox
                                      disabled={!sectionViewEnabled || !canView || sectionEditEnabled}
                                      checked={canToggle}
                                      onChange={(e) => handleAiAgentPermissionToggle(agent.key, 'toggle', e.target.checked)}
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <Checkbox
                                      disabled={!sectionViewEnabled || !canView || sectionEditEnabled}
                                      checked={canEdit}
                                      onChange={(e) => handleAiAgentPermissionToggle(agent.key, 'edit', e.target.checked)}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Module permissions */}
              <Input.Search allowClear value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)}
                aria-label="جستجوی ماژول‌ها و قابلیت‌ها" placeholder="جستجوی ماژول‌ها و قابلیت‌ها..." className="mb-4" />
              <PermissionSectionList search={moduleSearch} ready={!!availability} error={availabilityError}
                initialKey={searchParams.get('permission')}
                allowed={(key) => MODULES[key] ? (isSaasAdminModuleId(key) ? isSaasAdminOrg : availability?.modules[key] === true) : isPermissionSectionAvailable(key, availability)}>
                {Object.values(MODULES).filter((module) => (
                  !isSaasAdminModuleId(module.id) && !isCmsModuleId(module.id)
                  && module.id !== 'voip_call_reports' && module.id !== 'counterparty_bot_groups'
                  && availability?.modules[module.id] === true
                )).map(renderModulePermissionPanel)}

                <Panel key={SETTINGS_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">تنظیمات</span>
                    <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(SETTINGS_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(SETTINGS_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(SETTINGS_PERMISSION_KEY).edit !== false} disabled={getModulePerms(SETTINGS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(SETTINGS_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش/ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(SETTINGS_PERMISSION_KEY).delete !== false} disabled={getModulePerms(SETTINGS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(SETTINGS_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی تب های تنظیمات</Divider>
                    {renderFieldSwitches(SETTINGS_PERMISSION_KEY, SETTINGS_PAGE_FIELD_PERMISSIONS, getModulePerms(SETTINGS_PERMISSION_KEY).view === false)}
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 my-3 border-gray-200 dark:border-gray-700">دسترسی جزئی بخش‌های اتصالات</Divider>
                    {renderFieldSwitches(
                      SETTINGS_PERMISSION_KEY,
                      [...CONNECTION_SECTION_PERMISSIONS],
                      getModulePerms(SETTINGS_PERMISSION_KEY).view === false || getModulePerms(SETTINGS_PERMISSION_KEY).fields?.connections === false,
                    )}
                    {SETTINGS_TOOL_FIELD_PERMISSIONS.length > 0 && (
                      <>
                        <Divider orientation="left" className="text-xs text-gray-400 m-0 my-3 border-gray-200 dark:border-gray-700">دسترسی ابزارهای مدیریتی</Divider>
                        {renderFieldSwitches(SETTINGS_PERMISSION_KEY, SETTINGS_TOOL_FIELD_PERMISSIONS, getModulePerms(SETTINGS_PERMISSION_KEY).view === false)}
                      </>
                    )}
                    {SETTINGS_PRINT_FIELD_PERMISSIONS.length > 0 && (
                      <>
                        <Divider orientation="left" className="text-xs text-gray-400 m-0 my-3 border-gray-200 dark:border-gray-700">دسترسی‌های مهر و امضای چاپ</Divider>
                        {renderFieldSwitches(SETTINGS_PERMISSION_KEY, SETTINGS_PRINT_FIELD_PERMISSIONS, getModulePerms(SETTINGS_PERMISSION_KEY).view === false)}
                      </>
                    )}
                  </div>
                </Panel>

                <Panel key={DASHBOARD_PERMISSION_KEY} className="dark:border-gray-800" header={<div className="flex items-center justify-between w-full dark:text-gray-200"><span className="font-bold">داشبورد</span></div>}>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی ویجت‌های داشبورد</Divider>
                    {renderFieldSwitches(DASHBOARD_PERMISSION_KEY, DASHBOARD_WIDGET_PERMISSIONS, getModulePerms(DASHBOARD_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={WORKFLOWS_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">گردش کارها</span>
                    <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(WORKFLOWS_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(WORKFLOWS_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(WORKFLOWS_PERMISSION_KEY).edit !== false} disabled={getModulePerms(WORKFLOWS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(WORKFLOWS_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش/ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(WORKFLOWS_PERMISSION_KEY).delete !== false} disabled={getModulePerms(WORKFLOWS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(WORKFLOWS_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های گردش کار</Divider>
                    {renderFieldSwitches(WORKFLOWS_PERMISSION_KEY, WORKFLOWS_PERMISSION_FIELDS, getModulePerms(WORKFLOWS_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={GOALS_PERMISSION_KEY} className="dark:border-gray-800" header={<div className="flex items-center justify-between w-full dark:text-gray-200"><span className="font-bold">اهداف</span></div>}>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های اهداف</Divider>
                    {renderFieldSwitches(GOALS_PERMISSION_KEY, GOALS_PERMISSION_FIELDS, getModulePerms(GOALS_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={FILES_PERMISSION_KEY} className="dark:border-gray-800" header={<div className="flex items-center justify-between w-full dark:text-gray-200"><span className="font-bold">فایل‌ها</span></div>}>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های مدیریت فایل</Divider>
                    {renderFieldSwitches(FILES_PERMISSION_KEY, FILES_PERMISSION_FIELDS, getModulePerms(FILES_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={ACCOUNTING_PERMISSION_KEY} className="dark:border-gray-800" header={<div className="flex items-center justify-between w-full dark:text-gray-200"><span className="font-bold">حسابداری</span></div>}>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های حسابداری</Divider>
                    {renderFieldSwitches(ACCOUNTING_PERMISSION_KEY, ACCOUNTING_PERMISSION_FIELDS, getModulePerms(ACCOUNTING_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={REPORTS_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">گزارش‌ها</span>
                    <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(REPORTS_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(REPORTS_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(REPORTS_PERMISSION_KEY).create !== false} disabled={getModulePerms(REPORTS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(REPORTS_PERMISSION_KEY, 'create', undefined, e.target.checked)}>ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(REPORTS_PERMISSION_KEY).edit !== false} disabled={getModulePerms(REPORTS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(REPORTS_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(REPORTS_PERMISSION_KEY).delete !== false} disabled={getModulePerms(REPORTS_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(REPORTS_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های گزارش</Divider>
                    {renderFieldSwitches(REPORTS_PERMISSION_KEY, REPORTS_PERMISSION_FIELDS, getModulePerms(REPORTS_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key={CUSTOMER_CLUB_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">باشگاه مشتریان</span>
                    <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(CUSTOMER_CLUB_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).edit !== false} disabled={getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(CUSTOMER_CLUB_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش/ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).delete !== false} disabled={getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(CUSTOMER_CLUB_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های باشگاه مشتریان</Divider>
                    {renderFieldSwitches(CUSTOMER_CLUB_PERMISSION_KEY, CUSTOMER_CLUB_PERMISSION_FIELDS, getModulePerms(CUSTOMER_CLUB_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                {availability?.modules.voip_call_reports === true && renderModulePermissionPanel(MODULES.voip_call_reports)}

                <Panel key={STORIES_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">استوری سازمانی</span>
                    <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(STORIES_PERMISSION_KEY).view !== false} onChange={(e) => handlePermissionChange(STORIES_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(STORIES_PERMISSION_KEY).edit !== false} disabled={getModulePerms(STORIES_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(STORIES_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش/ایجاد</Checkbox>
                      <Checkbox className="dark:text-gray-400" checked={getModulePerms(STORIES_PERMISSION_KEY).delete !== false} disabled={getModulePerms(STORIES_PERMISSION_KEY).view === false} onChange={(e) => handlePermissionChange(STORIES_PERMISSION_KEY, 'delete', undefined, e.target.checked)}>حذف</Checkbox>
                    </div>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های انتشار و مدیریت</Divider>
                    {renderFieldSwitches(STORIES_PERMISSION_KEY, STORIES_PERMISSION_FIELDS, getModulePerms(STORIES_PERMISSION_KEY).view === false)}
                  </div>
                </Panel>

                <Panel key="__customer_portal_tickets" className="dark:border-gray-800" header="تیکت‌های پنل مشتریان">
                  <div className="flex flex-wrap gap-4">
                    <Checkbox checked={permissions?.__customer_portal_tickets?.view === true}
                      onChange={(event) => handlePermissionChange('__customer_portal_tickets', 'view', undefined, event.target.checked)}>مشاهدهٔ تیکت‌ها</Checkbox>
                    <Checkbox checked={permissions?.__customer_portal_tickets?.edit === true}
                      disabled={permissions?.__customer_portal_tickets?.view !== true}
                      onChange={(event) => handlePermissionChange('__customer_portal_tickets', 'edit', undefined, event.target.checked)}>پاسخ و بستن تیکت</Checkbox>
                  </div>
                </Panel>
                <Panel key={SITE_BUILDER_PERMISSION_KEY} className="dark:border-gray-800" header="سایت‌ساز و کارت ویزیت دیجیتال">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-4">
                      <Checkbox
                        checked={getModulePerms(SITE_BUILDER_PERMISSION_KEY).view !== false}
                        onChange={(event) => handlePermissionChange(SITE_BUILDER_PERMISSION_KEY, 'view', undefined, event.target.checked)}
                      >
                        مشاهده
                      </Checkbox>
                      <Checkbox
                        checked={getModulePerms(SITE_BUILDER_PERMISSION_KEY).edit !== false}
                        disabled={getModulePerms(SITE_BUILDER_PERMISSION_KEY).view === false}
                        onChange={(event) => handlePermissionChange(SITE_BUILDER_PERMISSION_KEY, 'edit', undefined, event.target.checked)}
                      >
                        ویرایش صفحات و کارت ویزیت
                      </Checkbox>
                    </div>
                    {renderFieldSwitches(
                      SITE_BUILDER_PERMISSION_KEY,
                      SITE_BUILDER_PERMISSION_FIELDS,
                      getModulePerms(SITE_BUILDER_PERMISSION_KEY).view === false
                        || getModulePerms(SITE_BUILDER_PERMISSION_KEY).edit === false,
                    )}
                  </div>
                </Panel>
                <Panel key={SUPPORT_TICKETS_PERMISSION_KEY} className="dark:border-gray-800" header={
                  <div className="flex items-center justify-between w-full dark:text-gray-200">
                    <span className="font-bold">تیکت‌های پشتیبانی تازه سیستم</span>
                    <Checkbox className="dark:text-gray-400" checked={getModulePerms(SUPPORT_TICKETS_PERMISSION_KEY).view !== false}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => handlePermissionChange(SUPPORT_TICKETS_PERMISSION_KEY, 'view', undefined, event.target.checked)}>دسترسی</Checkbox>
                  </div>
                }>
                  <div className="pl-6 pt-2">
                    {renderFieldSwitches(SUPPORT_TICKETS_PERMISSION_KEY, SUPPORT_TICKETS_PERMISSION_FIELDS,
                      getModulePerms(SUPPORT_TICKETS_PERMISSION_KEY).view === false)}
                    <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">در حالت پیش‌فرض اعضا تیکت‌های خود و مدیر سازمان همهٔ تیکت‌ها را می‌بیند.</p>
                  </div>
                </Panel>

                {isSaasAdminOrg ? (
                  <Panel key={SAAS_ADMIN_PERMISSION_KEY} className="dark:border-gray-800" header={
                    <div className="flex items-center justify-between w-full dark:text-gray-200">
                      <div className="flex items-center gap-2">
                        <span className="font-bold">تازه سیستم — مدیریت SaaS</span>
                        <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 rounded px-1.5 py-0.5 font-mono">فقط داخلی</span>
                      </div>
                      <div className="flex gap-4 text-xs" onClick={(e) => e.stopPropagation()}>
                        <Checkbox className="dark:text-gray-400" checked={getModulePerms(SAAS_ADMIN_PERMISSION_KEY).view === true} onChange={(e) => handlePermissionChange(SAAS_ADMIN_PERMISSION_KEY, 'view', undefined, e.target.checked)}>مشاهده</Checkbox>
                        <Checkbox className="dark:text-gray-400" checked={getModulePerms(SAAS_ADMIN_PERMISSION_KEY).edit === true} disabled={getModulePerms(SAAS_ADMIN_PERMISSION_KEY).view !== true} onChange={(e) => handlePermissionChange(SAAS_ADMIN_PERMISSION_KEY, 'edit', undefined, e.target.checked)}>ویرایش</Checkbox>
                      </div>
                    </div>
                  }>
                    <div className="pl-6 pt-2">
                      <Divider orientation="left" className="text-xs text-gray-400 m-0 mb-3 border-gray-200 dark:border-gray-700">دسترسی‌های اضافی</Divider>
                      {renderFieldSwitches(SAAS_ADMIN_PERMISSION_KEY, SAAS_ADMIN_PERMISSION_FIELDS, getModulePerms(SAAS_ADMIN_PERMISSION_KEY).view !== true)}
                      <Divider orientation="left" className="text-xs text-gray-400 m-0 mt-6 mb-2 border-gray-200 dark:border-gray-700">مدیریت محتوای تازه سیستم</Divider>
                      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                        دسترسی‌های بلاگ، آموزش‌ها و صفحات سایت فقط برای نقش‌های دارای دسترسی SaaS کاربرد دارند.
                      </p>
                      <Collapse className="dark:bg-transparent dark:border-gray-800">
                        {Object.values(MODULES)
                          .filter((module) => isCmsModuleId(module.id))
                          .map(renderModulePermissionPanel)}
                      </Collapse>
                    </div>
                  </Panel>
                ) : null}
              </PermissionSectionList>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-gray-400">
              <TeamOutlined className="text-4xl mb-2 opacity-30" />
              <p>روی آیکون ✏ یک جایگاه در چارت بالا کلیک کنید</p>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .dark .ant-collapse-content { background-color: #1f1f1f; color: #ddd; border-color: #303030; }
        .dark .ant-collapse-header { color: #ddd !important; }
      `}</style>
      <Modal
        open={roleIconPickerOpen}
        onCancel={() => setRoleIconPickerOpen(false)}
        footer={null}
        centered
        title="انتخاب آیکون جایگاه"
        width={620}
        destroyOnHidden={false}
      >
        <div className="grid max-h-[60vh] grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-5 md:grid-cols-6" dir="rtl">
          {ROLE_ICON_OPTIONS.map((item) => {
            const selected = item.key === selectedRoleIconKey;
            return (
              <button
                key={item.key}
                type="button"
                className={`flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-xl border p-2 text-xs transition ${selected
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
                  : 'border-gray-200 hover:border-blue-300 dark:border-gray-700'}`}
                onClick={() => {
                  setSelectedRoleIconKey(item.key);
                  setRoleIconPickerOpen(false);
                }}
              >
                <span className="text-xl">{item.icon}</span>
                <span className="line-clamp-2 text-center">{item.label}</span>
              </button>
            );
          })}
        </div>
      </Modal>
      <Modal
        open={copyFromOpen}
        title={`کپی دسترسی‌ها به «${getRoleDisplayTitle(selectedRole)}»`}
        onCancel={() => setCopyFromOpen(false)}
        onOk={handleCopyPermissionsFrom}
        okText="کپی دسترسی‌ها"
        cancelText="انصراف"
        okButtonProps={{ disabled: !copyFromRoleId }}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2" dir="rtl">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            نقش مبدأ را انتخاب کنید تا کل دسترسی‌های آن (شامل ماژول‌ها، ارتباطات، ایجنت‌ها و تنظیمات) روی نقش فعلی جایگزین شود. پس از کپی، دکمهٔ «ذخیره دسترسی‌ها» را بزنید.
          </div>
          <Select
            className="w-full"
            showSearch
            optionFilterProp="label"
            placeholder="انتخاب نقش مبدأ…"
            value={copyFromRoleId}
            onChange={(value) => setCopyFromRoleId(String(value || '') || null)}
            options={otherRoleOptions}
          />
        </div>
      </Modal>
      <Modal
        open={copyToOpen}
        title={`کپی دسترسی‌های «${getRoleDisplayTitle(selectedRole)}» به نقش‌های دیگر`}
        onCancel={() => setCopyToOpen(false)}
        onOk={() => void handleCopyPermissionsTo()}
        okText="کپی و ذخیره"
        cancelText="انصراف"
        confirmLoading={copyBusy}
        okButtonProps={{ disabled: copyToRoleIds.length === 0 }}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2" dir="rtl">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            یک یا چند نقش مقصد را انتخاب کنید. تمام دسترسی‌های فعلی نقش «{getRoleDisplayTitle(selectedRole)}» بلافاصله روی نقش‌های منتخب ذخیره و جایگزین می‌شود.
          </div>
          <Select
            mode="multiple"
            className="w-full"
            showSearch
            optionFilterProp="label"
            placeholder="انتخاب نقش(های) مقصد…"
            value={copyToRoleIds}
            onChange={(values) => setCopyToRoleIds((values || []).map((val) => String(val)))}
            options={otherRoleOptions}
          />
        </div>
      </Modal>
      <Modal
        open={copyCommsFromOpen}
        title={`کپی فقط دسترسی‌های ارتباطات به «${getRoleDisplayTitle(selectedRole)}»`}
        onCancel={() => setCopyCommsFromOpen(false)}
        onOk={handleCopyCommsFrom}
        okText="کپی ارتباطات"
        cancelText="انصراف"
        okButtonProps={{ disabled: !copyCommsFromRoleId }}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2" dir="rtl">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            فقط تنظیمات «واحد ارتباطات و پیام‌رسان‌ها» از نقش مبدأ روی نقش فعلی کپی می‌شود و دسترسی سایر ماژول‌ها و تنظیمات دست‌نخورده باقی می‌ماند. پس از کپی، دکمهٔ «ذخیره دسترسی‌ها» را بزنید.
          </div>
          <Select
            className="w-full"
            showSearch
            optionFilterProp="label"
            placeholder="انتخاب نقش مبدأ…"
            value={copyCommsFromRoleId}
            onChange={(value) => setCopyCommsFromRoleId(String(value || '') || null)}
            options={otherRoleOptions}
          />
        </div>
      </Modal>
      <Modal
        open={copyCommsToOpen}
        title={`کپی فقط دسترسی‌های ارتباطات «${getRoleDisplayTitle(selectedRole)}» به نقش‌های دیگر`}
        onCancel={() => setCopyCommsToOpen(false)}
        onOk={() => void handleCopyCommsTo()}
        okText="کپی و ذخیره"
        cancelText="انصراف"
        confirmLoading={copyBusy}
        okButtonProps={{ disabled: copyCommsToRoleIds.length === 0 }}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2" dir="rtl">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            فقط تنظیمات «واحد ارتباطات و پیام‌رسان‌ها» روی نقش‌های انتخاب‌شده ذخیره می‌شود و دسترسی سایر ماژول‌ها و تنظیمات هر نقش بدون تغییر باقی می‌ماند.
          </div>
          <Select
            mode="multiple"
            className="w-full"
            showSearch
            optionFilterProp="label"
            placeholder="انتخاب نقش(های) مقصد…"
            value={copyCommsToRoleIds}
            onChange={(values) => setCopyCommsToRoleIds((values || []).map((val) => String(val)))}
            options={otherRoleOptions}
          />
        </div>
      </Modal>
    </div>
  );
};

export default RolesTab;
