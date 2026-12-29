import { canQuickEditModuleField } from '../utils/moduleListQuickEdit';
import type { QuickEditCellController } from '../components/moduleList/QuickEditCell';
import { canModuleAction, canWriteFieldValue } from '../utils/fieldAccess';
import { insertRecordActivity } from '../utils/recordActivity';
import { sendIdeasToContentCalendar } from '../utils/contentCalendarIdeas';
import type { RenderCardStatusChange } from '../components/moduleList/RenderCardItem';
﻿import React, {
  useEffect,
  useMemo,
  useState,
  useCallback,
  useRef,
} from "react";
import { mapAntdSorterToCrudSorting, useTable } from "@refinedev/antd";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  CrudFilter,
  CrudFilters,
  CrudSort,
  useDeleteMany,
} from "@refinedev/core";
import { dataProvider as refineSupabaseDataProvider } from "@refinedev/supabase";
import { useNavigate, useParams } from "react-router-dom";
import { MODULES } from "../moduleRegistry";
import { useModuleSettingsVersion } from "../utils/moduleSettingsRuntime";
import { useSaasReadonly } from "../components/saas/SaasReadonlyContext";
import { renderModuleIcon } from "../utils/moduleIcons";
import SmartTableRenderer from "../components/SmartTableRenderer";
import {
  BlockType,
  FieldType,
  ModuleDefinition,
  SavedView,
  ViewMode,
} from "../types";
import { resolveViewAssignees } from "../utils/viewAssignees";
import { supportsModuleAssignee, supportsModuleRoleAssignee } from "../utils/assigneeSupport";
import { buildRecordScopeCrudFilters } from "../utils/recordScopeFilters";
import { App, Avatar, Badge, Button, Drawer, Dropdown, Empty, Skeleton } from "antd";
import type { MenuProps } from "antd";
import type { FilterValue } from "antd/es/table/interface";
import {
  AppstoreAddOutlined,
  AppstoreOutlined,
  BranchesOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ColumnWidthOutlined,
  EllipsisOutlined,
  EnvironmentOutlined,
  FileDoneOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FormOutlined,
  LockOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined,
  ShopOutlined,
  SwapOutlined,
  TableOutlined,
  TagsOutlined,
  UnlockOutlined,
} from "@ant-design/icons";
import AdaptivePickerSurface from "../components/AdaptivePickerSurface";
import ViewManager from "../components/ViewManager";
import ModuleListSearchControl from '../components/moduleList/ModuleListSearchControl';
import { resolveMapStatusColor } from '../utils/mapStatusColor';
import { supabase } from "../supabaseClient";
import Toolbar from "../components/moduleList/Toolbar";
import AssistantPanel from "../components/ai/AssistantPanel";
import BulkActionsBar from "../components/moduleList/BulkActionsBar";
import ViewWrapper from "../components/moduleList/ViewWrapper";
import { isJournalizableModule, postDraftJournalEntriesBatch } from "../utils/accountingBatchPosting";
import {
  canAccessAssignedRecord,
  canUseRecordLockPermission,
  fetchCurrentUserRecordAccessContext,
  GOALS_PERMISSION_KEY,
  hasViewConditionGroupConditions,
  isSaasAdminModuleId,
  normalizeViewConditionGroup,
  resolveModuleGoalAccessPermissions,
  SAAS_ADMIN_PERMISSION_KEY,
  WORKFLOWS_PERMISSION_KEY,
  type ViewConditionGroup,
  type PermissionMap,
  type ModulePermissionConfig,
} from "../utils/permissions";
import {
  buildCopyPayload,
  copyProcessTemplateStagesRelations,
  copyProductionOrderRelations,
  copyWebFormFieldsRelations,
  detectCopyNameField,
} from "../utils/recordCopy";
import { attachTaskCompletionIfNeeded } from "../utils/taskCompletion";
import {
  getTaskRelationFieldKey,
  resolveTaskSourceLink,
} from "../utils/taskMeta";
import { readCurrencyConfig } from "../utils/currency";
import {
  fetchAssigneeDirectory,
  fetchDynamicOptionsMap,
  fetchRecordTagIdMap,
  fetchRecordTagsMap,
} from "../utils/referenceData";
import { getFieldLabelFa } from "../utils/fieldLabel";
import { toFaErrorMessage } from "../utils/errorMessageFa";
import { getModuleListFilterLabel, getModuleListFilterValueLabel } from "../utils/moduleListFilterDisplay";
import { getCachedAuthUser, getCachedSessionBootstrap } from "../utils/sessionCache";
import { syncRecordTags } from "../utils/recordTags";
import {
  mergeOptionMaps,
  readModuleOptionSnapshot,
  writeModuleOptionSnapshot,
} from "../utils/moduleOptionSnapshot";
import {
  buildModuleListOptionPlan,
  fetchModuleListRelationOptions,
  getModuleListSelectableFields,
  getModuleListVisibleFields,
  getModuleListGroupOptions,
  hydrateModuleListRelationOptionsForRows,
} from "../utils/moduleListOptions";
import { resolveModuleListBulkEditOpenState } from "../utils/moduleListBulkEdit";
import { isWebFormTargetModule } from "../utils/webForms";
import {
  isRecycleBinEnabledModule,
  moveModuleRecordsToRecycleBin,
} from "../utils/recycleBin";
import { findModuleRelationReferences } from "../utils/moduleListMerge";
import { toPersianNumber } from "../utils/persianNumberFormatter";
import { AI_CONTEXT_EVENT } from "../utils/aiAssistantEvents";
import { useContentCalendarPlanModule } from "../hooks/useContentCalendarFeature";
import { useRetailSalesInvoiceFeature } from "../hooks/useRetailSalesInvoiceFeature";
import { getRecordPhoneCandidates } from "../utils/recordMessaging";
import { formatIranMobileForInput } from "../utils/phoneNumber";
import { parseWorkflowRelatedFieldKey, WORKFLOW_ASSIGNEE_FIELD_KEY, type WorkflowCondition } from "../utils/workflowTypes";
import { getModuleTableBlocks } from "../utils/conditionTableFields";
import { isTableConditionOperator } from "../shared/recordRuntime";
import {
  createWorkflowEvaluationContext,
  evaluateWorkflowConditions,
  prefetchWorkflowRecordTags,
} from "../utils/workflowRuntime";
import { getAssigneeLabel } from "../utils/assigneeLabel";
import { syncDefaultPriceListItemsToProducts } from "../utils/priceListDefaults";
import {
  buildRecordReferenceKey,
  fetchRecordReferenceLabels,
} from "../utils/recordReference";
import {
  isModuleListLiveInvalidationEnabled,
  isModuleListLiveInvalidationSupportedView,
  readModuleListInvalidationMarker,
  subscribeToLocalModuleListInvalidation,
  subscribeToModuleListLiveInvalidation,
  type ModuleListLocalInvalidationMarker,
} from "../utils/moduleListLive";
import { resolveCashBankSourceNavigation } from "../utils/cashBankNavigation";
import { normalizeModuleFormValues } from "../utils/moduleFormRuntime";
import { enrichAttendancePresenceRows } from "../utils/attendancePresence";
import { backfillOperationalCashBankOperations } from "../utils/cashBankBackfill";
import { fetchMissingCashBankFallbackRows } from "../utils/cashBankFallbackRows";
import { CASH_BANK_LEGACY_ACCOUNT_KEYS } from "../utils/cashBankLegacyAccountKeys";
import { isOnlineCatalogModule } from "../utils/onlineCatalog";
import { hasCurrentOrgPlanFeature } from "../utils/saasPlanFeatures";
import type { SaasAdminUserRow } from "../utils/saasUserAdmin";
import {
  buildModuleListSearchFieldKeys,
  buildModuleListSearchFilter,
  isModuleListSearchFilter,
} from "../utils/moduleListSearch";
import {
  buildJsonArrayViewCrudFilters,
  isJsonArrayViewFilterField,
} from "../utils/viewCrudFilters";
import { buildModuleListColumnCrudFilters } from "../utils/moduleListColumnFilters";
import {
  buildSurveyRuntimeModule,
  getSurveyTemplateScopedIdFromCrudFilters,
  loadSurveyTemplateDefinition,
  normalizeSurveyTemplateSnapshot,
  supportsWebFormTemplateRuntime,
} from "../utils/surveyTemplates";
import {
  collectDeferredModuleListFieldKeys,
  shouldDeferModuleListField,
  shouldSkipModuleListField,
} from "../utils/moduleListFieldSelection";
import { fetchDeferredModuleListFields } from "../utils/moduleListDeferredData";
import { isWorkflowVirtualField } from "../utils/moduleFieldVisibility";
import { createSchemaCompatibleDataProvider } from "../utils/selectCompat";
import { applyModuleListLocalChanges, hasModuleListLocalChange } from '../utils/moduleListLocalRows';
import { applyLiveRowChangesToKanbanColumns, applyLiveRowChangesToRows, type ModuleListLiveRowChange } from '../utils/moduleListLiveRows';
import { isModuleListCreateShortcut, MODULE_LIST_CREATE_SHORTCUT } from '../utils/moduleListShortcut';
import { buildCalendarViewFilters, CALENDAR_VIEW_OPERATORS, refreshRelativeViewDateFilter } from "../utils/viewDateFilters";
import {
  fetchRecordLockMap,
  getRecordLockStateFromRecord,
  mergeRecordLockIntoRecord,
  setRecordLocksState,
  type RecordLockState,
} from "../utils/recordLockRuntime";
import {
  fetchRecordApprovalMap,
  mergeRecordApprovalIntoRecord,
  subscribeRecordApprovalChanges,
  type RecordApprovalState,
  type RecordApprovalStatus,
} from "../utils/recordApprovalRuntime";
import { getRecordTitle } from "../utils/recordTitle";
import type { RenderCardItemProps } from "../components/moduleList/RenderCardItem";
import type { RelatedActivitySummary } from "../components/moduleList/RelatedActivityIndicators";

const QuickEditRecordField = React.lazy(() => import('./ModuleShow'));

const MapView = React.lazy(() => import("../components/moduleList/MapView"));
const SmartForm = React.lazy(() => import("../components/SmartForm"));
const MergeRecordsModal = React.lazy(
  () => import("../components/moduleList/MergeRecordsModal"),
);
const GridView = React.lazy(() => import("../components/moduleList/GridView"));
const ModuleCalendarView = React.lazy(
  () => import("../components/moduleList/CalendarView"),
);
const ReservationAvailabilityPanel = React.lazy(
  () => import("../components/reservations/ReservationAvailabilityPanel"),
);
const RenderCardItem = React.lazy(
  () => import("../components/moduleList/RenderCardItem"),
);
const BulkProductsCreateModal = React.lazy(
  () => import("../components/products/BulkProductsCreateModal"),
);
const WorkflowsManager = React.lazy(
  () => import("../components/workflows/WorkflowsManager"),
);
const GoalsManager = React.lazy(
  () => import("../components/goals/GoalsManager"),
);
const GoalProgressSlider = React.lazy(
  () => import("../components/goals/GoalProgressSlider"),
);
const ExcelImportWizard = React.lazy(
  () => import("../components/moduleList/ExcelImportWizard"),
);
const BulkAccountingIssueModal = React.lazy(
  () => import("../components/accounting/BulkAccountingIssueModal"),
);
const ListPrintRuntime = React.lazy(
  () => import("../components/moduleList/ListPrintRuntime"),
);
const MessageComposerModal = React.lazy(
  () => import("../components/MessageComposerModal"),
);
const SaasUserAdminDrawer = React.lazy(
  () => import("../components/saas/SaasUserAdminDrawer"),
);
const SaasOrgAdminDrawer = React.lazy(
  () => import("../components/saas/SaasOrgAdminDrawer"),
);
const RelatedRecordPopover = React.lazy(
  () => import("../components/RelatedRecordPopover"),
);
const DeleteModuleRecordsModal = React.lazy(
  () => import("../components/moduleDelete/DeleteModuleRecordsModal"),
);
const OnlineCatalogManagerModal = React.lazy(
  () => import("../components/onlineCatalog/OnlineCatalogManagerModal"),
);
const BillboardStatusChangeModal = React.lazy(
  () => import("../components/billboards/BillboardStatusChangeModal"),
);
const RetailInvoiceSettingsModal = React.lazy(
  () => import("../components/invoices/RetailInvoiceSettingsModal"),
);
const WooCommerceModuleListModal = React.lazy(
  () => import("../components/settings/WooCommerceModuleListModal"),
);

const DEFAULT_LIST_PAGE_SIZE = 20;
const SELECTED_RECORD_FETCH_CHUNK_SIZE = 25;
const TAG_VIEW_FILTER_FIELD = "__tag_view_filter__";
const MODULE_LIST_LIVE_WATERMARK_STORAGE_PREFIX =
  "kalam:module-list-live-watermark";

const getModuleListLiveMarkerStamp = (
  marker?: ModuleListLocalInvalidationMarker | null,
) => {
  if (!marker) return 0;
  const sequence = Number(marker.sequence || 0);
  if (Number.isFinite(sequence) && sequence > 0) return sequence;
  const updatedAt = Date.parse(
    String(marker.updated_at || marker.received_at || ""),
  );
  return Number.isFinite(updatedAt) ? updatedAt : 0;
};

const buildModuleListLiveWatermarkKey = (
  orgId?: string | null,
  moduleId?: string | null,
  viewMode?: ViewMode | null,
  suffix?: string | null,
) => {
  const normalizedModuleId = String(moduleId || "").trim();
  if (!normalizedModuleId) return null;
  return `${MODULE_LIST_LIVE_WATERMARK_STORAGE_PREFIX}:${String(orgId || "*").trim() || "*"}:${normalizedModuleId}:${String(viewMode || "list")}:${String(suffix || "default").trim() || "default"}`;
};

const readModuleListLiveWatermark = (key?: string | null) => {
  if (!key || typeof window === "undefined") return 0;
  const value = Number(window.localStorage.getItem(key) || 0);
  return Number.isFinite(value) ? value : 0;
};

const writeModuleListLiveWatermark = (
  key?: string | null,
  value?: number | null,
) => {
  if (!key || typeof window === "undefined") return;
  const nextValue = Number(value || 0);
  if (!Number.isFinite(nextValue) || nextValue <= 0) return;
  try {
    window.localStorage.setItem(key, String(nextValue));
  } catch {
    // Storage quota or privacy mode should not break list rendering.
  }
};
const getDefaultGridPageSize = () => 15;
const getGridLoadStep = () => 15;
const getDefaultKanbanPageSize = () => 15;

const getModuleTitleFa = (
  moduleConfig?: ModuleDefinition | null,
  options?: { singular?: boolean },
) => {
  if (!moduleConfig) return "ماژول";
  if (options?.singular) {
    return (
      moduleConfig?.titles?.faSingular ||
      moduleConfig?.titles?.fa ||
      moduleConfig?.id ||
      "ماژول"
    );
  }
  return (
    moduleConfig?.titles?.fa ||
    moduleConfig?.titles?.faSingular ||
    moduleConfig?.id ||
    "ماژول"
  );
};

const getTagViewFilterMeta = (
  filter: any,
  moduleConfig?: ModuleDefinition | null,
) => {
  if (!filter || typeof filter !== "object") return null;

  const tagFields = (moduleConfig?.fields || []).filter(
    (field) => field.type === FieldType.TAGS,
  );
  if (tagFields.length === 0) return null;

  const tagFieldKeys = new Set(
    tagFields.map((field) => String(field.key || "").trim()).filter(Boolean),
  );
  const firstTagFieldKey = String(tagFields[0]?.key || "").trim();
  const directField = String(filter.field || "").trim();
  const displayField = String(filter._displayField || "").trim();
  const payload =
    filter.value &&
    typeof filter.value === "object" &&
    !Array.isArray(filter.value)
      ? filter.value
      : {};
  const payloadField = String(payload?.fieldKey || "").trim();
  const isCustomTagFilter =
    filter._isTagViewFilter === true || directField === TAG_VIEW_FILTER_FIELD;
  const tagFieldKey =
    (tagFieldKeys.has(directField) ? directField : "") ||
    (tagFieldKeys.has(displayField) ? displayField : "") ||
    (tagFieldKeys.has(payloadField) ? payloadField : "") ||
    (isCustomTagFilter ? payloadField || displayField || firstTagFieldKey : "");

  if (!tagFieldKey) return null;

  const rawTagIds = Array.isArray(payload?.tagIds)
    ? payload.tagIds
    : Object.prototype.hasOwnProperty.call(filter, "_displayValue")
      ? filter._displayValue
      : Object.prototype.hasOwnProperty.call(payload, "tagIds")
        ? payload.tagIds
        : filter.value;

  const tagIds = (
    Array.isArray(rawTagIds)
      ? rawTagIds
      : rawTagIds !== undefined && rawTagIds !== null && rawTagIds !== ""
        ? [rawTagIds]
        : []
  )
    .map((tagId) => String(tagId || "").trim())
    .filter(Boolean);

  return {
    fieldKey: tagFieldKey,
    sourceOperator: String(
      payload?.sourceOperator ||
        filter._displayOperator ||
        filter.operator ||
        "eq",
    ).trim(),
    selectedCount: payload?.selectedCount ?? filter._displayValue,
    tagIds,
  };
};
type ColumnFiltersState = Record<string, FilterValue | null>;
type BulkBuildTarget = "product_bundles" | "price_lists" | null;
type BulkBuildSourceModule = "products" | "billboards";
const EMPTY_ROWS: any[] = [];

interface PersistedModuleListState {
  viewMode?: ViewMode;
  searchTerm?: string;
  currentView?: SavedView | null;
  visibleColumns?: string[];
  viewFilters?: CrudFilters;
  columnFilters?: ColumnFiltersState;
  sorters?: CrudSort[];
  currentPage?: number;
  pageSize?: number;
}

const buildModuleListStateKey = (
  moduleId: string | null | undefined,
  suffix: string | null | undefined,
  orgId: string | null,
  userId: string | null,
) => moduleId && orgId && userId
  ? `module_list_state:${JSON.stringify([orgId, userId, moduleId, suffix || ''])}`
  : null;

const sanitizeModuleVisibleColumns = (
  moduleId: string | null | undefined,
  moduleConfig: ModuleDefinition | null | undefined,
  columns?: string[] | null,
) => {
  const allowedFieldKeys = new Set(
    getModuleListSelectableFields(moduleConfig)
      .map((field) => String(field?.key || "").trim())
      .filter(Boolean),
  );
  const seen = new Set<string>();
  const sanitized = (Array.isArray(columns) ? columns : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .filter((key) => {
      if (
        moduleId === "cash_bank_operations" &&
        CASH_BANK_LEGACY_ACCOUNT_KEYS.has(key)
      )
        return false;
      if (moduleId === "attendance_logs" && key === "closure_status")
        return false;
      if (shouldSkipModuleListField(moduleId, key)) return false;
      if (!allowedFieldKeys.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (
    moduleId === "cash_bank_operations" &&
    allowedFieldKeys.has("image_url")
  ) {
    return ["image_url", ...sanitized.filter((key) => key !== "image_url")];
  }
  return sanitized;
};

const normalizeVisibleColumnsForView = (
  moduleId: string | null | undefined,
  moduleConfig: ModuleDefinition | null | undefined,
  currentView: SavedView | null | undefined,
  columns?: string[] | null,
) => {
  const sanitized = sanitizeModuleVisibleColumns(
    moduleId,
    moduleConfig,
    columns,
  );
  const builtInViewKey = String(
    (currentView?.config as any)?.__built_in_view_key || "",
  ).trim();
  const isDefaultView =
    !currentView ||
    currentView.is_default ||
    String(currentView.id || "").startsWith("default_") ||
    builtInViewKey.startsWith("default_");
  if (!isDefaultView) return sanitized;

  const allFieldKeys = getModuleListSelectableFields(moduleConfig)
    .map((field) => String(field?.key || "").trim())
    .filter(Boolean)
    .filter((key, index, list) => list.indexOf(key) === index);

  if (
    sanitized.length > 0 &&
    allFieldKeys.length > 0 &&
    sanitized.length === allFieldKeys.length
  ) {
    return [];
  }
  return sanitized;
};

const MODULE_LIST_BASE_SELECT_KEYS = [
  "id",
  "org_id",
  "created_at",
  "updated_at",
  "system_code",
  "name",
  "title",
  "status",
  "assignee_type",
  "assignee_id",
  "assignee_role_id",
  "employee_id",
  "metadata",
] as const;

const MODULE_LIST_EXTRA_SELECT_KEYS: Record<string, string[]> = {
  cash_bank_operations: ["metadata", "employee_id"],
};

const MODULE_LIST_HEAVY_FIELD_TYPES = new Set<FieldType>([
  FieldType.LONG_TEXT,
  FieldType.SUPER_LONG_TEXT,
  FieldType.JSON,
  FieldType.CHECKLIST,
  FieldType.PROGRESS_STAGES,
]);

const isSelectableColumnKey = (key?: string | null) => {
  const value = String(key || "").trim();
  return (
    !!value &&
    !value.startsWith("__") &&
    !value.includes(".") &&
    !value.includes("(") &&
    !value.includes(")")
  );
};

const collectCrudFilterFields = (filters?: CrudFilters | null): string[] => {
  const keys = new Set<string>();
  const visit = (item: any) => {
    if (!item || typeof item !== "object") return;
    if (isModuleListSearchFilter(item)) return;
    const field = String(item.field || "").trim();
    if (field) keys.add(field);
    if (Array.isArray(item.value)) item.value.forEach(visit);
    if (Array.isArray(item.filters)) item.filters.forEach(visit);
  };
  (filters || []).forEach(visit);
  return Array.from(keys);
};

const buildModuleListRowSelect = (
  moduleConfig: ModuleDefinition | null | undefined,
  visibleColumns?: string[] | null,
  options?: {
    viewMode?: ViewMode;
    kanbanGroupBy?: string | null;
    calendarDateField?: string | null;
    filters?: CrudFilters | null;
    sorters?: CrudSort[] | null;
    conditionFields?: readonly string[];
  },
) => {
  if (!moduleConfig) return "*";

  const selectedKeys = new Set<string>();
  const moduleFieldKeys = new Set(
    (moduleConfig.fields || [])
      .filter((field) => !isWorkflowVirtualField(field))
      .map((field) => String(field?.key || "").trim())
      .filter(Boolean),
  );
  const selectableFieldKeys = new Set(
    getModuleListSelectableFields(moduleConfig)
      .map((field) => String(field?.key || "").trim())
      .filter(Boolean),
  );
  const extraSelectKeys = new Set(
    MODULE_LIST_EXTRA_SELECT_KEYS[moduleConfig.id] || [],
  );
  const selectableFieldsByKey = new Map(
    getModuleListSelectableFields(moduleConfig)
      .map((field) => [String(field?.key || "").trim(), field] as const)
      .filter(([key]) => Boolean(key)),
  );
  const shouldDeferHeavyFields = options?.viewMode === ViewMode.LIST;
  // ستون‌های assignee فقط برای ماژول‌هایی که از global assignee پشتیبانی می‌کنند اضافه می‌شوند
  const MANAGED_SYSTEM_COLUMNS = new Set([
    "assignee_type",
    "assignee_id",
    "assignee_role_id",
  ]);
  const moduleSupportsAssignee = supportsModuleAssignee(moduleConfig);
  const addKey = (key?: string | null) => {
    if (isSelectableColumnKey(key)) selectedKeys.add(String(key).trim());
  };
  const addKnownKey = (key?: string | null, force = false) => {
    const normalized = String(key || "").trim();
    if (shouldSkipModuleListField(moduleConfig.id, normalized)) return;
    const field = selectableFieldsByKey.get(normalized);
    if (
      !force &&
      shouldDeferHeavyFields &&
      shouldDeferModuleListField(moduleConfig.id, field as any)
    )
      return;
    if (
      normalized === "id" ||
      moduleFieldKeys.has(normalized) ||
      selectableFieldKeys.has(normalized) ||
      extraSelectKeys.has(normalized) ||
      (MANAGED_SYSTEM_COLUMNS.has(normalized) && moduleSupportsAssignee)
    ) {
      addKey(normalized);
    }
  };

  MODULE_LIST_BASE_SELECT_KEYS.forEach((key) => addKnownKey(key, true));
  getModuleListVisibleFields(moduleConfig, visibleColumns || undefined).forEach(
    (field) => addKnownKey(field.key),
  );
  collectCrudFilterFields(options?.filters).forEach((key) => addKnownKey(key));
  if (options?.conditionFields?.length) {
    const tableKeys = new Set(getModuleTableBlocks(moduleConfig.id).map(({ id }) => id));
    for (const key of options.conditionFields) {
      if (tableKeys.has(key)) addKey(key);
      else addKnownKey(parseWorkflowRelatedFieldKey(key)?.relationFieldKey || key, true);
    }
  }
  (options?.sorters || []).forEach((sorter) =>
    addKnownKey(String(sorter?.field || "")),
  );

  (moduleConfig.fields || []).forEach((field) => {
    if (isWorkflowVirtualField(field)) return;
    const key = String(field?.key || "").trim();
    if (shouldSkipModuleListField(moduleConfig.id, key)) return;
    if (!isSelectableColumnKey(key)) return;
    if (field.isKey || field.isTableColumn) addKnownKey(key);
    if (
      moduleConfig.systemManaged !== true &&
      !MODULE_LIST_HEAVY_FIELD_TYPES.has(field.type) &&
      field.type !== FieldType.TAGS
    ) {
      addKnownKey(key);
    }
    const dependsOn = String(field.relationConfig?.dependsOn || "").trim();
    if (dependsOn) addKnownKey(dependsOn);
    if (field.type === FieldType.IMAGE || field.type === FieldType.LOCATION)
      addKnownKey(key);
    if (
      field.type === FieldType.DATE ||
      field.type === FieldType.DATETIME ||
      field.type === FieldType.STATUS
    )
      addKnownKey(key);
  });

  if (options?.viewMode === ViewMode.KANBAN) addKnownKey(options.kanbanGroupBy);
  if (options?.viewMode === ViewMode.CALENDAR)
    addKnownKey(options.calendarDateField);
  if (options?.viewMode === ViewMode.MAP) {
    (moduleConfig.fields || []).forEach((field) => {
      if (field.type === FieldType.LOCATION || field.key === "location")
        addKnownKey(field.key);
    });
  }

  return Array.from(selectedKeys).join(",");
};

const readPersistedModuleListState = (storageKey: string | null): PersistedModuleListState | null => {
  if (typeof window === "undefined" || !storageKey) return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) as PersistedModuleListState : null;
  } catch {
    return null;
  }
};

const MODULE_LIST_CREATED_AT_DEFAULT_SORT_MODULES = new Set([
  "automation_execution_reports",
]);
const MODULE_LIST_PLANNED_COUNT_MODULE_IDS = new Set([
  "automation_execution_reports",
]);
const MODULE_LIST_TAGS_UNSUPPORTED_MODULE_IDS = new Set([
  "automation_execution_reports",
  "sms_delivery_reports",
  "voip_call_reports",
]);

const getDefaultSorters = (
  moduleConfig?: ModuleDefinition | null,
): CrudSort[] => {
  if (!moduleConfig) return [{ field: "created_at", order: "desc" }];
  const configuredSorters = normalizeCrudSorters(
    moduleConfig.defaultSorters as CrudSort[] | undefined,
  );
  if (configuredSorters.length > 0) return configuredSorters;
  const moduleId = String(moduleConfig.id || "");
  const hasCreatedAt = moduleConfig.fields?.some(
    (field) => field.key === "created_at",
  );
  const field = MODULE_LIST_CREATED_AT_DEFAULT_SORT_MODULES.has(moduleId)
    ? hasCreatedAt
      ? "created_at"
      : "id"
    : "updated_at";
  return [{ field, order: "desc" }];
};

const normalizeCrudSorters = (sorters?: CrudSort[] | null): CrudSort[] =>
  (Array.isArray(sorters) ? sorters : [])
    .filter(
      (item) =>
        String(item?.field || "").trim() &&
        (item?.order === "asc" || item?.order === "desc"),
    )
    .map((item) => ({
      field: String(item.field),
      order: item.order,
    }));

const ensureStableCrudSorters = (sorters?: CrudSort[] | null): CrudSort[] => {
  const normalized = normalizeCrudSorters(sorters);
  if (normalized.some((item) => String(item.field) === "id")) {
    return normalized;
  }
  const fallbackOrder = normalized[0]?.order === "asc" ? "asc" : "desc";
  return [...normalized, { field: "id", order: fallbackOrder }];
};

const stripStableIdSorter = (sorters?: CrudSort[] | null): CrudSort[] => {
  const normalized = normalizeCrudSorters(sorters);
  if (
    normalized.length > 1 &&
    String(normalized[normalized.length - 1]?.field || "") === "id"
  ) {
    return normalized.slice(0, -1);
  }
  return normalized;
};

const sanitizeSorters = (
  rawSorters: CrudSort[] | null | undefined,
  moduleConfig?: ModuleDefinition | null,
): CrudSort[] => {
  const sorters = normalizeCrudSorters(rawSorters);
  if (!moduleConfig) {
    return sorters.length ? sorters : getDefaultSorters(moduleConfig);
  }

  const sortableFields = new Set<string>([
    ...moduleConfig.fields
      .filter((field) => !isWorkflowVirtualField(field))
      .map((field) => String(field?.key || "").trim())
      .filter(Boolean),
    "id",
    "created_at",
    "updated_at",
  ]);

  const sanitized = sorters.filter((sorter) =>
    sortableFields.has(String(sorter.field || "").trim()),
  );
  return sanitized.length > 0 ? sanitized : getDefaultSorters(moduleConfig);
};

const sanitizePersistedSorters = (
  sorters?: CrudSort[] | null,
  moduleConfig?: ModuleDefinition | null,
): CrudSort[] => {
  const normalized = sanitizeSorters(sorters, moduleConfig);
  const moduleDefault = normalizeCrudSorters(getDefaultSorters(moduleConfig));
  return areCrudSortersEqual(normalized, moduleDefault) ? [] : normalized;
};

const resolveCrudSortersWithDefault = (
  sorters?: CrudSort[] | null,
  moduleConfig?: ModuleDefinition | null,
): CrudSort[] => {
  return sanitizeSorters(sorters, moduleConfig);
};

const areCrudSortersEqual = (
  left?: CrudSort[] | null,
  right?: CrudSort[] | null,
) =>
  JSON.stringify(normalizeCrudSorters(left)) ===
  JSON.stringify(normalizeCrudSorters(right));
const toHeaderOnlyModule = (
  module: ModuleDefinition,
  hiddenBlockId: string,
): ModuleDefinition => ({
  ...module,
  blocks: (module.blocks || []).filter((block) => block.id !== hiddenBlockId),
});

const roundMoney = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
};

const getBulkBuildSourceModule = (
  moduleId?: string | null,
): BulkBuildSourceModule | null => {
  if (moduleId === "products" || moduleId === "billboards") {
    return moduleId;
  }
  return null;
};

const getCatalogRecordBuildMeta = (
  record: any,
  sourceModule: BulkBuildSourceModule,
) => {
  const isBillboard = sourceModule === "billboards";
  const unitPrice = (() => {
    if (!isBillboard) {
      return Number(record?.sell_price || 0) || 0;
    }
    const dailyRent = Number(record?.daily_rent || 0) || 0;
    const monthlyRent = Number(record?.monthly_rent || 0) || 0;
    const printCost = Number(record?.print_cost || 0) || 0;
    return dailyRent || monthlyRent || printCost;
  })();
  const buyPrice = isBillboard
    ? unitPrice
    : Number(record?.buy_price || 0) || 0 || unitPrice;
  const profitPercentage =
    buyPrice > 0 ? roundMoney(((unitPrice - buyPrice) / buyPrice) * 100) : 0;

  return {
    product_id: record?.id || null,
    product_name: record?.name || record?.title || record?.id || "-",
    product_type: isBillboard ? "service" : record?.product_type || "goods",
    main_unit: isBillboard ? "روز" : record?.main_unit || "عدد",
    unit_price: unitPrice,
    buy_price: buyPrice,
    profit_percentage: profitPercentage,
  };
};

const buildPackageItemsFromRecords = (
  records: any[],
  sourceModule: BulkBuildSourceModule,
) =>
  records
    .map((record: any) => {
      const meta = getCatalogRecordBuildMeta(record, sourceModule);
      const quantity = 1;
      return {
        ...meta,
        quantity,
        discount: 0,
        discount_type: "amount",
        total_price: quantity * meta.unit_price,
      };
    })
    .filter((item: any) => item.product_id);

const buildPriceListItemsFromRecords = (
  records: any[],
  sourceModule: BulkBuildSourceModule,
) => {
  const currencyLabel = readCurrencyConfig().label || "";
  return records
    .map((record: any) => {
      const meta = getCatalogRecordBuildMeta(record, sourceModule);
      return {
        product_id: meta.product_id,
        is_default_sell_price: false,
        buy_price: meta.buy_price,
        profit_percentage: meta.profit_percentage,
        price: meta.unit_price,
        currency_label: currencyLabel,
        unit_name: meta.main_unit || "",
      };
    })
    .filter((item: any) => item.product_id);
};

const ModuleListContentSkeleton: React.FC<{ viewMode: ViewMode }> = ({
  viewMode,
}) => {
  if (viewMode === ViewMode.GRID) {
    return (
      <div className="h-full overflow-y-auto p-1 custom-scrollbar">
        <div
          className="grid gap-3"
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
          }}
        >
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white dark:bg-[#1e1e1e] rounded-xl border border-gray-200 dark:border-gray-700 p-3"
            >
              <Skeleton
                active
                avatar={{ shape: "square", size: 44 }}
                paragraph={{ rows: 2 }}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (viewMode === ViewMode.KANBAN) {
    return (
      <div className="flex gap-4 h-full overflow-x-auto pb-4 px-2">
        {Array.from({ length: 3 }).map((_, colIdx) => (
          <div
            key={colIdx}
            className="min-w-[280px] w-[280px] flex flex-col bg-gray-100/50 dark:bg-white/5 rounded-2xl p-2 border border-gray-200 dark:border-gray-800 h-full"
          >
            <div className="p-2 mb-2">
              <Skeleton.Input active size="small" style={{ width: 120 }} />
            </div>
            <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-2 custom-scrollbar pb-2">
              {Array.from({ length: 3 }).map((__, cardIdx) => (
                <div
                  key={cardIdx}
                  className="bg-white dark:bg-[#1e1e1e] rounded-xl border border-gray-200 dark:border-gray-700 p-3"
                >
                  <Skeleton
                    active
                    title={{ width: "65%" }}
                    paragraph={{ rows: 2 }}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (viewMode === ViewMode.MAP) {
    return (
      <div className="h-full min-h-[420px] rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
        <Skeleton.Image active className="!w-full !h-full" />
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#1a1a1a] rounded-[1.5rem] shadow-sm border border-gray-200 dark:border-gray-800 h-full overflow-hidden p-4">
      <Skeleton active title={{ width: "20%" }} paragraph={{ rows: 10 }} />
    </div>
  );
};

type KanbanDraggableCardProps = Omit<
  RenderCardItemProps,
  "item" | "isDragActive" | "dragHandleProps" | "kanbanCompact"
> & {
  item: any;
  columnKey: string;
  settling?: boolean;
};

const KanbanDraggableCard: React.FC<KanbanDraggableCardProps> = ({
  item,
  columnKey,
  settling = false,
  ...cardProps
}) => {
  const recordId = String(item?.id || "").trim();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `kanban-card:${recordId}`,
    disabled: !recordId,
    data: { item, sourceColumnKey: columnKey },
  });

  return (
    <div ref={setNodeRef} className={`min-w-0 transition-all duration-300 ${settling ? 'kanban-card-settled' : ''}`}>
      <RenderCardItem
        {...cardProps}
        item={item}
        kanbanCompact
        isDragActive={isDragging}
        dragHandleProps={{
          ...(attributes as React.ButtonHTMLAttributes<HTMLButtonElement>),
          ...(listeners as React.ButtonHTMLAttributes<HTMLButtonElement>),
        }}
      />
    </div>
  );
};

const KanbanDropColumn: React.FC<{
  columnKey: string;
  isActiveTarget?: boolean;
  children: React.ReactNode;
}> = ({ columnKey, isActiveTarget = false, children }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `kanban-column:${columnKey}`,
    data: { columnKey },
  });

  return (
    <div
      ref={setNodeRef}
      data-kanban-column-key={columnKey}
      className={`module-list-kanban-column flex flex-col bg-gray-100/55 dark:bg-white/5 rounded-2xl p-2 border shadow-none h-full transition-[box-shadow,border-color,background-color] duration-150 ${
        isOver || isActiveTarget
          ? "border-[rgba(var(--brand-500-rgb),0.8)] bg-[rgba(var(--brand-50-rgb),0.78)] ring-2 ring-[rgba(var(--brand-500-rgb),0.42)] dark:bg-[rgba(var(--brand-900-rgb),0.24)]"
          : "border-gray-200 dark:border-gray-800"
      }`}
    >
      {children}
    </div>
  );
};

const KanbanDragPreview: React.FC<{
  item: any;
  moduleConfig?: ModuleDefinition | null;
  imageField?: string;
}> = ({ item, moduleConfig, imageField }) => {
  const title = getRecordTitle(item, moduleConfig || undefined, {
    fallback: "بدون عنوان",
  });
  const imageUrl = imageField ? item?.[imageField] : null;
  return (
    <div className="flex w-[240px] items-center gap-2.5 rounded-2xl border border-[rgba(var(--brand-400-rgb),0.65)] bg-white/95 p-2.5 shadow-[0_18px_45px_rgba(15,23,42,0.24)] backdrop-blur dark:bg-[#202020]/95">
      <Avatar
        shape="square"
        size={36}
        src={imageUrl || undefined}
        className="shrink-0 rounded-xl bg-gray-100 dark:bg-white/10"
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-extrabold text-gray-800 dark:text-white">
          {title}
        </div>
        <div className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--brand-700-rgb))] dark:text-[rgb(var(--brand-200-rgb))]">
          در حال جابه‌جایی
        </div>
      </div>
    </div>
  );
};

type KanbanColumnData = {
  rows: any[];
  total: number;
  loading: boolean;
};

export const ModuleListRefine: React.FC<{
  moduleIdOverride?: string;
  initialViewFiltersOverride?: CrudFilters;
  forcedFilters?: CrudFilters;
  storageKeySuffix?: string;
  embedded?: boolean;
  createInitialValues?: Record<string, any>;
  onRecordsChanged?: () => void;
}> = ({
  moduleIdOverride,
  initialViewFiltersOverride,
  forcedFilters,
  storageKeySuffix,
  embedded = false,
  createInitialValues,
  onRecordsChanged,
}) => {
  const saasReadonly = useSaasReadonly();
  const { moduleId } = useParams();
  const resolvedModuleId = moduleIdOverride || moduleId;
  const navigate = useNavigate();
  const { modal, message: msg } = App.useApp();
  const showListMessage = useCallback(
    (
      type: "success" | "error" | "warning" | "loading",
      content: string,
      duration?: number,
    ) => {
      const config = {
        content,
        duration: type === "loading" ? (duration ?? 0) : duration,
        className: `kalam-list-message kalam-list-message--${type}`,
      };
      if (type === "loading") return msg.loading(config);
      if (type === "warning") return msg.warning(config);
      if (type === "error") return msg.error(config);
      return msg.success(config);
    },
    [msg],
  );

  const [surveyTemplateSnapshot, setSurveyTemplateSnapshot] = useState(() =>
    normalizeSurveyTemplateSnapshot({}),
  );
  const moduleSettingsVersion = useModuleSettingsVersion();
  const baseModuleConfig = useMemo(
    () => (resolvedModuleId && MODULES[resolvedModuleId] ? { ...MODULES[resolvedModuleId] } : null),
    [moduleSettingsVersion, resolvedModuleId],
  );
  const { moduleConfig: planBaseModuleConfig } =
    useContentCalendarPlanModule(baseModuleConfig);
  const { enabled: retailSalesInvoiceEnabled } = useRetailSalesInvoiceFeature();
  const moduleConfig = useMemo(
    () =>
      planBaseModuleConfig &&
      supportsWebFormTemplateRuntime(planBaseModuleConfig)
        ? buildSurveyRuntimeModule(
            planBaseModuleConfig,
            surveyTemplateSnapshot,
            "list",
          )
        : planBaseModuleConfig,
    [planBaseModuleConfig, surveyTemplateSnapshot],
  );
  const dataResource = moduleConfig?.table || resolvedModuleId;
  const searchTargetField = useMemo(() => {
    if (!moduleConfig) return null;
    const keyField = moduleConfig.fields.find((f) => f.isKey);
    if (keyField) return keyField.key;
    const priorityKeys = [
      "name",
      "title",
      "business_name",
      "full_name",
      "subject",
      "description",
    ];
    const priorityField = moduleConfig.fields.find((f) =>
      priorityKeys.includes(f.key),
    );
    if (priorityField) return priorityField.key;
    const textField = moduleConfig.fields.find(
      (f) => f.type === FieldType.TEXT,
    );
    if (textField) return textField.key;
    return null;
  }, [moduleConfig]);
  const [fieldPermissions, setFieldPermissions] = useState<
    Record<string, boolean>
  >({});
  const [fieldPermissionsModuleId, setFieldPermissionsModuleId] = useState<
    string | null
  >(null);
  const fieldPermissionsReady =
    fieldPermissionsModuleId === String(resolvedModuleId || "");
  const moduleListSearchFieldKeys = useMemo(
    () =>
      fieldPermissionsReady
        ? buildModuleListSearchFieldKeys(moduleConfig, fieldPermissions)
        : searchTargetField
          ? [searchTargetField]
          : [],
    [fieldPermissions, fieldPermissionsReady, moduleConfig, searchTargetField],
  );
  const cachedSessionBootstrap = useMemo(() => getCachedSessionBootstrap(), []);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => (
    cachedSessionBootstrap?.user?.id ? String(cachedSessionBootstrap.user.id) : null
  ));
  const [currentOrgId, setCurrentOrgId] = useState<string | null>(() => (
    cachedSessionBootstrap?.orgId ? String(cachedSessionBootstrap.orgId) : null
  ));
  const listStateKey = buildModuleListStateKey(resolvedModuleId, storageKeySuffix, currentOrgId, currentUserId);
  const [restoredListStateKey, setRestoredListStateKey] = useState<string | null>(() => listStateKey);
  const persistedState = useMemo(() => readPersistedModuleListState(listStateKey), [listStateKey]);
  const cachedOptionSnapshot = useMemo(
    () => readModuleOptionSnapshot(resolvedModuleId),
    [resolvedModuleId],
  );
  const effectiveInitialViewFilters = useMemo(
    () =>
      Array.isArray(initialViewFiltersOverride) &&
      initialViewFiltersOverride.length > 0
        ? initialViewFiltersOverride
        : persistedState?.viewFilters || [],
    [initialViewFiltersOverride, persistedState?.viewFilters],
  );
  const defaultSorters = useMemo(
    () => resolveCrudSortersWithDefault(persistedState?.sorters, moduleConfig),
    [moduleConfig, persistedState?.sorters],
  );
  const effectiveInitialFilters = useMemo(
    () =>
      buildMergedFilters(
        effectiveInitialViewFilters,
        persistedState?.searchTerm || "",
        persistedState?.columnFilters || {},
      ),
    [
      effectiveInitialViewFilters,
      forcedFilters,
      moduleConfig,
      moduleListSearchFieldKeys,
      persistedState?.columnFilters,
      persistedState?.searchTerm,
    ],
  );

  // ✅ Use default view mode from module config, fallback to LIST
  const [viewMode, setViewMode] = useState<ViewMode>(
    persistedState?.viewMode || moduleConfig?.defaultViewMode || ViewMode.LIST,
  );
  const [mapViewPlanEnabled, setMapViewPlanEnabled] = useState(true);
  const [searchTerm, setSearchTerm] = useState(
    persistedState?.searchTerm || "",
  );
  const [quickEditModeScope, setQuickEditModeScope] = useState('');
  const [quickEditTarget, setQuickEditTarget] = useState<{ scope: string; id: string; fieldKey: string; label: string } | null>(null);
  const quickEditTrigger = useRef<HTMLElement | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [selectAllPagesLoading, setSelectAllPagesLoading] = useState(false);
  const [selectedRowsMap, setSelectedRowsMap] = useState<Record<string, any>>(
    {},
  );
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [listVisibleRowKeys, setListVisibleRowKeys] = useState<
    React.Key[] | null
  >(null);
  const viewFilterRequestId = useRef(0);
  const [currentView, setCurrentView] = useState<SavedView | null>(
    Array.isArray(initialViewFiltersOverride) &&
      initialViewFiltersOverride.length > 0
      ? null
      : persistedState?.currentView || null,
  );
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [editRecordId, setEditRecordId] = useState<string | null>(null);
  const [isBulkEditMode, setIsBulkEditMode] = useState(false);
  const [kanbanGroupBy, setKanbanGroupBy] = useState<string>("");
  const [calendarDateField, setCalendarDateField] = useState<string>("");
  const cashBankBackfillAttemptedRef = useRef(false);
  const [cashBankFallbackRows, setCashBankFallbackRows] = useState<any[]>([]);
  const [viewFiltersState, setViewFiltersState] = useState<CrudFilters>(
    effectiveInitialViewFilters,
  );
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(
    persistedState?.columnFilters || {},
  );
  const [visibleColumns, setVisibleColumns] = useState<string[]>(() =>
    normalizeVisibleColumnsForView(
      resolvedModuleId,
      moduleConfig,
      persistedState?.currentView || null,
      persistedState?.visibleColumns || [],
    ),
  ); // ✅ ستون‌های انتخاب‌شده
  useEffect(() => {
    if (!moduleSettingsVersion) return;
    setVisibleColumns((prev) =>
      normalizeVisibleColumnsForView(
        resolvedModuleId,
        moduleConfig,
        currentView || null,
        prev,
      ),
    );
  }, [currentView, moduleConfig, moduleSettingsVersion, resolvedModuleId]);
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, any[]>>(
    () => cachedOptionSnapshot?.dynamicOptions || {},
  ); // ✅ اضافه شد
  const [relationOptions, setRelationOptions] = useState<Record<string, any[]>>(
    () => cachedOptionSnapshot?.relationOptions || {},
  ); // ✅ اضافه شد
  const [relationLabelsLoading, setRelationLabelsLoading] = useState(false);
  const [tagsMap, setTagsMap] = useState<Record<string, any[]>>({}); // ✅ Map of record id to tags
  const [tagsLoading, setTagsLoading] = useState(false);
  const [loadedTagsRecordIdsSignature, setLoadedTagsRecordIdsSignature] =
    useState("");
  const [tagViewFilterRows, setTagViewFilterRows] = useState<any[]>([]);
  const [tagViewFilterTotal, setTagViewFilterTotal] = useState(0);
  const [tagViewFilterLoading, setTagViewFilterLoading] = useState(false);
  const [tagViewFilterRefreshSeed, setTagViewFilterRefreshSeed] = useState(0);
  const [orgTagLabelsById, setOrgTagLabelsById] = useState<Record<string, string>>({});
  const [nonListRows, setNonListRows] = useState<any[]>([]);
  const [nonListTotal, setNonListTotal] = useState(0);
  const [nonListLoading, setNonListLoading] = useState(false);
  const [nonListReady, setNonListReady] = useState(false);
  const [gridPageSize, setGridPageSize] = useState<number>(() =>
    getDefaultGridPageSize(),
  ); // ✅ Grid pagination
  const [kanbanColumns, setKanbanColumns] = useState<
    Record<string, KanbanColumnData>
  >({});
  const [kanbanLoading, setKanbanLoading] = useState(false);
  const [kanbanReady, setKanbanReady] = useState(false);
  const [kanbanRefreshSeed, setKanbanRefreshSeed] = useState(0);
  const [kanbanDragItem, setKanbanDragItem] = useState<any | null>(null);
  const [kanbanDragOverColumn, setKanbanDragOverColumn] = useState<
    string | null
  >(null);
  const [relatedActivitySummaries, setRelatedActivitySummaries] = useState<Record<string, RelatedActivitySummary>>({});
  const [kanbanSettlingRecordId, setKanbanSettlingRecordId] = useState<string | null>(null);
  const [allUsers, setAllUsers] = useState<any[]>(
    () => cachedOptionSnapshot?.allUsers || [],
  );
  const [allRoles, setAllRoles] = useState<any[]>(
    () => cachedOptionSnapshot?.allRoles || [],
  );
  const [modulePermissions, setModulePermissions] = useState<ModulePermissionConfig>({});
  const [permissionViewConditions, setPermissionViewConditions] =
    useState<ViewConditionGroup | null>(null);
  const [permissionConditionLoading, setPermissionConditionLoading] = useState(false);
  const [conditionMatchedRows, setConditionMatchedRows] = useState<any[] | null>(null);
  const [
    clientPermissionPaginationActive,
    setClientPermissionPaginationActive,
  ] = useState(false);
  const [permissionFilters, setPermissionFilters] = useState<CrudFilters>([]);
  const [currentUserRoleId, setCurrentUserRoleId] = useState<string | null>(
    null,
  );
  const [localListRevision, setLocalListRevision] = useState(0);
  // Server-confirmed row changes applied in place on the list page. Each entry
  // only applies while it is newer than the page data, so a later full fetch
  // naturally supersedes it.
  const [listLiveChanges, setListLiveChanges] = useState<Array<{ stamp: number; change: ModuleListLiveRowChange }>>([]);
  const [listSilentRefetching, setListSilentRefetching] = useState(false);
  const [relatedActivityRefreshSeed, setRelatedActivityRefreshSeed] = useState(0);
  const [currentPermissionMap, setCurrentPermissionMap] =
    useState<PermissionMap | null>(null);
  const [currentSoftwareRole, setCurrentSoftwareRole] = useState<string | null>(
    null,
  );
  const [recordLockMap, setRecordLockMap] = useState<
    Map<string, RecordLockState>
  >(() => new Map());
  const [recordApprovalMap, setRecordApprovalMap] = useState<
    Map<string, RecordApprovalState>
  >(() => new Map());
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<"all" | RecordApprovalStatus>("all");
  const [approvalMapRefreshTick, setApprovalMapRefreshTick] = useState(0);
  useEffect(() => subscribeRecordApprovalChanges((event) => {
    if (!event.moduleId || event.moduleId === resolvedModuleId) {
      setApprovalMapRefreshTick((tick) => tick + 1);
    }
  }), [resolvedModuleId]);
  const [recordLockMapLoading, setRecordLockMapLoading] = useState(false);
  const [bulkRecordLockSaving, setBulkRecordLockSaving] = useState(false);
  const [allowedRoleIds, setAllowedRoleIds] = useState<string[]>([]);
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>([]);
  const [isBulkProductsModalOpen, setIsBulkProductsModalOpen] = useState(false);
  const [isWorkflowsModalOpen, setIsWorkflowsModalOpen] = useState(false);
  const [isGoalsModalOpen, setIsGoalsModalOpen] = useState(false);
  const [isExcelImportModalOpen, setIsExcelImportModalOpen] = useState(false);
  const [isRetailInvoiceSettingsOpen, setIsRetailInvoiceSettingsOpen] =
    useState(false);
  const [isBulkSmsComposerOpen, setIsBulkSmsComposerOpen] = useState(false);
  const [isBulkAccountingModalOpen, setIsBulkAccountingModalOpen] = useState(false);
  const [canEditJournalEntries, setCanEditJournalEntries] = useState(false);
  const [bulkPostingJournalEntries, setBulkPostingJournalEntries] = useState(false);
  const [bulkSendingIdeasToCalendar, setBulkSendingIdeasToCalendar] = useState(false);
  const [isListAiDrawerOpen, setIsListAiDrawerOpen] = useState(false);
  const [listAiInitialPrompt, setListAiInitialPrompt] = useState("");
  const [voipCallSyncing, setVoipCallSyncing] = useState(false);
  const [bulkSmsRecipients, setBulkSmsRecipients] = useState<string[]>([]);
  const [bulkSmsSourceRecords, setBulkSmsSourceRecords] = useState<
    Array<Record<string, any>>
  >([]);
  const [bulkSmsSourceRecord, setBulkSmsSourceRecord] = useState<Record<
    string,
    any
  > | null>(null);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [mergeRecords, setMergeRecords] = useState<Array<Record<string, any>>>(
    [],
  );
  const [mergeLoading, setMergeLoading] = useState(false);
  const [mergeSubmitting, setMergeSubmitting] = useState(false);
  const [canOpenWorkflows, setCanOpenWorkflows] = useState(true);
  const [canOpenGoals, setCanOpenGoals] = useState(true);
  const [canShowGoalCards, setCanShowGoalCards] = useState(true);
  const [hasMobileGoalCard, setHasMobileGoalCard] = useState(false);
  const [isListPrintModalOpen, setIsListPrintModalOpen] = useState(false);
  const [isOnlineCatalogManagerOpen, setIsOnlineCatalogManagerOpen] =
    useState(false);
  const [isWooSyncModalOpen, setIsWooSyncModalOpen] = useState(false);
  const [isBillboardStatusChangeOpen, setIsBillboardStatusChangeOpen] =
    useState(false);
  const [listPrintRows, setListPrintRows] = useState<any[]>([]);
  const [bulkBuildTarget, setBulkBuildTarget] = useState<BulkBuildTarget>(null);
  const [previewRecordId, setPreviewRecordId] = useState<string | null>(null);
  const [saasUserDrawerRecord, setSaasUserDrawerRecord] =
    useState<SaasAdminUserRow | null>(null);
  const [saasOrgDrawerRecord, setSaasOrgDrawerRecord] = useState<any | null>(
    null,
  );
  const [taskRelationOptionsByField, setTaskRelationOptionsByField] = useState<
    Record<string, any[]>
  >({});
  const stableFiltersKey = useMemo(
    () => JSON.stringify(effectiveInitialFilters),
    [effectiveInitialFilters],
  );
  const surveyTemplateScopedId = useMemo(
    () =>
      baseModuleConfig && supportsWebFormTemplateRuntime(baseModuleConfig)
        ? getSurveyTemplateScopedIdFromCrudFilters(
            buildMergedFilters(viewFiltersState, searchTerm, columnFilters),
          )
        : null,
    [baseModuleConfig, columnFilters, searchTerm, viewFiltersState],
  );

  useEffect(() => {
    let cancelled = false;
    if (
      !baseModuleConfig ||
      !supportsWebFormTemplateRuntime(baseModuleConfig) ||
      !surveyTemplateScopedId
    ) {
      setSurveyTemplateSnapshot(normalizeSurveyTemplateSnapshot({}));
      return () => {
        cancelled = true;
      };
    }

    const run = async () => {
      try {
        const definition = await loadSurveyTemplateDefinition(
          supabase,
          surveyTemplateScopedId,
        );
        if (cancelled) return;
        setSurveyTemplateSnapshot(
          normalizeSurveyTemplateSnapshot(definition?.snapshot || {}),
        );
      } catch {
        if (!cancelled) {
          setSurveyTemplateSnapshot(normalizeSurveyTemplateSnapshot({}));
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [baseModuleConfig, surveyTemplateScopedId]);
  const moduleListRowSelect = useMemo(
    () =>
      buildModuleListRowSelect(moduleConfig, visibleColumns, {
        viewMode,
        kanbanGroupBy,
        calendarDateField,
        filters: effectiveInitialFilters,
        sorters: defaultSorters,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      calendarDateField,
      defaultSorters,
      stableFiltersKey,
      kanbanGroupBy,
      moduleConfig,
      viewMode,
      visibleColumns,
    ],
  );
  const moduleListDeferredFieldKeys = useMemo(
    () =>
      viewMode === ViewMode.LIST
        ? collectDeferredModuleListFieldKeys(
            moduleConfig?.id,
            getModuleListVisibleFields(
              moduleConfig,
              visibleColumns || undefined,
            ) as any[],
          )
        : [],
    [moduleConfig, viewMode, visibleColumns],
  );
  const hasInitializedModuleStateRef = useRef(false);
  const lastFilterSyncSignatureRef = useRef<string>(
    JSON.stringify([viewFiltersState, searchTerm, columnFilters]),
  );
  const autoSortSyncDoneRef = useRef(false);
  const lastRequestedPageSizeRef = useRef<number | null>(null);
  const lastAppliedFiltersSignatureRef = useRef<string | null>(null);
  const utilitySlotRef = useRef<HTMLDivElement | null>(null);
  const tagViewFilterIdsCacheRef = useRef<{
    signature: string;
    ids: string[];
  } | null>(null);
  const moduleListLiveRefreshTimerRef = useRef<number | null>(null);
  const liveRecordQueueRef = useRef<Map<string, string>>(new Map());
  const liveRecordTimerRef = useRef<number | null>(null);
  const kanbanLastLoadKeyRef = useRef<string | null>(null);
  const nonListLastLoadKeyRef = useRef<string | null>(null);
  const kanbanColumnsRef = useRef<Record<string, KanbanColumnData>>({});
  const moduleListLiveRefetchingRef = useRef(false);
  const moduleListLivePendingMarkerRef =
    useRef<ModuleListLocalInvalidationMarker | null>(null);
  const [hasListInitialPaintCompleted, setHasListInitialPaintCompleted] =
    useState(false);
  const [deferredModuleRowsById, setDeferredModuleRowsById] = useState<
    Record<string, any>
  >({});
  const [utilitySlotHeight, setUtilitySlotHeight] = useState<number | null>(
    null,
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth < 768;
  });
  const [isMobileViewModeSheetOpen, setIsMobileViewModeSheetOpen] =
    useState(false);
  const refineProvider = useMemo(
    () =>
      createSchemaCompatibleDataProvider(refineSupabaseDataProvider(supabase)),
    [],
  );
  const moduleListLiveInvalidationEnabled = useMemo(
    () => isModuleListLiveInvalidationEnabled(resolvedModuleId),
    [resolvedModuleId],
  );
  const moduleListLiveInvalidationSupportedView = useMemo(
    () => isModuleListLiveInvalidationSupportedView(viewMode),
    [viewMode],
  );
  const isListView = viewMode === ViewMode.LIST;
  const isKanbanView = viewMode === ViewMode.KANBAN;

  const {
    tableProps,
    tableQueryResult,
    setFilters,
    sorters,
    setSorters,
    current,
    setCurrent,
    pageSize,
    setPageSize,
  } = useTable({
    resource: dataResource,
    meta: {
      select: moduleListRowSelect,
      count: MODULE_LIST_PLANNED_COUNT_MODULE_IDS.has(
        String(resolvedModuleId || ""),
      )
        ? "planned"
        : "exact",
    },
    sorters: { initial: ensureStableCrudSorters(defaultSorters) },
    pagination: {
      current: Math.max(1, Number(persistedState?.currentPage || 1)),
      pageSize: Math.max(1, Number(persistedState?.pageSize || DEFAULT_LIST_PAGE_SIZE)),
    },
    queryOptions: {
      // Kanban has its own per-column paginator. Keeping this list query active
      // used to download a redundant first page beside the full Kanban payload.
      enabled: !!dataResource && isListView,
      staleTime: 60_000,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    filters: {
      permanent: (moduleConfig?.permanentFilters ?? []) as any,
      initial: effectiveInitialFilters,
    },
    syncWithLocation: false,
  });

  const clientPermissionTotal = conditionMatchedRows?.length ?? 0;
  const conditionPageSize = Math.max(1, Number(pageSize || DEFAULT_LIST_PAGE_SIZE));
  const lastConditionPage = Math.max(1, Math.ceil(clientPermissionTotal / conditionPageSize));
  const conditionPage = Math.min(Math.max(1, Number(current || 1)), lastConditionPage);
  const clientPermissionPageRows = useMemo(() => {
    if (!conditionMatchedRows) return [];
    if (!isListView) return conditionMatchedRows;
    const offset = (conditionPage - 1) * conditionPageSize;
    return conditionMatchedRows.slice(offset, offset + conditionPageSize);
  }, [conditionMatchedRows, conditionPage, conditionPageSize, isListView]);
  const permissionConditionAllowedIds = useMemo(() => conditionMatchedRows
    ? new Set(clientPermissionPageRows.map((record) => String(record.id)))
    : null, [clientPermissionPageRows, conditionMatchedRows]);

  useEffect(() => {
    if (conditionMatchedRows && isListView && Number(current || 1) > lastConditionPage) setCurrent?.(lastConditionPage);
  }, [conditionMatchedRows, current, isListView, lastConditionPage, setCurrent]);

  const { mutate: deleteMany } = useDeleteMany();

  const baseLoading = tableQueryResult.isLoading;
  const baseQueryPending = baseLoading || tableQueryResult.isFetching;
  const baseAllData = tableQueryResult.data?.data || EMPTY_ROWS;
  const baseHasQueryResult =
    !!tableQueryResult.data || !!tableQueryResult.error;
  const kanbanRows = useMemo(
    () => Object.values(kanbanColumns).flatMap((column) => column.rows || []),
    [kanbanColumns],
  );
  const stableSorters = useMemo(
    () =>
      ensureStableCrudSorters(
        resolveCrudSortersWithDefault(sorters as CrudSort[], moduleConfig),
      ),
    [moduleConfig, sorters],
  );
  const visibleSorters = useMemo(
    () => stripStableIdSorter(stableSorters),
    [stableSorters],
  );
  const activeTagViewFilters = useMemo(
    () =>
      (viewFiltersState || [])
        .map((item: any) => getTagViewFilterMeta(item, moduleConfig))
        .filter(Boolean) as Array<{
        fieldKey: string;
        sourceOperator: string;
        selectedCount?: unknown;
        tagIds: string[];
      }>,
    [moduleConfig, viewFiltersState],
  );
  const normalizedActiveTagViewFilters = useMemo(
    () =>
      activeTagViewFilters.map((item) => ({
        sourceOperator: String(item?.sourceOperator || "eq").trim(),
        selectedCount: Number((item as any)?.selectedCount),
        tagIds: (Array.isArray(item?.tagIds) ? item.tagIds : [])
          .map((tagId) => String(tagId || "").trim())
          .filter(Boolean),
      })),
    [activeTagViewFilters],
  );
  const hasActiveTagViewFilters = activeTagViewFilters.length > 0;
  const loading =
    permissionConditionLoading ||
    (isListView
      ? clientPermissionPaginationActive
        ? permissionConditionLoading
        : hasActiveTagViewFilters
          ? tagViewFilterLoading
          : baseLoading
      : isKanbanView
        ? kanbanLoading
        : nonListLoading);
  const queryPending =
    permissionConditionLoading ||
    (isListView
      ? clientPermissionPaginationActive
        ? permissionConditionLoading
        : hasActiveTagViewFilters
          ? tagViewFilterLoading
          : baseQueryPending
      : isKanbanView
        ? kanbanLoading
        : nonListLoading);
  const sourceAllData = clientPermissionPaginationActive
    ? clientPermissionPageRows
    : isListView
      ? hasActiveTagViewFilters
        ? tagViewFilterRows
        : baseAllData
      : isKanbanView
        ? kanbanRows
        : nonListRows;
  const allData = useMemo(() => {
    const listFetchedAt = isListView ? Number(tableQueryResult.dataUpdatedAt || 0) : 0;
    const locallyPatched = applyModuleListLocalChanges(sourceAllData, currentOrgId, resolvedModuleId, listFetchedAt, currentUserId);
    if (!isListView || listLiveChanges.length === 0) return locallyPatched;
    const pendingLiveChanges = listLiveChanges
      .filter((entry) => entry.stamp > listFetchedAt)
      .map((entry) => entry.change);
    return pendingLiveChanges.length ? applyLiveRowChangesToRows(locallyPatched, pendingLiveChanges) : locallyPatched;
  }, [sourceAllData, currentOrgId, currentUserId, resolvedModuleId, isListView, tableQueryResult.dataUpdatedAt, localListRevision, listLiveChanges]);
  const effectiveBaseAllData = useMemo(() => {
    if (
      resolvedModuleId !== "cash_bank_operations" ||
      cashBankFallbackRows.length === 0
    )
      return allData;
    const existingIds = new Set(
      (allData || [])
        .map((row: any) => String(row?.id || "").trim())
        .filter(Boolean),
    );
    const fallbackRows = cashBankFallbackRows.filter(
      (row: any) => !existingIds.has(String(row?.id || "").trim()),
    );
    return [...(allData || []), ...fallbackRows];
  }, [allData, cashBankFallbackRows, resolvedModuleId]);
  const deferredModuleRowsSignature = useMemo(
    () =>
      (effectiveBaseAllData || [])
        .map(
          (row: any) =>
            `${String(row?.id || "").trim()}:${String(row?.updated_at || "").trim()}`,
        )
        .filter((value: string) => !value.startsWith(":"))
        .join("|"),
    [effectiveBaseAllData],
  );

  useEffect(() => {
    if (
      viewMode !== ViewMode.LIST ||
      !dataResource ||
      moduleListDeferredFieldKeys.length === 0 ||
      effectiveBaseAllData.length === 0
    ) {
      setDeferredModuleRowsById((current) =>
        Object.keys(current).length > 0 ? {} : current,
      );
      return;
    }

    let cancelled = false;
    void fetchDeferredModuleListFields({
      supabaseClient: supabase,
      orgId: currentOrgId,
      resource: dataResource,
      rows: effectiveBaseAllData,
      fieldKeys: moduleListDeferredFieldKeys,
    })
      .then((rowsById) => {
        if (!cancelled) setDeferredModuleRowsById(rowsById);
      })
      .catch((error) => {
        if (!cancelled) {
          console.warn("Could not load deferred module list fields", error);
          setDeferredModuleRowsById({});
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentOrgId,
    dataResource,
    deferredModuleRowsSignature,
    effectiveBaseAllData,
    moduleListDeferredFieldKeys,
    viewMode,
  ]);

  const effectiveAllData = useMemo(
    () =>
      (effectiveBaseAllData || []).map((row: any) => {
        const deferredRow =
          deferredModuleRowsById[String(row?.id || "").trim()];
        return deferredRow ? { ...row, ...deferredRow } : row;
      }),
    [deferredModuleRowsById, effectiveBaseAllData],
  );

  // Keyed by the visible record ids so in-place row patches do not re-query
  // every activity summary; live record refreshes bump the dedicated seed.
  const relatedActivityRecordIdsKey = useMemo(
    () => effectiveAllData.map((row: any) => String(row?.id || '').trim()).filter(Boolean).slice(0, 200).join(','),
    [effectiveAllData],
  );
  useEffect(() => {
    const activityTab = (moduleConfig?.relatedTabs || []).find((tab: any) => String(tab?.targetModule || '') === 'tasks' && tab?.foreignKey);
    if (!activityTab || !relatedActivityRecordIdsKey || !currentOrgId) {
      setRelatedActivitySummaries((current) => Object.keys(current).length ? {} : current);
      return;
    }
    const foreignKey = String(activityTab.foreignKey);
    const recordIds = relatedActivityRecordIdsKey.split(',');
    if (!recordIds.length) return;
    let cancelled = false;
    void supabase.from('tasks').select(`id,${foreignKey},status,due_date`).eq('org_id', currentOrgId).in(foreignKey, recordIds).limit(2000).then(({ data, error }) => {
      if (cancelled || error) return;
      const next: Record<string, RelatedActivitySummary> = {};
      recordIds.forEach((id) => { next[id] = { total: 0, completed: 0, overdue: 0, upcoming: 0, open: 0 }; });
      (Array.isArray(data) ? data : []).forEach((row: any) => {
        const id = String(row?.[foreignKey] || '').trim();
        if (!id) return;
        const summary = next[id] || { total: 0, completed: 0, overdue: 0, upcoming: 0, open: 0 };
        summary.total += 1;
        const status = String(row?.status || '').toLowerCase();
        const done = ['done', 'completed', 'complete', 'closed', 'finished'].includes(status);
        if (done) summary.completed += 1;
        else {
          const due = row?.due_date ? new Date(row.due_date).getTime() : NaN;
          if (Number.isFinite(due) && due < Date.now()) summary.overdue += 1;
          else if (Number.isFinite(due) && due - Date.now() <= 7 * 86400000) summary.upcoming += 1;
          else summary.open += 1;
        }
        next[id] = summary;
      });
      setRelatedActivitySummaries(next);
    });
    return () => { cancelled = true; };
  }, [relatedActivityRecordIdsKey, moduleConfig?.relatedTabs, currentOrgId, kanbanRefreshSeed, relatedActivityRefreshSeed]);
  const hasQueryResult = isListView
    ? clientPermissionPaginationActive
      ? !permissionConditionLoading || clientPermissionPageRows.length > 0
      : hasActiveTagViewFilters
        ? !tagViewFilterLoading || tagViewFilterRows.length > 0
        : baseHasQueryResult
    : isKanbanView
      ? kanbanReady
      : nonListReady;
  const selectedRows = useMemo(
    () =>
      selectedRowKeys
        .map((key) => selectedRowsMap[String(key)])
        .filter(Boolean),
    [selectedRowKeys, selectedRowsMap],
  );
  const isRecordIdLocked = useCallback(
    (recordId?: string | null, fallbackRecord?: any) => {
      const normalizedId = String(recordId || fallbackRecord?.id || "").trim();
      if (!normalizedId) return false;
      return (
        recordLockMap.has(normalizedId) ||
        getRecordLockStateFromRecord(fallbackRecord).isLocked
      );
    },
    [recordLockMap],
  );
  const hasLockedSelectedRows = useMemo(
    () =>
      selectedRowKeys.some((key) =>
        isRecordIdLocked(String(key), selectedRowsMap[String(key)]),
      ),
    [isRecordIdLocked, selectedRowKeys, selectedRowsMap],
  );
  const allSelectedRowsLocked = useMemo(
    () =>
      selectedRowKeys.length > 0 &&
      selectedRowKeys.every((key) =>
        isRecordIdLocked(String(key), selectedRowsMap[String(key)]),
      ),
    [isRecordIdLocked, selectedRowKeys, selectedRowsMap],
  );
  const allSelectedPendingInProductionOrders = useMemo(() => {
    if (resolvedModuleId !== "production_orders") return false;
    if (!selectedRows.length) return false;
    return selectedRows.every(
      (row: any) => String(row?.status || "") === "pending",
    );
  }, [resolvedModuleId, selectedRows]);
  const canBulkSendSms = useMemo(
    () =>
      ["customers", "suppliers", "employees"].includes(
        String(resolvedModuleId || ""),
      ),
    [resolvedModuleId],
  );
  const showContentSkeleton = queryPending && !hasQueryResult;
  const bulkBuildSourceModule = getBulkBuildSourceModule(resolvedModuleId);
  const isListPageSizeReady =
    viewMode !== ViewMode.LIST || Number(pageSize || 0) > 0;
  const totalFilteredRecordCount = useMemo(() => {
    if (
      resolvedModuleId === "cash_bank_operations" &&
      cashBankFallbackRows.length > 0
    ) {
      return effectiveAllData.length;
    }
    if (isKanbanView) {
      return Object.values(kanbanColumns).reduce(
        (total, column) => total + Number(column?.total || 0),
        0,
      );
    }
    if (!isListView) {
      return Number(nonListTotal || effectiveAllData.length || 0);
    }
    if (clientPermissionPaginationActive) {
      return Number(clientPermissionTotal || 0);
    }
    if (hasActiveTagViewFilters) {
      return Number(tagViewFilterTotal || 0);
    }
    const paginationConfig = tableProps?.pagination as
      { total?: number } | undefined;
    const paginationTotal = Number(paginationConfig?.total || 0);
    return Number(paginationTotal || tableQueryResult.data?.total || 0);
  }, [
    cashBankFallbackRows.length,
    clientPermissionPaginationActive,
    clientPermissionTotal,
    effectiveAllData.length,
    hasActiveTagViewFilters,
    isKanbanView,
    isListView,
    kanbanColumns,
    nonListTotal,
    resolvedModuleId,
    tableProps?.pagination,
    tableQueryResult.data?.total,
    tagViewFilterTotal,
  ]);
  const effectiveTablePagination = useMemo(() => {
    if (
      resolvedModuleId === "cash_bank_operations" &&
      cashBankFallbackRows.length > 0
    ) {
      return {
        ...(tableProps.pagination || {}),
        total: effectiveAllData.length,
        current: Math.max(1, Number(current || 1)),
        pageSize: Math.max(1, Number(pageSize || DEFAULT_LIST_PAGE_SIZE)),
      };
    }
    if (clientPermissionPaginationActive) {
      return {
        ...(tableProps.pagination || {}),
        total: clientPermissionTotal,
        current: Math.max(1, Number(current || 1)),
        pageSize: Math.max(1, Number(pageSize || DEFAULT_LIST_PAGE_SIZE)),
      };
    }
    if (!hasActiveTagViewFilters) return tableProps.pagination;
    return {
      ...(tableProps.pagination || {}),
      total: tagViewFilterTotal,
      current: Math.max(1, Number(current || 1)),
      pageSize: Math.max(1, Number(pageSize || DEFAULT_LIST_PAGE_SIZE)),
    };
  }, [
    cashBankFallbackRows.length,
    clientPermissionPaginationActive,
    clientPermissionTotal,
    current,
    effectiveAllData.length,
    hasActiveTagViewFilters,
    pageSize,
    resolvedModuleId,
    tableProps.pagination,
    tagViewFilterTotal,
  ]);

  const fetchRowsByIdsPreservingOrder = useCallback(
    async (ids: string[], serverFilters: CrudFilters, conditionFields?: readonly string[]) => {
      if (!ids.length || !resolvedModuleId) return [];
      const resource = dataResource || resolvedModuleId;
      const CHUNK_SIZE = 500;
      const rowById = new Map<string, any>();

      for (let index = 0; index < ids.length; index += CHUNK_SIZE) {
        const chunkIds = ids.slice(index, index + CHUNK_SIZE);
        const response = await refineProvider.getList({
          resource,
          pagination: { current: 1, pageSize: Math.max(chunkIds.length, 1) },
          sorters: stableSorters,
          filters: [
            ...serverFilters,
            { field: "id", operator: "in", value: chunkIds } as any,
          ],
          meta: {
            select: buildModuleListRowSelect(moduleConfig, visibleColumns, {
              viewMode,
              kanbanGroupBy,
              calendarDateField,
              filters: serverFilters,
              conditionFields,
              sorters: stableSorters,
            }),
          },
        });
        const rows = Array.isArray(response?.data) ? response.data : [];
        rows.forEach((row: any) => {
          const rowId = String(row?.id || "").trim();
          if (rowId) {
            rowById.set(rowId, row);
          }
        });
      }

      return ids.map((id) => rowById.get(id)).filter(Boolean);
    },
    [
      calendarDateField,
      dataResource,
      refineProvider,
      kanbanGroupBy,
      moduleConfig,
      resolvedModuleId,
      stableSorters,
      viewMode,
      visibleColumns,
    ],
  );

  const fetchAllRowsForFilters = useCallback(
    async (
      serverFilters: CrudFilters,
      conditionFields?: readonly string[],
      onPage?: (rows: any[]) => Promise<boolean>,
    ) => {
      if (!resolvedModuleId) {
        return { rows: [], total: 0 };
      }
      const resource = dataResource || resolvedModuleId;
      const SCAN_PAGE_SIZE = 500;
      const rows: any[] = [];
      let currentPage = 1;
      let totalPages = 1;
      let resolvedTotal = 0;

      while (currentPage <= totalPages) {
        const response = await refineProvider.getList({
          resource,
          pagination: { current: currentPage, pageSize: SCAN_PAGE_SIZE },
          sorters: stableSorters,
          filters: serverFilters,
          meta: {
            select: buildModuleListRowSelect(moduleConfig, visibleColumns, {
              viewMode,
              kanbanGroupBy,
              calendarDateField,
              filters: serverFilters,
              conditionFields,
              sorters: stableSorters,
            }),
          },
        });

        const pageRows = Array.isArray(response?.data) ? response.data : [];
        if (onPage) {
          if (!await onPage(pageRows)) break;
        } else {
          rows.push(...pageRows);
        }

        if (currentPage === 1) {
          resolvedTotal = Number(response?.total || 0);
          if (resolvedTotal > 0) {
            totalPages = Math.max(1, Math.ceil(resolvedTotal / SCAN_PAGE_SIZE));
          } else if (pageRows.length < SCAN_PAGE_SIZE) {
            break;
          } else {
            totalPages = Number.MAX_SAFE_INTEGER;
          }
        } else if (
          pageRows.length < SCAN_PAGE_SIZE &&
          totalPages === Number.MAX_SAFE_INTEGER
        ) {
          break;
        }

        if (pageRows.length === 0) break;
        currentPage += 1;
      }

      return {
        rows,
        total: resolvedTotal || rows.length,
      };
    },
    [
      calendarDateField,
      dataResource,
      refineProvider,
      kanbanGroupBy,
      moduleConfig,
      resolvedModuleId,
      stableSorters,
      viewMode,
      visibleColumns,
    ],
  );

  const fetchKanbanColumnPage = useCallback(
    async (
      columnValue: unknown,
      serverFilters: CrudFilters,
      page = 1,
      pageSize = getDefaultKanbanPageSize(),
    ) => {
      if (!resolvedModuleId || !dataResource || !kanbanGroupBy) {
        return { rows: [] as any[], total: 0 };
      }
      const response = await refineProvider.getList({
        resource: dataResource,
        pagination: { current: page, pageSize },
        sorters: stableSorters,
        filters: [
          ...serverFilters,
          {
            field: kanbanGroupBy,
            operator: "eq",
            value: columnValue,
          } as CrudFilter,
        ],
        meta: {
          count: "exact",
          select: buildModuleListRowSelect(moduleConfig, visibleColumns, {
            viewMode,
            kanbanGroupBy,
            calendarDateField,
            filters: serverFilters,
            sorters: stableSorters,
          }),
        },
      });
      return {
        rows: Array.isArray(response?.data) ? response.data : [],
        total: Number(response?.total || 0),
      };
    },
    [
      calendarDateField,
      dataResource,
      refineProvider,
      kanbanGroupBy,
      moduleConfig,
      resolvedModuleId,
      stableSorters,
      viewMode,
      visibleColumns,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.from("tags").select("id,title").limit(1000);
        if (cancelled || !Array.isArray(data)) return;
        const next: Record<string, string> = {};
        data.forEach((row: any) => {
          const id = String(row?.id || "").trim();
          const title = String(row?.title || "").trim();
          if (id && title) next[id] = title;
        });
        setOrgTagLabelsById(next);
      } catch {
        // Fallback to visible record tags map.
      }
    })();
    return () => { cancelled = true; };
  }, [resolvedModuleId]);

  const fetchOrderedIdsForFilters = useCallback(
    async (serverFilters: CrudFilters) => {
      if (!resolvedModuleId || !dataResource) return [];
      const sanitizedFilters = (serverFilters || []).filter(
        (item: any) =>
          item &&
          item._isTagViewFilter !== true &&
          String(item.field || "").trim() !== TAG_VIEW_FILTER_FIELD,
      );

      const orderedIds: string[] = [];
      const SCAN_PAGE_SIZE = 1000;
      let scanPage = 1;
      let totalPages = 1;

      while (scanPage <= totalPages) {
        const response = await refineProvider.getList({
          resource: dataResource,
          pagination: { current: scanPage, pageSize: SCAN_PAGE_SIZE },
          sorters: stableSorters,
          filters: sanitizedFilters,
          meta: { select: "id" },
        });

        const rows = Array.isArray(response?.data) ? response.data : [];
        orderedIds.push(
          ...rows
            .map((row: any) => String(row?.id || "").trim())
            .filter(Boolean),
        );

        if (scanPage === 1) {
          const totalRows = Number(response?.total || 0);
          if (totalRows > 0) {
            totalPages = Math.max(1, Math.ceil(totalRows / SCAN_PAGE_SIZE));
          } else if (rows.length < SCAN_PAGE_SIZE) {
            break;
          } else {
            totalPages = Number.MAX_SAFE_INTEGER;
          }
        } else if (
          rows.length < SCAN_PAGE_SIZE &&
          totalPages === Number.MAX_SAFE_INTEGER
        ) {
          break;
        }

        if (rows.length === 0) break;
        scanPage += 1;
      }

      return orderedIds;
    },
    [dataResource, refineProvider, resolvedModuleId, stableSorters],
  );

  const resolveOrderedTagFilteredIds = useCallback(
    async (serverFilters: CrudFilters) => {
      if (!resolvedModuleId || !dataResource) return [];

      const cacheSignature = JSON.stringify({
        moduleId: resolvedModuleId,
        dataResource,
        filters: serverFilters,
        sorters: stableSorters,
        tagFilters: normalizedActiveTagViewFilters,
      });

      if (tagViewFilterIdsCacheRef.current?.signature === cacheSignature) {
        return tagViewFilterIdsCacheRef.current.ids;
      }

      const needsAllTaggedUniverse = normalizedActiveTagViewFilters.some(
        (item) => {
          const operator = String(item?.sourceOperator || "eq").trim();
          return (
            operator === "is_null" ||
            operator === "not_null" ||
            operator === "multi_count_gt" ||
            operator === "multi_count_lt"
          );
        },
      );
      const hasNegativeTagFilter = normalizedActiveTagViewFilters.some(
        (item) => {
          const operator = String(item?.sourceOperator || "eq").trim();
          return (
            operator === "neq" ||
            operator === "not_in" ||
            operator === "not_contains"
          );
        },
      );
      const unionTagIds = Array.from(
        new Set(
          normalizedActiveTagViewFilters
            .flatMap((item) => item.tagIds)
            .filter(Boolean),
        ),
      );
      const TAG_FAST_FILTER_LIMIT = 80;
      const [selectedTagIdMap, allTagIdMap] = await Promise.all([
        unionTagIds.length > 0
          ? fetchRecordTagIdMap(supabase, resolvedModuleId, {
              tagIds: unionTagIds,
            })
          : Promise.resolve({} as Record<string, string[]>),
        needsAllTaggedUniverse
          ? fetchRecordTagIdMap(supabase, resolvedModuleId)
          : Promise.resolve({} as Record<string, string[]>),
      ]);

      const selectedTagsByRecord = new Map<string, Set<string>>(
        Object.entries(selectedTagIdMap).map(([recordId, tagIds]) => [
          recordId,
          new Set(tagIds),
        ]),
      );
      const allTagsByRecord = new Map<string, Set<string>>(
        Object.entries(allTagIdMap).map(([recordId, tagIds]) => [
          recordId,
          new Set(tagIds),
        ]),
      );

      const taggedRecordIds = needsAllTaggedUniverse
        ? new Set(Array.from(allTagsByRecord.keys()))
        : null;

      const positiveMatchSets: Array<Set<string>> = [];
      const excludedRecordIds = new Set<string>();
      const buildMatchedRecordIdSet = (tagIds: string[]) => {
        const matched = new Set<string>();
        if (tagIds.length === 0) return matched;
        selectedTagsByRecord.forEach((recordTagIds, recordId) => {
          if (tagIds.some((tagId) => recordTagIds.has(tagId))) {
            matched.add(recordId);
          }
        });
        return matched;
      };

      normalizedActiveTagViewFilters.forEach((tagFilter) => {
        const operator = String(tagFilter.sourceOperator || "eq").trim();
        const tagIds = tagFilter.tagIds;

        if (operator === "multi_count_gt" || operator === "multi_count_lt") {
          const selectedCount = Number(tagFilter.selectedCount);
          if (!Number.isFinite(selectedCount) || selectedCount < 0) {
            positiveMatchSets.push(new Set<string>());
            return;
          }
          const matchedRecordIds = new Set<string>();
          (taggedRecordIds || new Set<string>()).forEach((recordId) => {
            const count = (allTagsByRecord.get(recordId) || new Set<string>())
              .size;
            if (
              (operator === "multi_count_gt" && count > selectedCount) ||
              (operator === "multi_count_lt" && count < selectedCount)
            ) {
              matchedRecordIds.add(recordId);
            }
          });
          positiveMatchSets.push(matchedRecordIds);
          return;
        }

        if (operator === "not_null") {
          positiveMatchSets.push(taggedRecordIds || new Set<string>());
          return;
        }

        if (operator === "is_null") {
          (taggedRecordIds || new Set<string>()).forEach((recordId) =>
            excludedRecordIds.add(recordId),
          );
          return;
        }

        const matchedRecordIds = buildMatchedRecordIdSet(tagIds);
        if (operator === "eq" || operator === "in" || operator === "contains") {
          positiveMatchSets.push(matchedRecordIds);
          return;
        }

        if (
          operator === "neq" ||
          operator === "not_in" ||
          operator === "not_contains"
        ) {
          matchedRecordIds.forEach((recordId) =>
            excludedRecordIds.add(recordId),
          );
        }
      });

      const includedRecordIds =
        positiveMatchSets.length > 0
          ? positiveMatchSets.reduce(
              (carry, currentSet) => {
                if (!carry) return new Set(currentSet);
                const next = new Set<string>();
                carry.forEach((recordId) => {
                  if (currentSet.has(recordId)) {
                    next.add(recordId);
                  }
                });
                return next;
              },
              null as Set<string> | null,
            )
          : null;

      if (includedRecordIds && includedRecordIds.size === 0) {
        tagViewFilterIdsCacheRef.current = {
          signature: cacheSignature,
          ids: [],
        };
        return [];
      }

      const canUseDirectIdFastPath =
        (!includedRecordIds ||
          includedRecordIds.size <= TAG_FAST_FILTER_LIMIT) &&
        (!excludedRecordIds.size ||
          excludedRecordIds.size <= TAG_FAST_FILTER_LIMIT) &&
        (includedRecordIds !== null ||
          excludedRecordIds.size > 0 ||
          needsAllTaggedUniverse ||
          hasNegativeTagFilter);

      if (canUseDirectIdFastPath) {
        const narrowedFilters: CrudFilters = [...serverFilters];
        if (includedRecordIds && includedRecordIds.size > 0) {
          narrowedFilters.push({
            field: "id",
            operator: "in",
            value: Array.from(includedRecordIds),
          } as any);
        }
        if (excludedRecordIds.size > 0) {
          narrowedFilters.push({
            field: "id",
            operator: "nin",
            value: Array.from(excludedRecordIds),
          } as any);
        }

        const orderedFilteredIds =
          await fetchOrderedIdsForFilters(narrowedFilters);
        tagViewFilterIdsCacheRef.current = {
          signature: cacheSignature,
          ids: orderedFilteredIds,
        };
        return orderedFilteredIds;
      }

      const tagsByRecord = needsAllTaggedUniverse
        ? allTagsByRecord
        : selectedTagsByRecord;

      const passesTagFilters = (recordId: string) => {
        const recordTagIds = tagsByRecord.get(recordId) || new Set<string>();
        const hasAnyTag = recordTagIds.size > 0;

        for (const tagFilter of normalizedActiveTagViewFilters) {
          const op = String(tagFilter.sourceOperator || "eq");
          const tagIds = tagFilter.tagIds;

          if (op === "multi_count_gt" || op === "multi_count_lt") {
            const selectedCount = Number(tagFilter.selectedCount);
            if (!Number.isFinite(selectedCount) || selectedCount < 0)
              return false;
            if (op === "multi_count_gt" && !(recordTagIds.size > selectedCount))
              return false;
            if (op === "multi_count_lt" && !(recordTagIds.size < selectedCount))
              return false;
            continue;
          }

          if (op === "is_null") {
            if (hasAnyTag) return false;
            continue;
          }

          if (op === "not_null") {
            if (!hasAnyTag) return false;
            continue;
          }

          if (tagIds.length === 0) continue;
          const hasSelectedTag = tagIds.some((tagId) =>
            recordTagIds.has(tagId),
          );

          if (op === "eq" || op === "in" || op === "contains") {
            if (!hasSelectedTag) return false;
            continue;
          }

          if (op === "neq" || op === "not_in" || op === "not_contains") {
            if (hasSelectedTag) return false;
            continue;
          }
        }

        return true;
      };
      const baseOrderedIds = await fetchOrderedIdsForFilters(serverFilters);
      const orderedFilteredIds = baseOrderedIds.filter((id) =>
        passesTagFilters(id),
      );

      tagViewFilterIdsCacheRef.current = {
        signature: cacheSignature,
        ids: orderedFilteredIds,
      };
      return orderedFilteredIds;
    },
    [
      dataResource,
      fetchOrderedIdsForFilters,
      normalizedActiveTagViewFilters,
      resolvedModuleId,
      stableSorters,
    ],
  );

  useEffect(() => {
    autoSortSyncDoneRef.current = false;
    lastRequestedPageSizeRef.current = null;
    lastAppliedFiltersSignatureRef.current = null;
    tagViewFilterIdsCacheRef.current = null;
    cashBankBackfillAttemptedRef.current = false;
    setCashBankFallbackRows([]);
    setTagViewFilterRows([]);
    setTagViewFilterTotal(0);
    setTagViewFilterLoading(false);
  }, [resolvedModuleId, viewMode]);

  useEffect(() => {
    if (
      resolvedModuleId !== "cash_bank_operations" ||
      queryPending ||
      cashBankBackfillAttemptedRef.current
    )
      return;
    cashBankBackfillAttemptedRef.current = true;
    let cancelled = false;

    const runBackfill = async () => {
      const loadFallbackRows = async () => {
        try {
          const fallbackRows = await fetchMissingCashBankFallbackRows(supabase);
          if (!cancelled)
            setCashBankFallbackRows(
              Array.isArray(fallbackRows) ? fallbackRows : [],
            );
        } catch (fallbackError) {
          if (!cancelled) {
            console.warn("cash bank fallback fetch failed", fallbackError);
            setCashBankFallbackRows([]);
          }
        }
      };

      try {
        const result = await backfillOperationalCashBankOperations(supabase);
        if (cancelled) return;
        if (
          result.inserted > 0 ||
          result.updated > 0 ||
          result.canceled > 0 ||
          result.sourceRecordsUpdated > 0
        ) {
          showListMessage(
            "success",
            `نقد و بانک همگام شد: ${toPersianNumber(result.inserted)} جدید، ${toPersianNumber(result.updated)} بروزرسانی، ${toPersianNumber(result.canceled)} لغو.`,
            5,
          );
          await tableQueryResult.refetch();
        }
        await loadFallbackRows();
      } catch (error) {
        if (cancelled) return;
        console.warn("cash bank backfill failed", error);
        await loadFallbackRows();
      }
    };

    void runBackfill();
    return () => {
      cancelled = true;
    };
  }, [queryPending, resolvedModuleId, showListMessage, tableQueryResult]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const updateViewport = () => setIsMobileViewport(window.innerWidth < 768);
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    if (isMobileViewport) return;
    setIsMobileViewModeSheetOpen(false);
  }, [isMobileViewport]);

  useEffect(() => {
    if (!resolvedModuleId || !isListView) return;
    const currentPageSize = Number(pageSize || 0);
    if (currentPageSize > 0) return;
    if (lastRequestedPageSizeRef.current === DEFAULT_LIST_PAGE_SIZE) return;
    lastRequestedPageSizeRef.current = DEFAULT_LIST_PAGE_SIZE;
    setPageSize(DEFAULT_LIST_PAGE_SIZE);
  }, [isListView, pageSize, resolvedModuleId, setPageSize]);

  useEffect(() => {
    if (autoSortSyncDoneRef.current) return;
    autoSortSyncDoneRef.current = true;
    if (areCrudSortersEqual(sorters as CrudSort[], stableSorters)) return;
    setSorters(stableSorters);
  }, [setSorters, sorters, stableSorters]);

  useEffect(() => {
    if (isListView || isKanbanView || !resolvedModuleId || !dataResource) {
      setNonListRows((prev) => (prev.length > 0 ? [] : prev));
      setNonListTotal((prev) => (prev !== 0 ? 0 : prev));
      setNonListLoading(false);
      setNonListReady(false);
      nonListLastLoadKeyRef.current = null;
      return;
    }

    let isActive = true;
    const serverFilters = buildMergedFilters(
      viewFiltersState,
      searchTerm,
      columnFilters,
    );
    // Reloading the same data set (live refresh, option/config identity
    // changes) keeps the current rows on screen and swaps them in place.
    const loadKey = JSON.stringify([resolvedModuleId, viewMode, hasActiveTagViewFilters, serverFilters]);
    const silent = nonListLastLoadKeyRef.current === loadKey;
    nonListLastLoadKeyRef.current = loadKey;

    const loadNonListRows = async () => {
      try {
        if (!silent) {
          setNonListLoading(true);
          setNonListReady(false);
        }

        if (hasActiveTagViewFilters) {
          const orderedIds = await resolveOrderedTagFilteredIds(serverFilters);
          const rows =
            orderedIds.length > 0
              ? await fetchRowsByIdsPreservingOrder(orderedIds, serverFilters)
              : [];
          if (!isActive) return;
          setNonListRows(rows);
          setNonListTotal(orderedIds.length);
          setNonListReady(true);
          return;
        }

        const { rows, total } = await fetchAllRowsForFilters(serverFilters);
        if (!isActive) return;
        setNonListRows(rows);
        setNonListTotal(total);
        setNonListReady(true);
      } catch (error) {
        if (!isActive) return;
        console.error("Error while loading non-list module rows:", error);
        if (!silent) {
          setNonListRows([]);
          setNonListTotal(0);
        }
        setNonListReady(true);
      } finally {
        if (isActive) {
          setNonListLoading(false);
        }
      }
    };

    void loadNonListRows();

    return () => {
      isActive = false;
    };
  }, [
    columnFilters,
    dataResource,
    fetchAllRowsForFilters,
    fetchRowsByIdsPreservingOrder,
    hasActiveTagViewFilters,
    isListView,
    isKanbanView,
    resolvedModuleId,
    resolveOrderedTagFilteredIds,
    searchTerm,
    tagViewFilterRefreshSeed,
    viewFiltersState,
    viewMode,
  ]);

  useEffect(() => {
    kanbanColumnsRef.current = kanbanColumns;
  }, [kanbanColumns]);

  const kanbanColumnOptions = useMemo(() => getModuleListGroupOptions(
    moduleConfig?.fields.find((field) => field.key === kanbanGroupBy),
    dynamicOptions,
  ), [moduleConfig, kanbanGroupBy, dynamicOptions]);

  useEffect(() => {
    if (!isKanbanView || !resolvedModuleId || !dataResource || !kanbanGroupBy) {
      setKanbanColumns((prev) => (Object.keys(prev).length > 0 ? {} : prev));
      setKanbanLoading(false);
      setKanbanReady(false);
      kanbanLastLoadKeyRef.current = null;
      return;
    }

    const columns = kanbanColumnOptions;
    if (columns.length === 0) {
      setKanbanColumns({});
      setKanbanLoading(false);
      setKanbanReady(true);
      return;
    }

    let isActive = true;
    const serverFilters = buildMergedFilters(
      viewFiltersState,
      searchTerm,
      columnFilters,
    );
    // A reload of the same board (live refresh, action result, option or
    // config identity change) keeps every card on screen, reloads at least as
    // many cards as each column already shows and swaps them in place.
    const loadKey = JSON.stringify([
      resolvedModuleId,
      kanbanGroupBy,
      hasActiveTagViewFilters,
      serverFilters,
      columns.map((column: any) => String(column?.value ?? "")),
    ]);
    const silent = kanbanLastLoadKeyRef.current === loadKey;
    kanbanLastLoadKeyRef.current = loadKey;
    const previousColumns = silent ? kanbanColumnsRef.current : {};
    const getReloadPageSize = (columnKey: string) => Math.min(
      100,
      Math.max(getDefaultKanbanPageSize(), previousColumns[columnKey]?.rows?.length || 0),
    );
    if (!silent) {
      setKanbanLoading(true);
      setKanbanReady(false);
      setKanbanColumns(
        Object.fromEntries(
          columns.map((column: any) => [
            String(column.value),
            { rows: [], total: 0, loading: true } satisfies KanbanColumnData,
          ]),
        ),
      );
    }

    const loadKanbanColumns = async () => {
      try {
        if (hasActiveTagViewFilters) {
          const orderedIds = await resolveOrderedTagFilteredIds(serverFilters);
          const rows = orderedIds.length
            ? await fetchRowsByIdsPreservingOrder(orderedIds, serverFilters)
            : [];
          if (!isActive) return;
          setKanbanColumns(
            Object.fromEntries(
              columns.map((column: any) => {
                const value = String(column.value);
                const columnRows = rows.filter(
                  (row: any) => String(row?.[kanbanGroupBy] ?? "") === value,
                );
                return [
                  value,
                  {
                    rows: columnRows.slice(0, getReloadPageSize(value)),
                    total: columnRows.length,
                    loading: false,
                  } satisfies KanbanColumnData,
                ];
              }),
            ),
          );
          return;
        }

        // Dynamic option lists can contain dozens of columns. Load a bounded
        // batch at a time and show completed columns without flooding the API.
        for (let offset = 0; offset < columns.length; offset += 4) {
          if (!isActive) return;
          const responses = await Promise.all(
            columns.slice(offset, offset + 4).map(async (column: any) => ({
              key: String(column.value),
              ...(await fetchKanbanColumnPage(
                column.value,
                serverFilters,
                1,
                getReloadPageSize(String(column.value)),
              )),
            })),
          );
          if (!isActive) return;
          setKanbanColumns((previous) => ({
            ...previous,
            ...Object.fromEntries(responses.map((response) => [response.key, {
              rows: response.rows, total: response.total, loading: false,
            } satisfies KanbanColumnData])),
          }));
        }
      } catch (error) {
        if (!isActive) return;
        console.error("Error while loading Kanban columns:", error);
        if (silent) return;
        setKanbanColumns(
          Object.fromEntries(
            columns.map((column: any) => [
              String(column.value),
              { rows: [], total: 0, loading: false } satisfies KanbanColumnData,
            ]),
          ),
        );
      } finally {
        if (isActive) {
          setKanbanLoading(false);
          setKanbanReady(true);
        }
      }
    };

    void loadKanbanColumns();
    return () => {
      isActive = false;
    };
  }, [
    columnFilters,
    dataResource,
    fetchKanbanColumnPage,
    fetchRowsByIdsPreservingOrder,
    hasActiveTagViewFilters,
    isKanbanView,
    kanbanGroupBy,
    kanbanRefreshSeed,
    kanbanColumnOptions,
    moduleConfig,
    resolveOrderedTagFilteredIds,
    resolvedModuleId,
    searchTerm,
    viewFiltersState,
  ]);

  useEffect(() => {
    if (!hasInitializedModuleStateRef.current) {
      hasInitializedModuleStateRef.current = true;
      return;
    }

    const restoredState = persistedState;
    viewFilterRequestId.current += 1;
    setRestoredListStateKey(listStateKey);
    const restoredSorters = resolveCrudSortersWithDefault(
      restoredState?.sorters,
      moduleConfig,
    );
    const restoredViewFilters =
      Array.isArray(initialViewFiltersOverride) &&
      initialViewFiltersOverride.length > 0
        ? initialViewFiltersOverride
        : restoredState?.viewFilters || [];
    setViewMode(
      restoredState?.viewMode || moduleConfig?.defaultViewMode || ViewMode.LIST,
    );
    setCurrentView(
      Array.isArray(initialViewFiltersOverride) &&
        initialViewFiltersOverride.length > 0
        ? null
        : restoredState?.currentView || null,
    );
    setSelectedRowKeys([]);
    setSelectedRowsMap({});
    setListVisibleRowKeys(null);
    setVisibleColumns(
      normalizeVisibleColumnsForView(
        resolvedModuleId,
        moduleConfig,
        restoredState?.currentView || null,
        restoredState?.visibleColumns || [],
      ),
    );
    setGridPageSize(getDefaultGridPageSize());
    setKanbanColumns({});
    setKanbanLoading(false);
    setKanbanReady(false);
    setKanbanDragItem(null);
    setKanbanDragOverColumn(null);
    setKanbanGroupBy("");
    setCalendarDateField("");
    setSearchTerm(restoredState?.searchTerm || "");
    setViewFiltersState(restoredViewFilters);
    setColumnFilters(restoredState?.columnFilters || {});
    setDynamicOptions(cachedOptionSnapshot?.dynamicOptions || {});
    setRelationOptions(cachedOptionSnapshot?.relationOptions || {});
    setRelationLabelsLoading(false);
    setAllUsers(cachedOptionSnapshot?.allUsers || []);
    setAllRoles(cachedOptionSnapshot?.allRoles || []);
    setTagsMap({});
    setTagsLoading(false);
    setLoadedTagsRecordIdsSignature("");
    setEditRecordId(null);
    setIsBulkEditOpen(false);
    setIsBulkEditMode(false);
    setIsBulkProductsModalOpen(false);
    setIsWorkflowsModalOpen(false);
    setIsGoalsModalOpen(false);
    setHasMobileGoalCard(false);
    setIsExcelImportModalOpen(false);
    setCanOpenWorkflows(true);
    setCanOpenGoals(true);
    setCanShowGoalCards(true);
    setListPrintRows([]);
    setBulkBuildTarget(null);
    setPreviewRecordId(null);
    setSaasUserDrawerRecord(null);
    setSaasOrgDrawerRecord(null);
    setTaskRelationOptionsByField({});
    setHasListInitialPaintCompleted(false);
    lastFilterSyncSignatureRef.current = JSON.stringify([
      forcedFilters || [],
      restoredViewFilters,
      restoredState?.searchTerm || "",
      restoredState?.columnFilters || {},
    ]);
    applyCombinedFilters(
      restoredViewFilters,
      restoredState?.searchTerm || "",
      restoredState?.columnFilters || {},
      false,
    );
    const restoredPageSize = Math.max(
      1,
      Number(restoredState?.pageSize || DEFAULT_LIST_PAGE_SIZE),
    );
    const restoredCurrentPage = Math.max(
      1,
      Number(restoredState?.currentPage || 1),
    );
    if (Number(pageSize || 0) !== restoredPageSize) {
      lastRequestedPageSizeRef.current = restoredPageSize;
      setPageSize?.(restoredPageSize);
    }
    setCurrent?.(restoredCurrentPage);
    setSorters(ensureStableCrudSorters(restoredSorters));
  }, [
    cachedOptionSnapshot,
    forcedFilters,
    initialViewFiltersOverride,
    listStateKey,
    persistedState,
    moduleConfig,
    resolvedModuleId,
    setCurrent,
    setSorters,
  ]);

  const fetchPermissions = useCallback(async () => {
    if (!resolvedModuleId) return;
    try {
      const context = await fetchCurrentUserRecordAccessContext(supabase);
      if (!context.userId) return;
      setCurrentUserId(context.userId);
      setCurrentUserRoleId(context.roleId);
      setCurrentOrgId(context.orgId);
      setCurrentPermissionMap(context.permissions || null);
      setCurrentSoftwareRole(context.softwareRole || null);
      setAllowedRoleIds(context.allowedRoleIds);
      setAllowedUserIds(context.allowedUserIds);

      if (!context.roleId) {
        setModulePermissions(resolvedModuleId === 'saas_local_installations' ? { view: false, edit: false, delete: false } : {});
        setFieldPermissions({});
        setFieldPermissionsModuleId(context.userId && context.orgId ? String(resolvedModuleId || "") : null);
        setPermissionViewConditions(null);
        setPermissionFilters([]);
        setCanOpenWorkflows(true);
        return;
      }

      const permissions = context.permissions || {};
      if (isSaasAdminModuleId(resolvedModuleId)) {
        const saasPerms = permissions?.[SAAS_ADMIN_PERMISSION_KEY] || {};
        const saasFields = saasPerms.fields || {};
        if (resolvedModuleId === 'saas_local_installations') {
          const { data: canView, error: viewError } = await supabase.rpc('local_installation_can', { p_action: 'view' });
          const { data: canBuild, error: buildError } = await supabase.rpc('local_installation_can', { p_action: 'build' });
          setModulePermissions({ view: !viewError && canView === true, edit: !buildError && canBuild === true, delete: false, record_scope: 'all' });
          setFieldPermissions({}); setPermissionViewConditions(null); setPermissionFilters([]);
          setCanOpenWorkflows(false); setCanOpenGoals(false); setCanShowGoalCards(false);
          return;
        }
        const editFieldKey =
          resolvedModuleId === "saas_orgs"
            ? "edit_orgs"
            : resolvedModuleId === "saas_demo_requests"
              ? "edit_requests"
              : resolvedModuleId === "saas_user_announcements"
                ? "edit_user_announcements"
                : null;
        const canViewSaas =
          saasPerms.view === true ||
          saasPerms.edit === true ||
          (editFieldKey ? saasFields[editFieldKey] === true : false);
        const canEditSaas =
          canViewSaas &&
          (saasPerms.edit === true ||
            (editFieldKey ? saasFields[editFieldKey] === true : false) ||
            resolvedModuleId === "saas_users");
        const canDeleteSaas =
          resolvedModuleId === "saas_user_announcements" ? canEditSaas : false;
        setModulePermissions({
          view: canViewSaas,
          edit: canEditSaas,
          delete: canDeleteSaas,
          record_scope: "all",
        });
        setFieldPermissions({});
        setFieldPermissionsModuleId(String(resolvedModuleId || ""));
        setPermissionViewConditions(null);
        setPermissionFilters([]);
        if (resolvedModuleId === 'saas_orgs' || resolvedModuleId === 'saas_demo_requests') {
          const { data: allowed, error: workflowError } = await supabase.rpc('saas_lifecycle_workflows_allowed');
          setCanOpenWorkflows(!workflowError && allowed === true);
        } else {
          setCanOpenWorkflows(false);
        }
        setCanOpenGoals(false);
        setCanShowGoalCards(false);
        return;
      }
      const modulePerms = permissions?.[resolvedModuleId] || {};
      const nextFieldPermissions = modulePerms.fields || {};
      const nextRecordScope =
        modulePerms.record_scope ??
        (modulePerms.view === false ? "own" : "all");
      const recordScopeFilters = buildRecordScopeCrudFilters({
        recordScope: nextRecordScope,
        currentUserId: context.userId,
        currentUserRoleId: context.roleId,
        allowedUserIds: context.allowedUserIds,
        allowedRoleIds: context.allowedRoleIds,
        supportsAssignee: supportsModuleAssignee(moduleConfig),
      });
      const normalizedViewConditions = normalizeViewConditionGroup(
        modulePerms.view_conditions,
      );
      const workflowPerms = permissions?.[WORKFLOWS_PERMISSION_KEY] || {};
      const goalPerms = permissions?.[GOALS_PERMISSION_KEY] || {};
      const moduleGoalAccess = resolveModuleGoalAccessPermissions(
        permissions,
        resolvedModuleId,
      );
      setModulePermissions({
        ...modulePerms,
        view: modulePerms.view,
        create: modulePerms.create,
        edit: modulePerms.edit,
        delete: modulePerms.delete,
        record_scope: nextRecordScope,
      });
      setCanEditJournalEntries(permissions?.journal_entries?.edit !== false);
      setFieldPermissions(nextFieldPermissions);
      setFieldPermissionsModuleId(String(resolvedModuleId || ""));
      setPermissionViewConditions(
        hasViewConditionGroupConditions(normalizedViewConditions)
          ? normalizedViewConditions
          : null,
      );
      if (hasViewConditionGroupConditions(normalizedViewConditions)) {
        buildPermissionViewCrudFilters(normalizedViewConditions)
          .then((filters) => setPermissionFilters([...recordScopeFilters, ...filters]))
          .catch(() => setPermissionFilters(recordScopeFilters));
      } else {
        setPermissionFilters(recordScopeFilters);
      }
      setCanOpenWorkflows(
        workflowPerms.view !== false &&
          workflowPerms?.fields?.module_list_button !== false,
      );
      setCanOpenGoals(
        goalPerms.view !== false &&
          goalPerms?.fields?.module_list_button !== false &&
          moduleGoalAccess.canViewGoal,
      );
      setCanShowGoalCards(
        goalPerms.view !== false &&
          goalPerms?.fields?.module_list_cards !== false &&
          moduleGoalAccess.canViewModuleCards,
      );
    } catch (err: any) {
      if (String(err?.name || "") === "AbortError") {
        return;
      }
      console.warn("Could not fetch permissions:", err);
      setPermissionViewConditions(null);
      setCanOpenWorkflows(true);
      setCanOpenGoals(true);
      setCanShowGoalCards(true);
    }
  }, [resolvedModuleId]);

  useEffect(() => {
    fetchPermissions();
  }, [fetchPermissions]);

  useEffect(() => {
    if (!fieldPermissionsReady) return;
    applyCombinedFilters(viewFiltersState, searchTerm, columnFilters, false);
  }, [columnFilters, fieldPermissions, fieldPermissionsReady, permissionFilters, searchTerm, viewFiltersState]);

  const moduleListLiveWatermarkKey = useMemo(
    () =>
      buildModuleListLiveWatermarkKey(
        currentOrgId,
        resolvedModuleId,
        viewMode,
        storageKeySuffix,
      ),
    [currentOrgId, resolvedModuleId, storageKeySuffix, viewMode],
  );

  const writeModuleListLiveObservedAt = useCallback(
    (stamp?: number | null) => {
      if (!moduleListLiveWatermarkKey) return;
      const nextStamp = Number(stamp || Date.now());
      if (!Number.isFinite(nextStamp) || nextStamp <= 0) return;
      const previous = readModuleListLiveWatermark(moduleListLiveWatermarkKey);
      writeModuleListLiveWatermark(
        moduleListLiveWatermarkKey,
        Math.max(previous, nextStamp),
      );
    },
    [moduleListLiveWatermarkKey],
  );

  const refreshModuleListFromLiveInvalidation = useCallback(
    async (marker?: ModuleListLocalInvalidationMarker | null) => {
      if (moduleListLiveRefetchingRef.current) {
        moduleListLivePendingMarkerRef.current =
          marker || moduleListLivePendingMarkerRef.current;
        return;
      }
      moduleListLiveRefetchingRef.current = true;
      try {
        tagViewFilterIdsCacheRef.current = null;
        setTagViewFilterRefreshSeed((prev) => prev + 1);
        setKanbanRefreshSeed((prev) => prev + 1);
        if (isListView) {
          // Background refetch: the current page stays visible without the
          // table loading overlay.
          setListSilentRefetching(true);
          try {
            await tableQueryResult.refetch();
          } finally {
            setListSilentRefetching(false);
          }
        }
        const markerStamp = getModuleListLiveMarkerStamp(marker);
        writeModuleListLiveObservedAt(markerStamp || Date.now());
      } catch (error) {
        console.warn("Module list live refresh failed:", error);
      } finally {
        moduleListLiveRefetchingRef.current = false;
        const pendingMarker = moduleListLivePendingMarkerRef.current;
        moduleListLivePendingMarkerRef.current = null;
        if (
          pendingMarker &&
          getModuleListLiveMarkerStamp(pendingMarker) >
            readModuleListLiveWatermark(moduleListLiveWatermarkKey)
        ) {
          if (typeof window !== "undefined") {
            window.setTimeout(() => {
              void refreshModuleListFromLiveInvalidation(pendingMarker);
            }, 0);
          } else {
            void refreshModuleListFromLiveInvalidation(pendingMarker);
          }
        }
      }
    },
    [
      isListView,
      moduleListLiveWatermarkKey,
      tableQueryResult,
      writeModuleListLiveObservedAt,
    ],
  );

  // Reloads the current view in the background (no skeleton, no overlay).
  const reloadModuleListSilently = useCallback(() => {
    const now = Date.now();
    void refreshModuleListFromLiveInvalidation({
      org_id: currentOrgId || null,
      module_id: resolvedModuleId || null,
      action: "update",
      received_at: new Date(now).toISOString(),
      sequence: now,
    });
  }, [currentOrgId, refreshModuleListFromLiveInvalidation, resolvedModuleId]);
  // Stable entry point for post-action reloads (delete, merge, copy, import,
  // drawers) so handlers never close over a stale view mode.
  const reloadModuleListSilentlyRef = useRef(reloadModuleListSilently);
  reloadModuleListSilentlyRef.current = reloadModuleListSilently;
  const reloadAfterListAction = useCallback(() => {
    reloadModuleListSilentlyRef.current();
  }, []);

  const applyLiveRowChanges = useCallback(
    (changes: ModuleListLiveRowChange[]) => {
      if (!changes.length) return;
      if (isKanbanView) {
        if (!kanbanGroupBy) return;
        setKanbanColumns((previous) =>
          applyLiveRowChangesToKanbanColumns(previous, changes, kanbanGroupBy),
        );
        return;
      }
      if (isListView) {
        const stamp = Date.now();
        const fetchedAt = Number(tableQueryResult.dataUpdatedAt || 0);
        setListLiveChanges((previous) => [
          ...previous.filter((entry) => entry.stamp > fetchedAt),
          ...changes.map((change) => ({ stamp, change })),
        ].slice(-300));
        return;
      }
      setNonListRows((previous) =>
        applyLiveRowChangesToRows(previous, changes, { insertMissing: true }),
      );
    },
    [isKanbanView, isListView, kanbanGroupBy, tableQueryResult.dataUpdatedAt],
  );

  // Re-reads only the changed records with the current view filters and
  // patches, moves or removes them in place. Inserts/deletes on the paginated
  // table and id-based (tag/permission-condition) views fall back to a silent
  // reload so counters and page boundaries stay exact.
  const flushLiveRecordQueue = useCallback(async () => {
    const entries = Array.from(liveRecordQueueRef.current.entries());
    liveRecordQueueRef.current.clear();
    if (!entries.length || !resolvedModuleId) return;
    const needsFullReload =
      hasActiveTagViewFilters ||
      clientPermissionPaginationActive ||
      (isListView && entries.some(([, action]) => action === "insert" || action === "delete"));
    if (needsFullReload) {
      reloadModuleListSilently();
      return;
    }
    const ids = entries.map(([id]) => id);
    const serverFilters = isListView
      ? ([
          ...((moduleConfig?.permanentFilters ?? []) as CrudFilters),
          ...buildMergedFilters(viewFiltersState, searchTerm, columnFilters, permissionFilters),
        ] as CrudFilters)
      : buildMergedFilters(viewFiltersState, searchTerm, columnFilters);
    try {
      const rows = await fetchRowsByIdsPreservingOrder(ids, serverFilters);
      const rowById = new Map(rows.map((row: any) => [String(row?.id || ""), row]));
      applyLiveRowChanges(
        entries.map(([id, action]) => ({ id, action, row: rowById.get(id) || null })),
      );
      setRelatedActivityRefreshSeed((previous) => previous + 1);
      writeModuleListLiveObservedAt(Date.now());
    } catch (error) {
      console.warn("Module list record refresh failed:", error);
      reloadModuleListSilently();
    }
  }, [
    applyLiveRowChanges,
    clientPermissionPaginationActive,
    columnFilters,
    fetchRowsByIdsPreservingOrder,
    hasActiveTagViewFilters,
    isListView,
    moduleConfig,
    moduleListSearchFieldKeys,
    permissionFilters,
    reloadModuleListSilently,
    resolvedModuleId,
    searchTerm,
    viewFiltersState,
    writeModuleListLiveObservedAt,
  ]);
  const flushLiveRecordQueueRef = useRef(flushLiveRecordQueue);
  flushLiveRecordQueueRef.current = flushLiveRecordQueue;

  // Batches record ids for 250ms so a burst of changes costs one small query.
  const refreshRecordsInPlace = useCallback(
    (recordIds: Array<string | number | null | undefined>, action: string = "update") => {
      recordIds.forEach((recordId) => {
        const id = String(recordId ?? "").trim();
        if (!id) return;
        const previous = liveRecordQueueRef.current.get(id);
        // insert/delete win over a plain update for the same record.
        liveRecordQueueRef.current.set(
          id,
          previous && previous !== "update" ? previous : action || "update",
        );
      });
      if (!liveRecordQueueRef.current.size) return;
      if (typeof window === "undefined") {
        void flushLiveRecordQueueRef.current();
        return;
      }
      if (liveRecordTimerRef.current !== null) {
        window.clearTimeout(liveRecordTimerRef.current);
      }
      liveRecordTimerRef.current = window.setTimeout(() => {
        liveRecordTimerRef.current = null;
        void flushLiveRecordQueueRef.current();
      }, 250);
    },
    [],
  );

  const scheduleModuleListLiveRefresh = useCallback(
    (marker?: ModuleListLocalInvalidationMarker | null) => {
      const markerRecordId = String(marker?.record_id || "").trim();
      if (marker?.org_id === currentOrgId && marker?.user_id === currentUserId && hasModuleListLocalChange(marker)) {
        setLocalListRevision((previous) => previous + 1);
        // The board renders its own column state, so the local patch is
        // applied there too (and moves the card if its group changed).
        if (isKanbanView && kanbanGroupBy && markerRecordId) {
          const patch = marker.action === "delete"
            ? null
            : { ...(marker.record_patch || {}), id: markerRecordId };
          setKanbanColumns((previous) =>
            applyLiveRowChangesToKanbanColumns(
              previous,
              [{ id: markerRecordId, row: patch, action: marker.action }],
              kanbanGroupBy,
            ),
          );
        }
        writeModuleListLiveObservedAt(getModuleListLiveMarkerStamp(marker));
        return;
      }
      if (markerRecordId) {
        refreshRecordsInPlace([markerRecordId], String(marker?.action || "update"));
        return;
      }
      if (typeof window === "undefined") {
        void refreshModuleListFromLiveInvalidation(marker);
        return;
      }
      if (moduleListLiveRefreshTimerRef.current !== null) {
        window.clearTimeout(moduleListLiveRefreshTimerRef.current);
      }
      moduleListLiveRefreshTimerRef.current = window.setTimeout(() => {
        moduleListLiveRefreshTimerRef.current = null;
        void refreshModuleListFromLiveInvalidation(marker);
      }, 250);
    },
    [currentOrgId, currentUserId, isKanbanView, kanbanGroupBy, refreshModuleListFromLiveInvalidation, refreshRecordsInPlace, writeModuleListLiveObservedAt],
  );

  const refreshModuleListIfLocalMarkerIsStale = useCallback(() => {
    if (
      !moduleListLiveInvalidationSupportedView ||
      !resolvedModuleId
    )
      return;
    const marker = readModuleListInvalidationMarker({
      orgId: currentOrgId,
      moduleId: resolvedModuleId,
    });
    const markerStamp = getModuleListLiveMarkerStamp(marker);
    if (!markerStamp) return;
    const observedStamp = readModuleListLiveWatermark(
      moduleListLiveWatermarkKey,
    );
    if (markerStamp > observedStamp) {
      scheduleModuleListLiveRefresh(marker);
    }
  }, [
    currentOrgId,
    moduleListLiveInvalidationEnabled,
    moduleListLiveInvalidationSupportedView,
    moduleListLiveWatermarkKey,
    resolvedModuleId,
    scheduleModuleListLiveRefresh,
  ]);

  useEffect(() => {
    return () => {
      if (
        typeof window !== "undefined" &&
        moduleListLiveRefreshTimerRef.current !== null
      ) {
        window.clearTimeout(moduleListLiveRefreshTimerRef.current);
      }
      if (typeof window !== "undefined" && liveRecordTimerRef.current !== null) {
        window.clearTimeout(liveRecordTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!moduleListLiveWatermarkKey || !isListView) return;
    const dataUpdatedAt = Number(tableQueryResult.dataUpdatedAt || 0);
    if (!Number.isFinite(dataUpdatedAt) || dataUpdatedAt <= 0) return;
    writeModuleListLiveObservedAt(dataUpdatedAt);
  }, [
    isListView,
    moduleListLiveWatermarkKey,
    tableQueryResult.dataUpdatedAt,
    writeModuleListLiveObservedAt,
  ]);

  useEffect(() => {
    const isReady = isKanbanView ? kanbanReady : nonListReady;
    const isLoading = isKanbanView ? kanbanLoading : nonListLoading;
    if (isListView || !moduleListLiveWatermarkKey || !isReady || isLoading)
      return;
    writeModuleListLiveObservedAt(Date.now());
  }, [
    isListView,
    isKanbanView,
    kanbanLoading,
    kanbanReady,
    moduleListLiveWatermarkKey,
    nonListLoading,
    nonListReady,
    writeModuleListLiveObservedAt,
  ]);

  useEffect(() => {
    if (
      !moduleListLiveInvalidationEnabled ||
      !moduleListLiveInvalidationSupportedView ||
      !resolvedModuleId ||
      !currentOrgId
    ) {
      return;
    }

    const unsubscribe = subscribeToModuleListLiveInvalidation({
      supabaseClient: supabase,
      orgId: currentOrgId,
      moduleId: resolvedModuleId,
      onInvalidate: (payload) => {
        const now = Date.now();
        scheduleModuleListLiveRefresh({
          ...payload,
          org_id: currentOrgId,
          module_id: resolvedModuleId,
          received_at: new Date(now).toISOString(),
          sequence: now,
        });
      },
    });

    return unsubscribe;
  }, [
    currentOrgId,
    moduleListLiveInvalidationEnabled,
    moduleListLiveInvalidationSupportedView,
    resolvedModuleId,
    scheduleModuleListLiveRefresh,
  ]);

  useEffect(() => {
    if (!moduleListLiveInvalidationSupportedView || !resolvedModuleId || !currentOrgId) return;
    return subscribeToLocalModuleListInvalidation({
      orgId: currentOrgId,
      moduleId: resolvedModuleId,
      onInvalidate: scheduleModuleListLiveRefresh,
    });
  }, [
    currentOrgId,
    moduleListLiveInvalidationEnabled,
    moduleListLiveInvalidationSupportedView,
    resolvedModuleId,
    scheduleModuleListLiveRefresh,
  ]);

  useEffect(() => {
    if (!moduleListLiveInvalidationSupportedView || !resolvedModuleId || !currentOrgId) return;
    refreshModuleListIfLocalMarkerIsStale();
    if (typeof window === "undefined" || typeof document === "undefined")
      return;
    const handleVisible = () => {
      if (document.visibilityState === "visible")
        refreshModuleListIfLocalMarkerIsStale();
    };
    window.addEventListener("focus", refreshModuleListIfLocalMarkerIsStale);
    window.addEventListener("pageshow", refreshModuleListIfLocalMarkerIsStale);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      window.removeEventListener(
        "focus",
        refreshModuleListIfLocalMarkerIsStale,
      );
      window.removeEventListener(
        "pageshow",
        refreshModuleListIfLocalMarkerIsStale,
      );
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [
    moduleListLiveInvalidationEnabled,
    moduleListLiveInvalidationSupportedView,
    refreshModuleListIfLocalMarkerIsStale,
    resolvedModuleId,
  ]);

  const canViewField = useCallback(
    (fieldKey: string) => {
      if (Object.prototype.hasOwnProperty.call(fieldPermissions, fieldKey)) {
        return fieldPermissions[fieldKey] !== false;
      }
      return true;
    },
    [fieldPermissions],
  );

  const handleVisibleDataChange = useCallback((rows: any[]) => {
    const nextKeys = rows.map((row: any) => row?.id).filter(Boolean);
    setListVisibleRowKeys((prev) => {
      if (
        Array.isArray(prev) &&
        prev.length === nextKeys.length &&
        prev.every((key, index) => String(key) === String(nextKeys[index]))
      ) {
        return prev;
      }
      return nextKeys;
    });
  }, []);

  const recordScope =
    modulePermissions.record_scope ??
    (modulePermissions.view === false ? "own" : "all");
  const canViewModule =
    modulePermissions.view !== false || recordScope !== "all";
  const canEditModule = !saasReadonly && modulePermissions.edit !== false;
  const quickEditScope = `${currentOrgId || ''}:${currentUserId || ''}:${resolvedModuleId || ''}`;
  const canUseQuickEdit = Boolean(currentOrgId && currentUserId && canViewModule && canEditModule
    && fieldPermissionsReady && moduleConfig && moduleConfig.disableInlineFieldEditing !== true
    && moduleConfig.fields.some(field => canQuickEditModuleField(moduleConfig, field, modulePermissions))
    && viewMode === ViewMode.LIST);
  const quickEditActive = canUseQuickEdit && quickEditModeScope === quickEditScope;
  const activeQuickEditTarget = quickEditActive && quickEditTarget?.scope === quickEditScope ? quickEditTarget : null;
  const closeQuickEditField = useCallback(() => {
    setQuickEditTarget(null);
    requestAnimationFrame(() => quickEditTrigger.current?.isConnected && quickEditTrigger.current.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    if (!canUseQuickEdit || (quickEditModeScope && quickEditScope !== quickEditModeScope)) {
      setQuickEditModeScope('');
      setQuickEditTarget(null);
    }
  }, [canUseQuickEdit, quickEditModeScope, quickEditScope]);
  const canQuickEditCell = useCallback<QuickEditCellController['canEdit']>((field, row) => Boolean(
    canUseQuickEdit && moduleConfig && row.id != null && (row.org_id == null || row.org_id === currentOrgId)
    && !isRecordIdLocked(String(row.id), row) && canViewField(field.key)
    && canQuickEditModuleField(moduleConfig, field, modulePermissions)
  ), [canUseQuickEdit, moduleConfig, currentOrgId, isRecordIdLocked, canViewField, modulePermissions]);
  const openQuickEditCell = useCallback<QuickEditCellController['open']>((field, row, trigger) => {
    if (!canQuickEditCell(field, row)) return;
    quickEditTrigger.current = trigger;
    setQuickEditModeScope(quickEditScope);
    setQuickEditTarget({ scope: quickEditScope, id: String(row.id), fieldKey: field.key,
      label: getFieldLabelFa(field, { moduleId: resolvedModuleId }) });
  }, [canQuickEditCell, quickEditScope, resolvedModuleId]);
  const quickEditController = useMemo<QuickEditCellController | undefined>(() => canUseQuickEdit ? ({
    active: quickEditActive, canEdit: canQuickEditCell, open: openQuickEditCell,
  }) : undefined, [canUseQuickEdit, quickEditActive, canQuickEditCell, openQuickEditCell]);
  const canDeleteModule =
    !saasReadonly && modulePermissions.delete !== false && moduleConfig?.disableDelete !== true;
  const canLockRecords = canUseRecordLockPermission(
    currentPermissionMap,
    resolvedModuleId,
    "lock",
    currentSoftwareRole,
  );
  const canUnlockRecords = canUseRecordLockPermission(
    currentPermissionMap,
    resolvedModuleId,
    "unlock",
    currentSoftwareRole,
  );
  const canOpenModuleSettings =
    modulePermissions.view !== false &&
    fieldPermissions.__module_settings !== false;
  const isSystemManagedModule = moduleConfig?.systemManaged === true;
  const allowSystemManagedDelete =
    resolvedModuleId === "saas_user_announcements";
  const allowSystemManagedFullBulkEdit =
    resolvedModuleId === "saas_user_announcements";
  const createDisabled = moduleConfig?.disableCreate === true;
  const detailDisabled = moduleConfig?.disableDetailView === true;
  const useSaasUserDrawer =
    moduleConfig?.listDetailSurface === "saas_user_drawer";
  const useSaasOrgDrawer =
    moduleConfig?.listDetailSurface === "saas_org_drawer";
  const useQuickPreviewModal =
    moduleConfig?.listPreviewMode === "modal" || detailDisabled;
  const canCreateModule = !saasReadonly && canModuleAction(modulePermissions, 'create') && !createDisabled;
  const openModuleCreate = useCallback(() => {
    if (!canCreateModule) return;
    if (resolvedModuleId === 'billboard_status_changes') setIsBillboardStatusChangeOpen(true);
    else if (createInitialValues && Object.keys(createInitialValues).length > 0) {
      navigate(`/${resolvedModuleId}/create`, {
        state: { initialValues: createInitialValues },
      });
    } else {
      navigate(`/${resolvedModuleId}/create`);
    }
  }, [canCreateModule, createInitialValues, navigate, resolvedModuleId]);
  useEffect(() => {
    if (
      embedded ||
      !canCreateModule ||
      typeof window === "undefined"
    )
      return;
    const onShortcut = (event: KeyboardEvent) => {
      if (isModuleListCreateShortcut(event)) {
        event.preventDefault();
        openModuleCreate();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [canCreateModule, embedded, openModuleCreate]);
  const normalizedPermissionViewConditions = useMemo(
    () => normalizeViewConditionGroup(permissionViewConditions),
    [permissionViewConditions],
  );
  const hasPermissionViewConditions = useMemo(
    () => hasViewConditionGroupConditions(normalizedPermissionViewConditions),
    [normalizedPermissionViewConditions],
  );
  const permissionViewConditionsSignature = useMemo(
    () => JSON.stringify(normalizedPermissionViewConditions),
    [normalizedPermissionViewConditions],
  );
  const shouldEvaluatePermissionConditionsOnClient = useMemo(() => {
    if (!hasPermissionViewConditions) return false;
    const conditions = [
      ...(normalizedPermissionViewConditions.conditions_all || []),
      ...(normalizedPermissionViewConditions.conditions_any || []),
    ];
    return (normalizedPermissionViewConditions.conditions_any || []).some(
      (condition) => ([...CALENDAR_VIEW_OPERATORS, "datetime_between"] as string[]).includes(String(condition.operator)),
    ) || conditions.some(
      (condition) => !canBuildViewConditionAsCrudFilter(condition),
    );
  }, [
    hasPermissionViewConditions,
    moduleConfig,
    normalizedPermissionViewConditions,
    permissionViewConditionsSignature,
  ]);
  const savedViewResidualConditions = useMemo<WorkflowCondition[]>(() => {
    const conditions = currentView?.config?.filters || [];
    return conditions.filter((condition) => !canBuildViewConditionAsCrudFilter(condition)) as WorkflowCondition[];
  }, [currentView, moduleConfig]);
  const needsClientViewConditions = shouldEvaluatePermissionConditionsOnClient || savedViewResidualConditions.length > 0;
  const clientPermissionViewConditions = useMemo(() => {
    const resolveAssigneeValue = (value: any): any => {
      if (Array.isArray(value)) return value.map(resolveAssigneeValue);
      const normalized = String(value || "").trim();
      if (normalized === "__current_user__") {
        return currentUserId ? `user:${currentUserId}` : normalized;
      }
      if (normalized === "__current_role__") {
        return currentUserRoleId ? `role:${currentUserRoleId}` : normalized;
      }
      return value;
    };

    const normalizeCondition = (condition: any) => {
      const fieldKey = String(condition?.field || "").trim();
      if (!fieldKey.includes(WORKFLOW_ASSIGNEE_FIELD_KEY)) return condition;
      return {
        ...condition,
        value: resolveAssigneeValue(condition?.value),
      };
    };

    return {
      conditions_all: (
        normalizedPermissionViewConditions.conditions_all || []
      ).map(normalizeCondition),
      conditions_any: (
        normalizedPermissionViewConditions.conditions_any || []
      ).map(normalizeCondition),
    };
  }, [
    currentUserId,
    currentUserRoleId,
    normalizedPermissionViewConditions,
    permissionViewConditionsSignature,
  ]);
  const conditionFilterFields = useMemo(() => Array.from(new Set([
    ...(shouldEvaluatePermissionConditionsOnClient ? [
      ...(clientPermissionViewConditions.conditions_all || []),
      ...(clientPermissionViewConditions.conditions_any || []),
    ] : []),
    ...savedViewResidualConditions,
  ].map(({ field }) => field))), [clientPermissionViewConditions, savedViewResidualConditions, shouldEvaluatePermissionConditionsOnClient]);
  const evaluateViewResidual = useCallback(async (record: any, context: ReturnType<typeof createWorkflowEvaluationContext>) => {
    if (!resolvedModuleId) return false;
    if (shouldEvaluatePermissionConditionsOnClient && !await evaluateWorkflowConditions({
      conditionsAll: clientPermissionViewConditions.conditions_all,
      conditionsAny: clientPermissionViewConditions.conditions_any,
      currentRecord: record,
      moduleId: resolvedModuleId,
      context,
    })) return false;
    if (savedViewResidualConditions.some(({ field }) => !canViewField(parseWorkflowRelatedFieldKey(field)?.relationFieldKey || field))) return false;
    return evaluateWorkflowConditions({
      conditionsAll: savedViewResidualConditions,
      currentRecord: record,
      moduleId: resolvedModuleId,
      context,
    });
  }, [canViewField, clientPermissionViewConditions, resolvedModuleId, savedViewResidualConditions, shouldEvaluatePermissionConditionsOnClient]);

  useEffect(() => {
    if (!resolvedModuleId || !needsClientViewConditions || !fieldPermissionsReady || (listStateKey && listStateKey !== restoredListStateKey)) {
      setPermissionConditionLoading(false);
      setConditionMatchedRows(null);
      setClientPermissionPaginationActive(false);
      return;
    }

    let isActive = true;
    const context = createWorkflowEvaluationContext(resolvedModuleId);
    setPermissionConditionLoading(true);
    setClientPermissionPaginationActive(true);
    setConditionMatchedRows(null);

    const evaluateRows = async () => {
      try {
        const serverFilters = buildMergedFilters(viewFiltersState, searchTerm, columnFilters, permissionFilters);
        const filteredRows: any[] = [];
        const evaluatePage = async (rows: any[]) => {
          for (let offset = 0; isActive && offset < rows.length; offset += 250) {
            const chunk = rows.slice(offset, offset + 250);
            if (conditionFilterFields.includes("tags")) await prefetchWorkflowRecordTags({
              moduleId: resolvedModuleId, records: chunk, context,
            });
            const matches = await Promise.all(chunk.map(async (record: any) => {
              if (!record?.id || !canAccessAssignedRecord(record, currentUserId, currentUserRoleId, recordScope, {
                currentOrgId, allowedUserIds, allowedRoleIds,
              })) return null;
              try {
                const passed = await evaluateViewResidual(record, context);
                return passed ? record : null;
              } catch {
                return null;
              }
            }));
            filteredRows.push(...matches.filter(Boolean));
          }
          return isActive;
        };
        if (hasActiveTagViewFilters) {
          const orderedIds = await resolveOrderedTagFilteredIds(serverFilters);
          for (let offset = 0; isActive && offset < orderedIds.length; offset += 500) {
            const rows = await fetchRowsByIdsPreservingOrder(orderedIds.slice(offset, offset + 500), serverFilters, conditionFilterFields);
            await evaluatePage(rows);
          }
        } else {
          await fetchAllRowsForFilters(serverFilters, conditionFilterFields, evaluatePage);
        }
        if (isActive) setConditionMatchedRows(filteredRows);
      } catch (error) {
        if (isActive) {
          setConditionMatchedRows([]);
          showListMessage("error", toFaErrorMessage(error, "بررسی شرط‌های نما انجام نشد"));
        }
      } finally {
        if (isActive) {
          setPermissionConditionLoading(false);
        }
      }
    };

    void evaluateRows();

    return () => {
      isActive = false;
    };
  }, [
    allowedRoleIds,
    allowedUserIds,
    conditionFilterFields,
    columnFilters,
    currentOrgId,
    currentUserId,
    currentUserRoleId,
    evaluateViewResidual,
    fetchAllRowsForFilters,
    fetchRowsByIdsPreservingOrder,
    fieldPermissionsReady,
    hasActiveTagViewFilters,
    localListRevision,
    listStateKey,
    restoredListStateKey,
    permissionFilters,
    permissionViewConditionsSignature,
    recordScope,
    resolvedModuleId,
    resolveOrderedTagFilteredIds,
    searchTerm,
    needsClientViewConditions,
    showListMessage,
    tagViewFilterRefreshSeed,
    viewFiltersState,
  ]);

  // ✅ Define field keys FIRST (before any useMemo/useEffect that uses them)
  const imageField = moduleConfig?.fields.find(
    (f) => f.type === FieldType.IMAGE,
  )?.key;
  const tagsField = moduleConfig?.fields.find(
    (f) => f.type === FieldType.TAGS,
  )?.key;
  const tagOnlyBulkEditModule = useMemo<ModuleDefinition | null>(() => {
    if (!moduleConfig) return null;
    if (!isSystemManagedModule || !tagsField || allowSystemManagedFullBulkEdit)
      return moduleConfig;
    const tagField = moduleConfig.fields.find(
      (field) => field.type === FieldType.TAGS,
    );
    if (!tagField) return moduleConfig;
    return {
      ...moduleConfig,
      fields: [tagField],
      blocks: [
        {
          id: "system_tags",
          titles: { fa: "برچسب‌ها", en: "Tags" },
          type: BlockType.FIELD_GROUP,
          order: 1,
        },
      ],
    };
  }, [
    allowSystemManagedFullBulkEdit,
    isSystemManagedModule,
    moduleConfig,
    tagsField,
  ]);
  const statusField = moduleConfig?.fields.find(
    (f) => f.type === FieldType.STATUS,
  )?.key;
  const categoryField =
    resolvedModuleId === "tasks"
      ? "related_to_module"
      : moduleConfig?.fields.find(
          (f) =>
            f.key === "category" ||
            f.key === "product_category" ||
            f.key === "business_name",
        )?.key;
  const visibleListFieldKeys = useMemo(
    () =>
      getModuleListVisibleFields(moduleConfig, visibleColumns)
        .map((field) => String(field?.key || "").trim())
        .filter(Boolean),
    [moduleConfig, visibleColumns],
  );
  const shouldLoadTags = useMemo(() => {
    if (!tagsField) return false;
    if (
      MODULE_LIST_TAGS_UNSUPPORTED_MODULE_IDS.has(
        String(resolvedModuleId || ""),
      )
    )
      return false;
    if (viewMode === ViewMode.LIST) return true;
    return visibleListFieldKeys.includes(String(tagsField));
  }, [resolvedModuleId, tagsField, viewMode, visibleListFieldKeys]);

  // ✅ Merge tags into allData
  const accessibleData = useMemo(() => {
    if (!canViewModule) return [];
    return effectiveAllData
      .filter((record: any) => {
        const normalizedRecord =
          resolvedModuleId === "cash_bank_operations"
            ? {
                ...record,
                assignee_id: record?.assignee_id || record?.employee_id || null,
                assignee_type:
                  record?.assignee_id || record?.employee_id
                    ? String(record?.assignee_type || "").trim() || "user"
                    : record?.assignee_type,
              }
            : record;
        return canAccessAssignedRecord(
          normalizedRecord,
          currentUserId,
          currentUserRoleId,
          recordScope,
          {
            currentOrgId,
            allowedRoleIds,
            allowedUserIds,
          },
        );
      })
      .filter((record: any) => {
        if (!needsClientViewConditions) return true;
        const recordId = String(record?.id || "").trim();
        if (!recordId || !permissionConditionAllowedIds) return false;
        return permissionConditionAllowedIds.has(recordId);
      })
      .filter((record: any) => {
        if (resolvedModuleId !== "cash_bank_operations") return true;
        if (String(record?.status || "").trim() !== "canceled") return true;
        const rawMetadata = record?.metadata;
        const metadata =
          rawMetadata && typeof rawMetadata === "object"
            ? rawMetadata
            : typeof rawMetadata === "string"
              ? (() => {
                  try {
                    return JSON.parse(rawMetadata);
                  } catch {
                    return null;
                  }
                })()
              : null;
        return metadata?.is_auto_generated !== true;
      });
  }, [
    allowedRoleIds,
    allowedUserIds,
    canViewModule,
    currentOrgId,
    currentUserId,
    currentUserRoleId,
    effectiveAllData,
    permissionConditionAllowedIds,
    recordScope,
    resolvedModuleId,
    needsClientViewConditions,
  ]);

  const normalizedAccessibleData = useMemo(() => {
    if (resolvedModuleId === "attendance_logs")
      return enrichAttendancePresenceRows(accessibleData);
    if (resolvedModuleId !== "cash_bank_operations") return accessibleData;
    return accessibleData.map((record: any) =>
      normalizeModuleFormValues(resolvedModuleId, record),
    );
  }, [accessibleData, resolvedModuleId]);
  const normalizedAccessibleRecordIds = useMemo(
    () =>
      normalizedAccessibleData
        .map((record: any) => String(record?.id || ""))
        .filter(Boolean),
    [normalizedAccessibleData],
  );
  const normalizedAccessibleRecordIdsSignature = useMemo(
    () => normalizedAccessibleRecordIds.join("|"),
    [normalizedAccessibleRecordIds],
  );

  useEffect(() => {
    if (!resolvedModuleId || normalizedAccessibleRecordIds.length === 0) {
      setRecordLockMap(new Map());
      setRecordApprovalMap(new Map());
      setRecordLockMapLoading(false);
      return;
    }
    let cancelled = false;
    setRecordLockMapLoading(true);
    Promise.all([
      fetchRecordLockMap(resolvedModuleId, normalizedAccessibleRecordIds),
      fetchRecordApprovalMap(resolvedModuleId, normalizedAccessibleRecordIds),
    ])
      .then(([nextLockMap, nextApprovalMap]) => {
        if (!cancelled) {
          setRecordLockMap(nextLockMap);
          setRecordApprovalMap(nextApprovalMap);
        }
      })
      .catch((error) => {
        console.warn("Could not load record locks for list", error);
        if (!cancelled) {
          setRecordLockMap(new Map());
          setRecordApprovalMap(new Map());
        }
      })
      .finally(() => {
        if (!cancelled) setRecordLockMapLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [normalizedAccessibleRecordIdsSignature, resolvedModuleId, approvalMapRefreshTick]);

  const enrichedData = useMemo(() => {
    const lockMergedData = normalizedAccessibleData.map((record: any) => {
      const recordId = String(record?.id || "").trim();
      const lockState = recordId ? recordLockMap.get(recordId) : null;
      const approvalState = recordId ? recordApprovalMap.get(recordId) : null;
      const withLock = lockState
        ? mergeRecordLockIntoRecord(record, lockState)
        : mergeRecordLockIntoRecord(record, null);
      return mergeRecordApprovalIntoRecord(withLock, approvalState || null);
    });
    const statusFiltered = approvalStatusFilter === "all"
      ? lockMergedData
      : lockMergedData.filter((record: any) => record?.approval_status === approvalStatusFilter);
    if (!tagsField) return statusFiltered;
    const tf: string = tagsField;
    return statusFiltered.map((record) => ({
      ...record,
      [tf]:
        tagsMap[record.id as string] ||
        (Array.isArray(record?.[tf]) ? record[tf] : []),
    }));
  }, [approvalStatusFilter, normalizedAccessibleData, recordApprovalMap, recordLockMap, tagsMap, tagsField]);
  const accessibleRecordIds = useMemo(
    () =>
      normalizedAccessibleData
        .map((record: any) => String(record?.id || ""))
        .filter(Boolean),
    [normalizedAccessibleData],
  );
  const accessibleRecordIdsSignature = useMemo(
    () => accessibleRecordIds.join("|"),
    [accessibleRecordIds],
  );
  const visibleRelationFields = useMemo(
    () =>
      getModuleListVisibleFields(moduleConfig, visibleColumns).filter(
        (field: any) =>
          field?.type === FieldType.RELATION ||
          field?.type === FieldType.MULTI_RELATION ||
          field?.type === FieldType.USER,
      ),
    [moduleConfig, visibleColumns],
  );
  useEffect(() => {
    if (typeof window === "undefined" || !resolvedModuleId) return;
    const visibleRecordIds = (listVisibleRowKeys || accessibleRecordIds)
      .map((key) => String(key || "").trim())
      .filter(Boolean);
    window.dispatchEvent(
      new CustomEvent(AI_CONTEXT_EVENT, {
        detail: {
          mode: "list",
          moduleId: resolvedModuleId,
          recordId: null,
          visibleRecordIds,
          selectedRecordIds: selectedRowKeys
            .map((key) => String(key || "").trim())
            .filter(Boolean),
          route: `${window.location.pathname}${window.location.search || ""}`,
        },
      }),
    );
  }, [
    accessibleRecordIds,
    listVisibleRowKeys,
    resolvedModuleId,
    selectedRowKeys,
  ]);

  const dispatchListAiContext = useCallback(() => {
    if (typeof window === "undefined" || !resolvedModuleId) return;
    const visibleRecordIds = (listVisibleRowKeys || accessibleRecordIds)
      .map((key) => String(key || "").trim())
      .filter(Boolean);
    window.dispatchEvent(
      new CustomEvent(AI_CONTEXT_EVENT, {
        detail: {
          mode: "list",
          moduleId: resolvedModuleId,
          recordId: null,
          visibleRecordIds,
          selectedRecordIds: selectedRowKeys
            .map((key) => String(key || "").trim())
            .filter(Boolean),
          route: `${window.location.pathname}${window.location.search || ""}`,
        },
      }),
    );
  }, [
    accessibleRecordIds,
    listVisibleRowKeys,
    resolvedModuleId,
    selectedRowKeys,
  ]);

  const openListAiDrawer = useCallback(
    (question?: string) => {
      const normalizedQuestion = String(question || "").trim();
      setListAiInitialPrompt(normalizedQuestion);
      dispatchListAiContext();
      setIsListAiDrawerOpen(true);
      if (typeof window !== "undefined")
        window.setTimeout(dispatchListAiContext, 0);
    },
    [dispatchListAiContext],
  );
  const taskRelationLabelRequests = useMemo(() => {
    if (resolvedModuleId !== "tasks" || !enrichedData.length) return [];
    const requests = new Map<
      string,
      { fieldKey: string; moduleId: string; recordId: string }
    >();
    enrichedData.forEach((task: any) => {
      const sourceLink = resolveTaskSourceLink(task);
      const relatedModuleId = String(
        sourceLink.moduleId || task?.related_to_module || "",
      ).trim();
      const relatedRecordId = String(sourceLink.recordId || "").trim();
      const fieldKey = getTaskRelationFieldKey(relatedModuleId);
      if (!relatedModuleId || !relatedRecordId || !fieldKey) return;
      requests.set(`${fieldKey}:${relatedModuleId}:${relatedRecordId}`, {
        fieldKey,
        moduleId: relatedModuleId,
        recordId: relatedRecordId,
      });
    });
    return Array.from(requests.values());
  }, [enrichedData, resolvedModuleId]);
  const taskRelationLabelRequestsSignature = useMemo(
    () =>
      taskRelationLabelRequests
        .map(
          (request) =>
            `${request.fieldKey}:${request.moduleId}:${request.recordId}`,
        )
        .join("|"),
    [taskRelationLabelRequests],
  );
  const shouldWaitForTags =
    shouldLoadTags &&
    accessibleRecordIdsSignature.length > 0 &&
    loadedTagsRecordIdsSignature !== accessibleRecordIdsSignature;
  // بارگذاری قفل، کاربران یا یک relation نباید همهٔ ستون‌های انتخابی را خالی
  // نگه دارد. فقط دادهٔ برچسب‌ها placeholder عمومی جدول را کنترل می‌کند؛
  // relationها placeholder اختصاصی و مستقل خود را دارند.
  const deferredListDataLoading =
    viewMode === ViewMode.LIST &&
    !queryPending &&
    (tagsLoading || shouldWaitForTags);
  const effectiveRelationOptions = useMemo(() => {
    if (resolvedModuleId !== "tasks") return relationOptions;
    const merged: Record<string, any[]> = { ...relationOptions };
    Object.entries(taskRelationOptionsByField).forEach(
      ([fieldKey, options]) => {
        const current = Array.isArray(merged[fieldKey]) ? merged[fieldKey] : [];
        const next = [...current];
        (options || []).forEach((option: any) => {
          if (
            !next.some(
              (item: any) =>
                String(item?.value || "") === String(option?.value || ""),
            )
          ) {
            next.push(option);
          }
        });
        merged[fieldKey] = next;
      },
    );
    return merged;
  }, [relationOptions, resolvedModuleId, taskRelationOptionsByField]);

  useEffect(() => {
    if (!selectedRowKeys.length) {
      setSelectedRowsMap((prev) => (Object.keys(prev).length > 0 ? {} : prev));
      return;
    }
    setSelectedRowsMap((prev) => {
      const nextMap = { ...prev };
      let changed = false;
      enrichedData.forEach((row: any) => {
        if (selectedRowKeys.some((key) => String(key) === String(row?.id))) {
          const rowKey = String(row.id);
          if (nextMap[rowKey] !== row) {
            nextMap[rowKey] = row;
            changed = true;
          }
        }
      });
      Object.keys(nextMap).forEach((key) => {
        if (
          !selectedRowKeys.some((selectedKey) => String(selectedKey) === key)
        ) {
          delete nextMap[key];
          changed = true;
        }
      });
      return changed ? nextMap : prev;
    });
  }, [enrichedData, selectedRowKeys]);

  useEffect(() => {
    if (resolvedModuleId !== "tasks" || !taskRelationLabelRequests.length) {
      setTaskRelationOptionsByField((prev) =>
        Object.keys(prev).length > 0 ? {} : prev,
      );
      return;
    }

    let isActive = true;

    const loadTaskRelationLabels = async () => {
      let labelMap: Record<string, string> = {};
      try {
        labelMap = await fetchRecordReferenceLabels(
          supabase,
          taskRelationLabelRequests.map((request) => ({
            moduleId: request.moduleId,
            recordId: request.recordId,
          })),
        );
      } catch (error) {
        console.warn(
          "Could not load task relation labels for module list",
          error,
        );
      }

      if (!isActive) return;

      const next: Record<string, any[]> = {};
      taskRelationLabelRequests.forEach((request) => {
        const label = String(
          labelMap[
            buildRecordReferenceKey(request.moduleId, request.recordId)
          ] || "",
        ).trim();
        if (!label) return;
        const current = next[request.fieldKey] || [];
        if (
          !current.some(
            (item: any) => String(item?.value || "") === request.recordId,
          )
        ) {
          current.push({
            label,
            value: request.recordId,
          });
        }
        next[request.fieldKey] = current;
      });
      setTaskRelationOptionsByField(next);
    };

    void loadTaskRelationLabels();

    return () => {
      isActive = false;
    };
  }, [
    resolvedModuleId,
    taskRelationLabelRequests,
    taskRelationLabelRequestsSignature,
  ]);

  useEffect(() => {
    if (
      !resolvedModuleId ||
      !moduleConfig ||
      visibleRelationFields.length === 0 ||
      normalizedAccessibleData.length === 0
    ) {
      setRelationLabelsLoading(false);
      return;
    }

    let isActive = true;

    const hydrateVisibleRelationLabels = async () => {
      try {
        setRelationLabelsLoading(true);
        const hydratedOptions = await hydrateModuleListRelationOptionsForRows(
          supabase,
          visibleRelationFields as any[],
          normalizedAccessibleData,
          { users: allUsers, roles: allRoles },
        );
        if (!isActive || Object.keys(hydratedOptions).length === 0) return;

        const snapshot = writeModuleOptionSnapshot(resolvedModuleId, {
          relationOptions: mergeOptionMaps(
            readModuleOptionSnapshot(resolvedModuleId)?.relationOptions,
            hydratedOptions,
          ),
          allUsers,
          allRoles,
        });
        if (!isActive || !snapshot) return;
        setRelationOptions(snapshot.relationOptions || {});
      } catch (error) {
        console.warn(
          "Could not hydrate visible relation labels for module list",
          error,
        );
      } finally {
        if (isActive) setRelationLabelsLoading(false);
      }
    };

    void hydrateVisibleRelationLabels();

    return () => {
      isActive = false;
    };
  }, [
    allRoles,
    allUsers,
    moduleConfig,
    normalizedAccessibleData,
    resolvedModuleId,
    visibleRelationFields,
  ]);
  const showListSkeleton =
    viewMode === ViewMode.LIST &&
    (!isListPageSizeReady || (!hasListInitialPaintCompleted && queryPending));
  const gridLoadStep = getGridLoadStep();

  // ✅ Grid view - paginated data
  const gridData = useMemo(() => {
    return enrichedData.slice(0, gridPageSize);
  }, [enrichedData, gridPageSize]);

  const visibleSelectableRowKeys = useMemo(() => {
    const toKeys = (rows: any[]) =>
      rows.map((row: any) => row?.id).filter(Boolean);

    if (viewMode === ViewMode.LIST) {
      return listVisibleRowKeys ?? toKeys(enrichedData);
    }
    if (viewMode === ViewMode.GRID) {
      return toKeys(gridData);
    }
    return toKeys(enrichedData);
  }, [enrichedData, gridData, listVisibleRowKeys, viewMode]);

  useEffect(() => {
    if (viewMode !== ViewMode.LIST) return;
    if (!isListPageSizeReady) return;
    if (queryPending) return;
    setHasListInitialPaintCompleted(true);
  }, [isListPageSizeReady, queryPending, viewMode]);

  useEffect(() => {
    if (!canShowGoalCards || selectedRowKeys.length > 0) return;
    const node = utilitySlotRef.current;
    if (!node) return;

    const measure = () => {
      const nextHeight = Math.round(node.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setUtilitySlotHeight((prev) =>
          prev === nextHeight ? prev : nextHeight,
        );
      }
    };

    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(node);
    return () => observer.disconnect();
  }, [canShowGoalCards, selectedRowKeys.length]);

  const handleRowSelectionChange = useCallback(
    (nextKeys: React.Key[], nextRows?: any[]) => {
      setSelectedRowKeys(nextKeys);
      setSelectedRowsMap((prev) => {
        const nextMap = { ...prev };
        (nextRows || []).forEach((row: any) => {
          if (row?.id) {
            nextMap[String(row.id)] = row;
          }
        });
        Object.keys(nextMap).forEach((key) => {
          if (!nextKeys.some((selectedKey) => String(selectedKey) === key)) {
            delete nextMap[key];
          }
        });
        return nextMap;
      });
    },
    [],
  );

  useEffect(() => {
    if (!listStateKey || listStateKey !== restoredListStateKey || typeof window === "undefined") return;
    const stateToPersist: PersistedModuleListState = {
      viewMode,
      searchTerm,
      currentView,
      visibleColumns,
      viewFilters: viewFiltersState,
      columnFilters,
      sorters: sanitizePersistedSorters(visibleSorters, moduleConfig),
      currentPage: Math.max(1, Number(current || 1)),
      pageSize: Math.max(1, Number(pageSize || DEFAULT_LIST_PAGE_SIZE)),
    };
    window.localStorage.setItem(
      listStateKey,
      JSON.stringify(stateToPersist),
    );
  }, [
    columnFilters,
    current,
    currentView,
    moduleConfig,
    listStateKey,
    pageSize,
    restoredListStateKey,
    searchTerm,
    viewFiltersState,
    viewMode,
    visibleColumns,
    visibleSorters,
  ]);

  // ✅ اضافه شد: Fetch dynamic و relation options
  useEffect(() => {
    if (!moduleConfig || !resolvedModuleId) return;

    let isActive = true;
    const optionPlan = buildModuleListOptionPlan(moduleConfig, visibleColumns, isKanbanView ? [kanbanGroupBy] : []);

    const applySnapshotToState = (
      snapshot: ReturnType<typeof readModuleOptionSnapshot>,
    ) => {
      if (!snapshot || !isActive) return;
      setDynamicOptions(snapshot.dynamicOptions || {});
      setRelationOptions(snapshot.relationOptions || {});
      setAllUsers(snapshot.allUsers || []);
      setAllRoles(snapshot.allRoles || []);
    };

    const mergeAndApplySnapshot = (
      patch: Parameters<typeof writeModuleOptionSnapshot>[1],
    ) => {
      if (!isActive) return;
      const current = readModuleOptionSnapshot(resolvedModuleId);
      const snapshot = writeModuleOptionSnapshot(resolvedModuleId, {
        dynamicOptions: mergeOptionMaps(
          current?.dynamicOptions,
          patch.dynamicOptions,
        ),
        relationOptions: mergeOptionMaps(
          current?.relationOptions,
          patch.relationOptions,
        ),
        allUsers: patch.allUsers ?? current?.allUsers ?? [],
        allRoles: patch.allRoles ?? current?.allRoles ?? [],
      });
      applySnapshotToState(snapshot);
    };

    const fetchOptions = async () => {
      // هر منبع به‌محض آماده‌شدن state را به‌روزرسانی می‌کند؛ کندی دایرکتوری
      // کاربران دیگر عنوان relation یا گزینه‌های داینامیک را معطل نمی‌کند.
      const dynamicTask = (
        optionPlan.immediateDynamicCategories.length > 0
          ? fetchDynamicOptionsMap(
              supabase,
              optionPlan.immediateDynamicCategories,
            )
          : Promise.resolve({} as Record<string, any[]>)
      )
        .then((immediateDynamicOptions) => {
          mergeAndApplySnapshot({ dynamicOptions: immediateDynamicOptions });
        })
        .catch((error) => {
          console.warn("Could not load module list dynamic options", error);
        });

      const relationTask = fetchModuleListRelationOptions(
        supabase,
        optionPlan.immediateRelationFields,
        null,
      )
        .then((partialRelationOptions) => {
          mergeAndApplySnapshot({ relationOptions: partialRelationOptions });
        })
        .catch((error) => {
          console.warn("Could not load module list relation options", error);
        });

      const directoryTask = fetchAssigneeDirectory(supabase)
        .then((directory) => {
          if (!isActive) return;
          const profileOptions = (directory.users || []).map((user: any) => ({
            label: user.display_name || user.full_name || "کاربر مرتبط",
            value: user.id,
            module: "profiles",
          }));
          const roleOptions = (directory.roles || []).map((role: any) => ({
            label: role.title || "نقش مرتبط",
            value: role.id,
            module: "org_roles",
          }));
          const assigneeOptions = [
            ...profileOptions,
            ...roleOptions.filter(
              (role) =>
                !profileOptions.some(
                  (user) => String(user.value) === String(role.value),
                ),
            ),
          ];
          const directoryOverrides: Record<string, any[]> = {
            profiles: profileOptions,
            assignee_id: assigneeOptions,
            org_roles: roleOptions,
            roles: roleOptions,
          };
          (optionPlan.immediateRelationFields || []).forEach((field: any) => {
            const key = String(field.key || "").trim();
            const relationConfig =
              field.type === FieldType.MULTI_RELATION
                ? field.multiRelationConfig || field.relationConfig
                : field.relationConfig;
            if (!key) return;
            if (
              field.type === FieldType.USER ||
              relationConfig?.targetModule === "profiles"
            ) {
              directoryOverrides[key] = profileOptions;
            } else if (
              relationConfig?.targetModule === "org_roles" ||
              relationConfig?.targetModule === "roles"
            ) {
              directoryOverrides[key] = roleOptions;
            }
          });
          mergeAndApplySnapshot({
            relationOptions: directoryOverrides,
            allUsers: directory.users,
            allRoles: directory.roles,
          });
        })
        .catch((error) => {
          console.warn("Could not load module list assignee directory", error);
        });

      await Promise.allSettled([dynamicTask, relationTask, directoryTask]);
    };

    applySnapshotToState(readModuleOptionSnapshot(resolvedModuleId));
    void fetchOptions();

    return () => {
      isActive = false;
    };
  }, [moduleConfig, resolvedModuleId, visibleColumns, isKanbanView, kanbanGroupBy]);
  useEffect(() => {
    if (
      !tagsField ||
      !shouldLoadTags ||
      !resolvedModuleId ||
      accessibleRecordIds.length === 0
    ) {
      setTagsMap((prev) => (Object.keys(prev).length > 0 ? {} : prev));
      setTagsLoading((prev) => (prev ? false : prev));
      setLoadedTagsRecordIdsSignature("");
      return;
    }

    let isActive = true;

    const fetchTags = async () => {
      try {
        setTagsLoading(true);
        const nextTagsMap = await fetchRecordTagsMap(
          supabase,
          resolvedModuleId,
          accessibleRecordIds,
        );

        if (!isActive) return;

        setTagsMap(nextTagsMap);
        setLoadedTagsRecordIdsSignature(accessibleRecordIdsSignature);
      } catch (err) {
        if (!isActive) return;
        console.error("Error fetching tags:", err);
        setTagsMap((prev) => (Object.keys(prev).length > 0 ? {} : prev));
        setLoadedTagsRecordIdsSignature(accessibleRecordIdsSignature);
      } finally {
        if (isActive) {
          setTagsLoading(false);
        }
      }
    };

    void fetchTags();

    return () => {
      isActive = false;
    };
  }, [
    accessibleRecordIdsSignature,
    resolvedModuleId,
    shouldLoadTags,
    tagsField,
  ]);

  const availableGroupFields = useMemo(() => {
    return (
      moduleConfig?.fields.filter(
        (f) =>
          (f.type === FieldType.STATUS || f.type === FieldType.SELECT) &&
          (Boolean(f.dynamicOptionsCategory) || (f.options?.length || 0) > 0) &&
          (canViewField ? canViewField(f.key) !== false : true),
      ) || []
    );
  }, [moduleConfig, canViewField]);

  const availableCalendarFields = useMemo(() => {
    return (
      moduleConfig?.fields.filter(
        (field) =>
          (field.type === FieldType.DATE ||
            field.type === FieldType.DATETIME) &&
          (canViewField ? canViewField(field.key) !== false : true),
      ) || []
    );
  }, [canViewField, moduleConfig]);

  useEffect(() => {
    let mounted = true;
    void hasCurrentOrgPlanFeature('map_view', { defaultEnabled: true })
      .then((enabled) => {
        if (mounted) setMapViewPlanEnabled(enabled === true);
      })
      .catch(() => {
        // سازمان‌های قدیمی که هنوز پروفایل SaaS ندارند، رفتار پیشین را حفظ می‌کنند.
        if (mounted) setMapViewPlanEnabled(true);
      });
    return () => { mounted = false; };
  }, []);

  const mapEnabled = useMemo(() => {
    if (!moduleConfig) return false;
    return mapViewPlanEnabled && moduleConfig.fields.some(
      (field) => field.type === FieldType.LOCATION || field.key === "location",
    );
  }, [mapViewPlanEnabled, moduleConfig]);

  const kanbanGroupOptions = useMemo(
    () =>
      availableGroupFields.map((f) => ({ label: f.labels.fa, value: f.key })),
    [availableGroupFields],
  );
  const calendarDateFieldOptions = useMemo(
    () =>
      availableCalendarFields.map((field) => ({
        label: getFieldLabelFa(field, {
          moduleId: resolvedModuleId,
          fallback: field.key,
        }),
        value: field.key,
      })),
    [availableCalendarFields, resolvedModuleId],
  );
  const mobileViewModeOptions = useMemo(
    () => [
      { label: "جدول", value: ViewMode.LIST, icon: <TableOutlined /> },
      { label: "گرید", value: ViewMode.GRID, icon: <AppstoreOutlined /> },
      ...(mapEnabled
        ? [
            {
              label: "نقشه",
              value: ViewMode.MAP,
              icon: <EnvironmentOutlined />,
            },
          ]
        : []),
      ...(availableCalendarFields.length > 0
        ? [
            {
              label: "تقویم",
              value: ViewMode.CALENDAR,
              icon: <CalendarOutlined />,
            },
          ]
        : []),
      ...(availableGroupFields.length > 0
        ? [
            {
              label: "کانبان",
              value: ViewMode.KANBAN,
              icon: <ColumnWidthOutlined />,
            },
          ]
        : []),
    ],
    [availableCalendarFields.length, availableGroupFields.length, mapEnabled],
  );

  const activeFilterBubbles = useMemo(() => {
    if (!moduleConfig) return [];
    const tagLabelById = new Map<string, string>(Object.entries(orgTagLabelsById));
    Object.values(tagsMap || {}).forEach((recordTags) => {
      if (!Array.isArray(recordTags)) return;
      recordTags.forEach((tag: any) => {
        const id = String(tag?.id || "").trim();
        const title = String(tag?.title || tag?.label || "").trim();
        if (id && title && !tagLabelById.has(id)) {
          tagLabelById.set(id, title);
        }
      });
    });

    const bubbles = viewFiltersState
      .map((filter, index) => {
        const simpleFilter = filter as CrudFilter & {
          field?: string;
          operator?: string;
          value?: any;
          _displayField?: string;
          _displayOperator?: string;
          _displayValue?: any;
        };
        const fieldKey = String(
          simpleFilter?._displayField || simpleFilter?.field || "",
        );
        const rawValue = Object.prototype.hasOwnProperty.call(simpleFilter, "_displayValue")
          ? simpleFilter._displayValue : simpleFilter.value;
        const label = getModuleListFilterLabel(simpleFilter, {
          moduleId: resolvedModuleId, fields: moduleConfig.fields,
          dynamicOptions, relationOptions: effectiveRelationOptions,
          users: allUsers, roles: allRoles, tagLabels: tagLabelById,
        });
        if (!label) return null;
        return {
          id: `view:${fieldKey}:${index}:${JSON.stringify(rawValue ?? null)}`,
          label,
          onRemove: () => {
            setViewFiltersState((prev) => {
              const nextFilters = prev.filter(
                (_item, filterIndex) => filterIndex !== index,
              );
              applyCombinedFilters(nextFilters, searchTerm, columnFilters);
              if ((currentView?.config?.filters || []).length > 0) {
                setCurrentView(null);
              }
              return nextFilters;
            });
          },
        };
      })
      .filter(Boolean) as Array<{
      id: string;
      label: string;
      onRemove: () => void;
    }>;

    if (searchTerm.trim()) {
      bubbles.unshift({
        id: `search:${searchTerm.trim()}`,
        label: `جستجو: ${searchTerm.trim()}`,
        onRemove: () => setSearchTerm(""),
      });
    }

    return bubbles;
  }, [
    allRoles,
    allUsers,
    columnFilters,
    currentView?.config?.filters,
    dynamicOptions,
    moduleConfig,
    effectiveRelationOptions,
    resolvedModuleId,
    searchTerm,
    tagsMap,
    viewFiltersState,
  ]);

  const columnFilterBubbles = useMemo(() => {
    if (!moduleConfig) return [];

    return Object.entries(columnFilters || {}).flatMap(([fieldKey, values]) => {
      if (!Array.isArray(values) || values.length === 0) return [];

      if (fieldKey === "assignee_id") {
        return values
          .map((raw) => String(raw ?? "").trim())
          .filter(Boolean)
          .map((rawValue) => {
            const label = getModuleListFilterValueLabel(fieldKey, rawValue, {
              moduleId: resolvedModuleId, fields: moduleConfig.fields, dynamicOptions,
              relationOptions: effectiveRelationOptions, users: allUsers, roles: allRoles,
            });
            return {
              id: `column:${fieldKey}:${rawValue}`,
              label: `${getAssigneeLabel(resolvedModuleId)}: ${label}`,
              onRemove: () => {
                const nextFilters = { ...columnFilters };
                const current = Array.isArray(nextFilters[fieldKey])
                  ? nextFilters[fieldKey]
                  : [];
                const nextValues = current.filter(
                  (item) => String(item) !== rawValue,
                );
                nextFilters[fieldKey] =
                  nextValues.length > 0 ? nextValues : null;
                setColumnFilters(nextFilters);
                applyCombinedFilters(viewFiltersState, searchTerm, nextFilters);
              },
            };
          });
      }

      const field = moduleConfig.fields.find((item) => item.key === fieldKey);
      if (!field) return [];
      const fieldLabel = getFieldLabelFa(field, {
        moduleId: resolvedModuleId,
        fallback: fieldKey,
      });
      const tagLabelById = new Map<string, string>(Object.entries(orgTagLabelsById));

      if (field.type === FieldType.TAGS) {
        Object.values(tagsMap || {}).forEach((recordTags) => {
          if (!Array.isArray(recordTags)) return;
          recordTags.forEach((tag: any) => {
            const id = String(tag?.id || "").trim();
            const title = String(tag?.title || tag?.label || "").trim();
            if (id && title && !tagLabelById.has(id)) {
              tagLabelById.set(id, title);
            }
          });
        });
      }

      return values
        .map((raw) => String(raw ?? "").trim())
        .filter(Boolean)
        .map((rawValue) => {
          const valueLabel = getModuleListFilterValueLabel(fieldKey, rawValue, {
            moduleId: resolvedModuleId, fields: moduleConfig.fields, dynamicOptions,
            relationOptions: effectiveRelationOptions, users: allUsers, roles: allRoles,
            tagLabels: tagLabelById,
          });
          return {
            id: `column:${fieldKey}:${rawValue}`,
            label: `${fieldLabel}: ${valueLabel}`,
            onRemove: () => {
              const nextFilters = { ...columnFilters };
              const current = Array.isArray(nextFilters[fieldKey])
                ? nextFilters[fieldKey]
                : [];
              const nextValues = current.filter(
                (item) => String(item) !== rawValue,
              );
              nextFilters[fieldKey] = nextValues.length > 0 ? nextValues : null;
              setColumnFilters(nextFilters);
              applyCombinedFilters(viewFiltersState, searchTerm, nextFilters);
            },
          };
        });
    });
  }, [
    allRoles,
    allUsers,
    columnFilters,
    dynamicOptions,
    effectiveRelationOptions,
    moduleConfig,
    resolvedModuleId,
    searchTerm,
    tagsMap,
    viewFiltersState,
  ]);

  const allListFilterBubbles = useMemo(
    () => [...activeFilterBubbles, ...columnFilterBubbles],
    [activeFilterBubbles, columnFilterBubbles],
  );
  const hasListFilterBubbles = allListFilterBubbles.length > 0;

  const clearAllListFilters = useCallback(() => {
    setSearchTerm("");
    setViewFiltersState([]);
    setColumnFilters({});
    if ((currentView?.config?.filters || []).length > 0) {
      setCurrentView(null);
    }
    applyCombinedFilters([], "", {});
  }, [currentView?.config?.filters]);

  useEffect(() => {
    if (viewMode !== ViewMode.KANBAN) return;
    if (kanbanGroupBy) return;
    if (availableGroupFields.length === 0) return;
    const defaultField =
      availableGroupFields.find((f) => f.type === FieldType.STATUS) ||
      availableGroupFields[0];
    setKanbanGroupBy(defaultField.key);
  }, [viewMode, kanbanGroupBy, availableGroupFields]);

  useEffect(() => {
    if (viewMode !== ViewMode.CALENDAR) return;
    const selectedFieldStillAvailable = availableCalendarFields.some(
      (field) => field.key === calendarDateField,
    );
    if (calendarDateField && selectedFieldStillAvailable) return;
    if (availableCalendarFields.length === 0) return;
    const defaultField =
      availableCalendarFields.find(
        (field) => field.key === "due_date" || field.key === "invoice_date",
      ) || availableCalendarFields[0];
    setCalendarDateField(defaultField.key);
  }, [viewMode, calendarDateField, availableCalendarFields]);

  useEffect(() => {
    setKanbanColumns({});
    setKanbanReady(false);
  }, [kanbanGroupBy, resolvedModuleId, viewMode]);

  useEffect(() => {
    if (viewMode !== ViewMode.MAP) return;
    if (mapEnabled) return;
    setViewMode(moduleConfig?.defaultViewMode || ViewMode.LIST);
  }, [viewMode, mapEnabled, moduleConfig?.defaultViewMode]);

  useEffect(() => {
    if (viewMode !== ViewMode.CALENDAR) return;
    if (availableCalendarFields.length > 0) return;
    setViewMode(moduleConfig?.defaultViewMode || ViewMode.LIST);
  }, [viewMode, availableCalendarFields.length, moduleConfig?.defaultViewMode]);

  const handleRefresh = useCallback(() => {
    tagViewFilterIdsCacheRef.current = null;
    setTagViewFilterRefreshSeed((prev) => prev + 1);
    setKanbanRefreshSeed((prev) => prev + 1);
    applyCombinedFilters(viewFiltersState, searchTerm, columnFilters, false);
    void tableQueryResult.refetch();
  }, [columnFilters, fieldPermissions, fieldPermissionsReady, permissionFilters, searchTerm, tableQueryResult, viewFiltersState]);

  const handleSyncVoipCalls = useCallback(async () => {
    if (resolvedModuleId !== "voip_call_reports" || voipCallSyncing) return;
    setVoipCallSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke(
        "telefonchy_smartcall",
        {
          body: {
            action: "sync_recent_calls",
            days: 7,
            perPage: 50,
          },
        },
      );
      if (error) throw error;
      if (!data?.success) {
        throw new Error(
          String(data?.message || "همگام‌سازی تماس‌های VoIP ناموفق بود."),
        );
      }
      showListMessage(
        "success",
        String(data?.message || "تماس‌های اخیر VoIP همگام‌سازی شد."),
      );
      reloadAfterListAction();
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "خطا در همگام‌سازی تماس‌های VoIP"),
      );
    } finally {
      setVoipCallSyncing(false);
    }
  }, [resolvedModuleId, showListMessage, tableQueryResult, voipCallSyncing]);

  const openRecordFromList = useCallback(
    (record: any) => {
      const recordId = String(record?.id || "").trim();
      if (!resolvedModuleId || !recordId) return;
      if (resolvedModuleId === "cash_bank_operations") {
        const sourceNavigation = resolveCashBankSourceNavigation(record);
        if (sourceNavigation) {
          navigate(
            `/${sourceNavigation.moduleId}/${sourceNavigation.recordId}`,
            {
              state: sourceNavigation.state,
            },
          );
          return;
        }
      }
      if (useSaasUserDrawer) {
        setSaasUserDrawerRecord(record as SaasAdminUserRow);
        return;
      }
      if (useSaasOrgDrawer) {
        setSaasOrgDrawerRecord(resolvedModuleId === 'saas_demo_requests' ? {
          ...record,
          source_kind: record.org_id ? 'org' : 'request',
          source_id: record.org_id || record.id,
          request_id: record.id,
          org_name: record.organization_name || record.business_name || record.full_name,
          owner_name: record.full_name,
          owner_email: record.email,
          primary_contact_mobile: record.mobile,
          is_demo: record.is_demo_request !== false,
          provision_state: record.org_id ? 'provisioned' : 'request_pending',
        } : record);
        return;
      }
      if (useQuickPreviewModal) {
        setPreviewRecordId(recordId);
        return;
      }
      navigate(`/${resolvedModuleId}/${recordId}`);
    },
    [navigate, resolvedModuleId, useQuickPreviewModal, useSaasOrgDrawer, useSaasUserDrawer],
  );

  const getRecordListHref = useCallback(
    (record: any) => {
      if (selectedRowKeys.length > 0) return undefined;
      const recordId = String(record?.id || "").trim();
      if (!resolvedModuleId || !recordId) return undefined;
      if (resolvedModuleId === "cash_bank_operations") {
        const sourceNavigation = resolveCashBankSourceNavigation(record);
        if (sourceNavigation) {
          return `/${sourceNavigation.moduleId}/${sourceNavigation.recordId}`;
        }
      }
      return `/${resolvedModuleId}/${recordId}`;
    },
    [resolvedModuleId, selectedRowKeys.length],
  );

  const handleTableRowProps = useCallback(
    (record: any) => ({
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        if (selectedRowKeys.length > 0) return;
        const target = event.target as HTMLElement | null;
        if (
          target?.closest(
            'a,button,input,label,select,textarea,[role="button"],.ant-btn,.ant-checkbox-wrapper,.ant-checkbox,.ant-modal-root,.ant-modal-wrap,.ant-drawer,.ant-popover,.ant-select-dropdown,.ant-picker-dropdown,[data-testid="global-process-modal"]',
          )
        ) {
          return;
        }
        openRecordFromList(record);
      },
      style: { cursor: selectedRowKeys.length > 0 ? "default" : "pointer" },
    }),
    [selectedRowKeys, openRecordFromList],
  );

  const moduleListNavigate = useCallback(
    (path: string) => {
      const normalizedPath = String(path || "").trim();
      if (resolvedModuleId === "cash_bank_operations") {
        const moduleRecordPrefix = `/${resolvedModuleId}/`;
        if (normalizedPath.startsWith(moduleRecordPrefix)) {
          const recordId = normalizedPath
            .slice(moduleRecordPrefix.length)
            .split("/")[0];
          if (recordId && recordId !== "create") {
            const cashBankRecord = enrichedData.find(
              (item: any) => String(item?.id || "").trim() === recordId,
            );
            const sourceNavigation =
              resolveCashBankSourceNavigation(cashBankRecord);
            if (sourceNavigation) {
              navigate(
                `/${sourceNavigation.moduleId}/${sourceNavigation.recordId}`,
                {
                  state: sourceNavigation.state,
                },
              );
              return;
            }
          }
        }
      }
      if (useSaasUserDrawer && resolvedModuleId) {
        const moduleRecordPrefix = `/${resolvedModuleId}/`;
        if (normalizedPath.startsWith(moduleRecordPrefix)) {
          const recordId = normalizedPath
            .slice(moduleRecordPrefix.length)
            .split("/")[0];
          const record = enrichedData.find(
            (item: any) => String(item?.id || "") === recordId,
          );
          if (record) {
            setSaasUserDrawerRecord(record as SaasAdminUserRow);
            return;
          }
        }
      }
      if (useSaasOrgDrawer && resolvedModuleId) {
        const moduleRecordPrefix = `/${resolvedModuleId}/`;
        if (normalizedPath.startsWith(moduleRecordPrefix)) {
          const recordId = normalizedPath
            .slice(moduleRecordPrefix.length)
            .split("/")[0];
          const record = enrichedData.find(
            (item: any) => String(item?.id || "") === recordId,
          );
          if (record) {
            setSaasOrgDrawerRecord(resolvedModuleId === 'saas_demo_requests' ? {
          ...record,
          source_kind: record.org_id ? 'org' : 'request',
          source_id: record.org_id || record.id,
          request_id: record.id,
          org_name: record.organization_name || record.business_name || record.full_name,
          owner_name: record.full_name,
          owner_email: record.email,
          primary_contact_mobile: record.mobile,
          is_demo: record.is_demo_request !== false,
          provision_state: record.org_id ? 'provisioned' : 'request_pending',
        } : record);
            return;
          }
        }
      }
      if (useQuickPreviewModal && resolvedModuleId) {
        const moduleRecordPrefix = `/${resolvedModuleId}/`;
        if (normalizedPath.startsWith(moduleRecordPrefix)) {
          const recordId = normalizedPath
            .slice(moduleRecordPrefix.length)
            .split("/")[0];
          if (recordId && recordId !== "create") {
            setPreviewRecordId(recordId);
            return;
          }
        }
      }
      navigate(normalizedPath);
    },
    [
      enrichedData,
      navigate,
      resolvedModuleId,
      useQuickPreviewModal,
      useSaasOrgDrawer,
      useSaasUserDrawer,
    ],
  );

  function buildColumnCrudFilters(
    nextColumnFilters: ColumnFiltersState,
  ): CrudFilters {
    return buildModuleListColumnCrudFilters(
      moduleConfig,
      nextColumnFilters as any,
    );
  }

  function buildMergedFilters(
    nextViewFilters: CrudFilters,
    nextSearchTerm: string,
    nextColumnFilters: ColumnFiltersState,
    nextPermFilters: CrudFilters = [],
    nextSearchFieldPermissions?: Record<string, any>,
  ): CrudFilters {
    const virtualFieldKeys = new Set(
      (moduleConfig?.fields || [])
        .filter((field) => isWorkflowVirtualField(field))
        .map((field) => String(field?.key || "").trim())
        .filter(Boolean),
    );
    const sanitizeFilter = (item: any): any | null => {
      if (!item || typeof item !== 'object') return null;
      const fieldKey = String(item?.field || "").trim();
      if (fieldKey && virtualFieldKeys.has(fieldKey)) return null;
      if (
        Array.isArray(item?.value) &&
        (item?.operator === "and" || item?.operator === "or")
      ) {
        const value = item.value.map(sanitizeFilter).filter(Boolean);
        return value.length > 0 ? { ...item, value } : null;
      }
      return refreshRelativeViewDateFilter(item, moduleConfig?.fields || []);
    };
    const mergedFilters = [
      ...(Array.isArray(forcedFilters) ? forcedFilters : []),
      ...nextPermFilters,
      ...nextViewFilters,
    ]
      .map(sanitizeFilter)
      .filter(Boolean)
      .filter(
        (item: any) => !getTagViewFilterMeta(item, moduleConfig),
      ) as CrudFilters;
    mergedFilters.push(...buildColumnCrudFilters(nextColumnFilters));
    const searchFieldKeys = nextSearchFieldPermissions
      ? buildModuleListSearchFieldKeys(moduleConfig, nextSearchFieldPermissions)
      : moduleListSearchFieldKeys;
    const searchFilter = buildModuleListSearchFilter(
      nextSearchTerm,
      searchFieldKeys,
    );
    if (searchFilter) {
      mergedFilters.push(searchFilter);
    }
    return mergedFilters;
  }

  async function buildViewCrudFilters(
    nextViewFiltersConfig: any[],
    logic?: "and" | "or",
  ): Promise<CrudFilters> {
    if (!moduleConfig || !Array.isArray(nextViewFiltersConfig)) return [];

    const resolveAssigneeTargets = async (rawValue: any) => {
      const normalizedValues = (
        Array.isArray(rawValue)
          ? rawValue
          : rawValue !== undefined && rawValue !== null && rawValue !== ""
            ? [rawValue]
            : []
      )
        .map((item) => String(item ?? "").trim())
        .filter(Boolean);

      if (normalizedValues.length === 0) {
        return {
          assigneeIds: [] as string[],
          assigneeRoleIds: [] as string[],
        };
      }

      const directory = await fetchAssigneeDirectory(supabase);
      const users = Array.isArray(directory?.users) ? directory.users : [];
      const roles = Array.isArray(directory?.roles) ? directory.roles : [];
      const viewer = normalizedValues.some(value => value === "__current_user__" || value === "__current_role__")
        ? await getCachedAuthUser(supabase) : null;
      return resolveViewAssignees(normalizedValues, users, roles, viewer?.id || null);
    };

    const filters: CrudFilters = [];

    for (const rawFilter of nextViewFiltersConfig) {
      const fieldKey = String(rawFilter?.field || "").trim();
      const operator = String(rawFilter?.operator || "").trim();
      const value = rawFilter?.value;
      if (!fieldKey || !operator) continue;
      const configuredField = moduleConfig.fields.find(
        (item) => String(item?.key || "").trim() === fieldKey,
      );
      if (isWorkflowVirtualField(configuredField)) continue;

      if (fieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY) {
        const supportsRoles = supportsModuleRoleAssignee(moduleConfig);
        if (!supportsRoles && (operator === "is_null" || operator === "not_null")) {
          filters.push({ field: "assignee_id", operator: operator === "is_null" ? "null" : "nnull", value: null,
            _displayField: fieldKey, _displayOperator: operator, _displayValue: value } as any);
          continue;
        }
        if (operator === "is_null") {
          filters.push(
            {
              field: "assignee_id",
              operator: "null",
              value: null,
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any,
            {
              field: "assignee_role_id",
              operator: "null",
              value: null,
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any,
          );
          continue;
        }

        if (operator === "not_null") {
          filters.push({
            operator: "or",
            value: [
              { field: "assignee_id", operator: "nnull", value: null },
              { field: "assignee_role_id", operator: "nnull", value: null },
            ],
            _displayField: fieldKey,
            _displayOperator: operator,
            _displayValue: value,
          } as any);
          continue;
        }

        const { assigneeIds, assigneeRoleIds: roleIds } =
          await resolveAssigneeTargets(value);

        const assigneeRoleIds = supportsRoles ? roleIds : [];
        if (operator === "eq" || operator === "contains" || operator === "in") {
          const nextOrFilters: CrudFilter[] = [];
          if (assigneeIds.length > 0) {
            nextOrFilters.push({
              field: "assignee_id",
              operator: assigneeIds.length > 1 ? "in" : "eq",
              value: assigneeIds.length > 1 ? assigneeIds : assigneeIds[0],
            } as any);
          }
          if (assigneeRoleIds.length > 0) {
            nextOrFilters.push({
              field: "assignee_role_id",
              operator: assigneeRoleIds.length > 1 ? "in" : "eq",
              value:
                assigneeRoleIds.length > 1
                  ? assigneeRoleIds
                  : assigneeRoleIds[0],
            } as any);
          }
          if (!nextOrFilters.length) {
            filters.push({ field: "id", operator: "null", value: null, _displayField: fieldKey,
              _displayOperator: operator, _displayValue: value } as any);
          }
          if (nextOrFilters.length > 0) {
            filters.push(
              (nextOrFilters.length === 1
                ? {
                    ...nextOrFilters[0],
                    _displayField: fieldKey,
                    _displayOperator: operator,
                    _displayValue: value,
                  }
                : {
                    operator: "or",
                    value: nextOrFilters,
                    _displayField: fieldKey,
                    _displayOperator: operator,
                    _displayValue: value,
                  }) as any,
            );
          }
          continue;
        }

        if (
          operator === "neq" ||
          operator === "not_contains" ||
          operator === "not_in"
        ) {
          if (assigneeIds.length > 0) {
            filters.push({
              operator: "or",
              value: [
                { field: "assignee_id", operator: "null", value: null },
                {
                  field: "assignee_id",
                  operator: assigneeIds.length > 1 ? "nin" : "ne",
                  value: assigneeIds.length > 1 ? assigneeIds : assigneeIds[0],
                },
              ],
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any);
          }
          if (assigneeRoleIds.length > 0) {
            filters.push({
              operator: "or",
              value: [
                { field: "assignee_role_id", operator: "null", value: null },
                {
                  field: "assignee_role_id",
                  operator: assigneeRoleIds.length > 1 ? "nin" : "ne",
                  value:
                    assigneeRoleIds.length > 1
                      ? assigneeRoleIds
                      : assigneeRoleIds[0],
                },
              ],
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any);
          }
          continue;
        }

        continue;
      }

      const field = moduleConfig.fields.find(
        (item) => String(item?.key || "").trim() === fieldKey,
      );
      if (!field) continue;

      if (field.type === FieldType.TAGS) {
        const isCountOperator =
          operator === "multi_count_gt" || operator === "multi_count_lt";
        const selectedCount = Number(value);
        const normalizedTagIds = (
          Array.isArray(value)
            ? value
            : value !== undefined && value !== null && value !== ""
              ? [value]
              : []
        )
          .map((item) => String(item ?? "").trim())
          .filter(Boolean);

        filters.push({
          field: TAG_VIEW_FILTER_FIELD,
          operator: "eq",
          value: {
            fieldKey,
            sourceOperator: operator,
            tagIds: isCountOperator ? [] : normalizedTagIds,
            selectedCount:
              isCountOperator && Number.isFinite(selectedCount)
                ? Math.max(0, Math.floor(selectedCount))
                : undefined,
          },
          _displayField: fieldKey,
          _displayOperator: operator,
          _displayValue: isCountOperator ? selectedCount : normalizedTagIds,
          _isTagViewFilter: true,
        } as any);
        continue;
      }

      if (isJsonArrayViewFilterField(field)) {
        if (operator === "multi_count_gt" || operator === "multi_count_lt") {
          const selectedCount = Number(value);
          if (!Number.isFinite(selectedCount) || selectedCount < 0) continue;
          const { data: matchedRows, error } = await supabase.rpc(
            "filter_records_by_json_array_count",
            {
              p_table_name: moduleConfig.table,
              p_field_name: fieldKey,
              p_operator: operator === "multi_count_gt" ? "gt" : "lt",
              p_count: Math.floor(selectedCount),
            },
          );
          if (error) throw error;
          filters.push({
            field: "id",
            operator: "in",
            value: (matchedRows || [])
              .map((row: any) => String(row?.record_id || "").trim())
              .filter(Boolean),
            _displayField: fieldKey,
            _displayOperator: operator,
            _displayValue: selectedCount,
          } as any);
          continue;
        }
        const arrayFilters = buildJsonArrayViewCrudFilters(
          fieldKey,
          operator,
          value,
        );
        if (arrayFilters.length > 0) {
          filters.push(...arrayFilters);
          continue;
        }
      }

      switch (operator) {
        case "eq":
        case "contains":
        case "gt":
        case "gte":
        case "lt":
        case "lte":
          filters.push({ field: fieldKey, operator, value } as any);
          continue;
        case "neq":
          if (fieldKey === "id" || value === null || value === undefined || value === "") {
            filters.push({ field: fieldKey, operator: "ne", value } as any);
          } else {
            filters.push({
              operator: "or",
              value: [
                { field: fieldKey, operator: "null", value: null },
                { field: fieldKey, operator: "ne", value },
              ],
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any);
          }
          continue;
        case "not_contains":
          if (fieldKey === "id") {
            filters.push({
              field: fieldKey,
              operator: "ncontains",
              value,
            } as any);
          } else {
            filters.push({
              operator: "or",
              value: [
                { field: fieldKey, operator: "null", value: null },
                { field: fieldKey, operator: "ncontains", value },
              ],
              _displayField: fieldKey,
              _displayOperator: operator,
              _displayValue: value,
            } as any);
          }
          continue;
        case "starts_with":
          filters.push({
            field: fieldKey,
            operator: "startswith",
            value,
          } as any);
          continue;
        case "ends_with":
          filters.push({ field: fieldKey, operator: "endswith", value } as any);
          continue;
        case "in": {
          const values = Array.isArray(value)
            ? value
            : value !== undefined && value !== null && value !== ""
              ? [value]
              : [];
          if (values.length > 0) {
            filters.push({
              field: fieldKey,
              operator: "in",
              value: values,
            } as any);
          }
          continue;
        }
        case "not_in": {
          const values = Array.isArray(value)
            ? value
            : value !== undefined && value !== null && value !== ""
              ? [value]
              : [];
          if (values.length > 0) {
            if (fieldKey === "id") {
              filters.push({
                field: fieldKey,
                operator: "nin",
                value: values,
              } as any);
            } else {
              filters.push({
                operator: "or",
                value: [
                  { field: fieldKey, operator: "null", value: null },
                  { field: fieldKey, operator: "nin", value: values },
                ],
                _displayField: fieldKey,
                _displayOperator: operator,
                _displayValue: values,
              } as any);
            }
          }
          continue;
        }
        case "is_true":
          filters.push({ field: fieldKey, operator: "eq", value: true } as any);
          continue;
        case "is_false":
          filters.push({
            field: fieldKey,
            operator: "eq",
            value: false,
          } as any);
          continue;
        case "is_null":
          filters.push({
            field: fieldKey,
            operator: "null",
            value: null,
          } as any);
          continue;
        case "not_null":
          filters.push({
            field: fieldKey,
            operator: "nnull",
            value: null,
          } as any);
          continue;
        case "is_today":
        case "is_yesterday":
        case "is_tomorrow":
        case "is_this_week":
        case "is_last_week":
        case "is_this_month":
        case "is_last_month":
        case "date_between": {
          const rangeFilters = buildCalendarViewFilters(field, operator, value);
          if (rangeFilters) filters.push(...rangeFilters);
          continue;
        }
        case "datetime_between": {
          const from = typeof value?.from === "string" ? new Date(value.from) : null;
          const to = typeof value?.to === "string" ? new Date(value.to) : null;
          if (from && to && Number.isFinite(from.getTime()) && Number.isFinite(to.getTime())) {
            filters.push(
              { field: fieldKey, operator: "gte", value: from.toISOString() },
              { field: fieldKey, operator: "lte", value: to.toISOString() },
            );
          }
          continue;
        }
        default:
          continue;
      }
    }

    if (logic === "or" && filters.length > 1) {
      return [{ operator: "or", value: filters } as any];
    }

    return filters;
  }

  function canBuildViewConditionAsCrudFilter(condition: any) {
    const fieldKey = String(condition?.field || "").trim();
    const operator = String(condition?.operator || "").trim();
    if (!fieldKey || !operator || !moduleConfig) return false;
    if (isTableConditionOperator(operator)) return false;
    if (fieldKey === WORKFLOW_ASSIGNEE_FIELD_KEY)
      return ["eq", "contains", "in", "neq", "not_contains", "not_in", "is_null", "not_null"].includes(operator);
    const field = moduleConfig.fields.find(
      (item) => String(item?.key || "").trim() === fieldKey,
    );
    if (!field || isWorkflowVirtualField(field)) return false;
    if (operator === "multi_count_gt" || operator === "multi_count_lt")
      return field.type === FieldType.TAGS || isJsonArrayViewFilterField(field);
    return [
      "eq", "contains", "gt", "gte", "lt", "lte", "neq", "not_contains", "starts_with", "ends_with",
      "in", "not_in", "is_true", "is_false", "is_null", "not_null", "datetime_between", ...CALENDAR_VIEW_OPERATORS,
    ].includes(operator);
  }

  async function buildPermissionViewCrudFilters(
    group?: ViewConditionGroup | null,
  ): Promise<CrudFilters> {
    const normalized = normalizeViewConditionGroup(group);
    const conditionsAll = normalized.conditions_all || [];
    const conditionsAny = normalized.conditions_any || [];
    const allFilters = await buildViewCrudFilters(
      conditionsAll as any[],
      "and",
    );

    if (conditionsAny.length === 0) return allFilters;

    if (!conditionsAny.every((condition) => canBuildViewConditionAsCrudFilter(condition)
      && !([...CALENDAR_VIEW_OPERATORS, "datetime_between"] as string[]).includes(String(condition.operator)))) {
      return allFilters;
    }

    const anyFilters = await buildViewCrudFilters(conditionsAny as any[], "or");
    return [...allFilters, ...anyFilters];
  }

  function applyCombinedFilters(
    nextViewFilters: CrudFilters,
    nextSearchTerm: string,
    nextColumnFilters: ColumnFiltersState,
    resetPage = true,
    nextPermissionFilters: CrudFilters = permissionFilters,
    nextFieldPermissions?: Record<string, any>,
  ) {
    const mergedFilters = buildMergedFilters(
      nextViewFilters,
      nextSearchTerm,
      nextColumnFilters,
      nextPermissionFilters,
      nextFieldPermissions ??
        (fieldPermissionsReady ? fieldPermissions : undefined),
    );
    const nextSignature = JSON.stringify(mergedFilters);
    if (lastAppliedFiltersSignatureRef.current !== nextSignature) {
      lastAppliedFiltersSignatureRef.current = nextSignature;
      setFilters(mergedFilters, "replace");
    }
    if (resetPage && current !== 1) {
      setCurrent?.(1);
    }
  }

  const handleColumnFiltersChange = useCallback(
    (nextFilters: ColumnFiltersState) => {
      setColumnFilters(nextFilters);
      applyCombinedFilters(viewFiltersState, searchTerm, nextFilters);
    },
    [searchTerm, viewFiltersState],
  );

  useEffect(() => {
    if (
      !isListView ||
      !hasActiveTagViewFilters ||
      !resolvedModuleId ||
      !dataResource
    ) {
      setTagViewFilterRows((prev) => (prev.length > 0 ? [] : prev));
      setTagViewFilterTotal((prev) => (prev !== 0 ? 0 : prev));
      setTagViewFilterLoading((prev) => (prev ? false : prev));
      tagViewFilterIdsCacheRef.current = null;
      return;
    }

    let isActive = true;

    const loadTagFilteredRows = async () => {
      try {
        setTagViewFilterLoading(true);

        const serverFilters = buildMergedFilters(
          viewFiltersState,
          searchTerm,
          columnFilters,
        );
        const orderedFilteredIds =
          await resolveOrderedTagFilteredIds(serverFilters);

        const safeCurrent = Math.max(1, Number(current || 1));
        const safePageSize = Math.max(
          1,
          Number(pageSize || DEFAULT_LIST_PAGE_SIZE),
        );
        const fromIndex = (safeCurrent - 1) * safePageSize;
        const pageIds = orderedFilteredIds.slice(
          fromIndex,
          fromIndex + safePageSize,
        );

        const pageRows =
          pageIds.length > 0
            ? await fetchRowsByIdsPreservingOrder(pageIds, serverFilters)
            : [];

        if (!isActive) return;
        setTagViewFilterRows(pageRows);
        setTagViewFilterTotal(orderedFilteredIds.length);
      } catch (error) {
        if (!isActive) return;
        console.error("Error while applying tag view filters:", error);
        setTagViewFilterRows([]);
        setTagViewFilterTotal(0);
      } finally {
        if (isActive) {
          setTagViewFilterLoading(false);
        }
      }
    };

    void loadTagFilteredRows();

    return () => {
      isActive = false;
    };
  }, [
    columnFilters,
    current,
    dataResource,
    fetchRowsByIdsPreservingOrder,
    hasActiveTagViewFilters,
    isListView,
    pageSize,
    resolveOrderedTagFilteredIds,
    searchTerm,
    tagViewFilterRefreshSeed,
    viewFiltersState,
  ]);

  const handleViewChange = useCallback(
    (view: SavedView | null, config: any) => {
      const requestId = ++viewFilterRequestId.current;
      const currentConfig = currentView?.config || null;
      const sameViewId = (currentView?.id || null) === (view?.id || null);
      const sameConfig = JSON.stringify(currentConfig) === JSON.stringify(config || null);
      if (sameViewId && sameConfig) return;

      const applyViewFilters = async () => {
        try {
          const filters = Array.isArray(config?.filters)
            ? await buildViewCrudFilters(config.filters.filter(canBuildViewConditionAsCrudFilter))
            : [];
          if (requestId !== viewFilterRequestId.current) return;
          setCurrentView(view);
          setViewFiltersState(filters);
          applyCombinedFilters(filters, searchTerm, columnFilters);
        } catch (error) {
          if (requestId === viewFilterRequestId.current) {
            showListMessage("error", toFaErrorMessage(error, "اعمال شرط‌های نما انجام نشد"));
          }
        }
      };
      void applyViewFilters();

      // اعمال ستون‌های انتخاب‌شده
      if (
        config &&
        config.columns &&
        Array.isArray(config.columns) &&
        config.columns.length > 0
      ) {
        setVisibleColumns(
          normalizeVisibleColumnsForView(
            resolvedModuleId,
            moduleConfig,
            view,
            config.columns,
          ),
        );
      } else {
        setVisibleColumns([]);
      }

      // اعمال ترتیب نمایش
      if (config && Array.isArray(config.sort) && config.sort.length > 0) {
        const viewSorters = config.sort
          .filter(
            (s: any) =>
              String(s?.field || "").trim() &&
              (s?.order === "asc" || s?.order === "desc"),
          )
          .map((s: any) => ({
            field: String(s.field),
            order: s.order as "asc" | "desc",
          }));
        if (viewSorters.length > 0) {
          setSorters(ensureStableCrudSorters(viewSorters));
        }
      }
    },
    [
      columnFilters,
      currentView,
      moduleConfig,
      resolvedModuleId,
      searchTerm,
      setSorters,
      showListMessage,
    ],
  );

  const handleViewModeChange = useCallback(
    (nextMode: ViewMode) => {
      if (nextMode === viewMode) return;
      lastRequestedPageSizeRef.current = null;
      setSelectedRowKeys([]);
      setSelectedRowsMap({});
      setListVisibleRowKeys(null);

      if (nextMode === ViewMode.LIST) {
        setHasListInitialPaintCompleted(false);
        if (current !== 1) {
          setCurrent?.(1);
        }
        if (Number(pageSize || 0) !== DEFAULT_LIST_PAGE_SIZE) {
          lastRequestedPageSizeRef.current = DEFAULT_LIST_PAGE_SIZE;
          setPageSize(DEFAULT_LIST_PAGE_SIZE);
        }
      } else if (nextMode === ViewMode.GRID) {
        setGridPageSize(getDefaultGridPageSize());
      } else if (nextMode === ViewMode.KANBAN) {
        setKanbanColumns({});
        setKanbanReady(false);
      }

      // فیلترهای جدول منبع مشترک همه نماها هستند؛ قبل از تغییر نما دوباره اعمال می‌شوند.
      applyCombinedFilters(viewFiltersState, searchTerm, columnFilters, false);
      setViewMode(nextMode);
    },
    [
      columnFilters,
      current,
      pageSize,
      searchTerm,
      setCurrent,
      setPageSize,
      viewFiltersState,
      viewMode,
    ],
  );

  const handleMobileViewModeSelect = useCallback(
    (nextMode: ViewMode) => {
      handleViewModeChange(nextMode);
      if (nextMode !== ViewMode.KANBAN && nextMode !== ViewMode.CALENDAR) {
        setIsMobileViewModeSheetOpen(false);
      }
    },
    [handleViewModeChange],
  );

  // ✅ FIX: سرچ فقط فیلتر سرچ را اضافه/حذف می‌کند و به فیلترهای View دست نمی‌زند
  useEffect(() => {
    const nextFilterSignature = JSON.stringify([viewFiltersState, searchTerm, columnFilters]);
    if (lastFilterSyncSignatureRef.current === nextFilterSignature) {
      return;
    }
    lastFilterSyncSignatureRef.current = nextFilterSignature;
    const handle = window.setTimeout(() => {
      applyCombinedFilters(viewFiltersState, searchTerm, columnFilters);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [columnFilters, searchTerm, viewFiltersState]);

  const handleTableChange = useCallback(
    (pagination: any, _tableFilters: any, sorter: any, extra: any) => {
      if (extra?.action === "filter") {
        return;
      }

      const nextCurrent = Number(pagination?.current || 1);
      const nextPageSize = Number(
        pagination?.pageSize || DEFAULT_LIST_PAGE_SIZE,
      );
      if (nextPageSize && nextPageSize !== Number(pageSize || 0)) {
        setPageSize(nextPageSize);
      }
      if (nextCurrent && nextCurrent !== Number(current || 1)) {
        setCurrent(nextCurrent);
      }

      if (extra?.action === "sort") {
        const nextSorters = normalizeCrudSorters(
          mapAntdSorterToCrudSorting(sorter),
        );
        setSorters(
          ensureStableCrudSorters(
            nextSorters.length > 0
              ? nextSorters
              : getDefaultSorters(moduleConfig),
          ),
        );
        return;
      }

      if (extra?.action === "paginate") {
        return;
      }

      tableProps.onChange?.(pagination, {}, sorter, extra);
    },
    [
      current,
      moduleConfig,
      pageSize,
      setCurrent,
      setPageSize,
      setSorters,
      tableProps,
    ],
  );

  const handleSelectAllAcrossPages = useCallback(async () => {
    if (!resolvedModuleId || selectAllPagesLoading) return;

    const mergedFilters = buildMergedFilters(
      viewFiltersState,
      searchTerm,
      columnFilters,
    );
    const pageSize = 1000;
    const selectedRowsById = new Map<string, any>();
    const closeLoadingMessage = showListMessage(
      "loading",
      "در حال انتخاب همه رکوردهای صفحات...",
    );
    setSelectAllPagesLoading(true);

    try {
      let currentPage = 1;
      let totalPages = 1;

      while (currentPage <= totalPages) {
        const response = await refineProvider.getList({
          resource: dataResource || resolvedModuleId,
          pagination: { current: currentPage, pageSize },
          sorters: stableSorters,
          filters: mergedFilters,
          meta: {
            select: needsClientViewConditions
              ? buildModuleListRowSelect(moduleConfig, [], { filters: mergedFilters, conditionFields: conditionFilterFields })
              : "id,status,assignee_type,assignee_id,assignee_role_id",
          },
        });

        const rows = Array.isArray(response?.data) ? response.data : [];
        rows.forEach((row: any) => {
          const rowId = String(row?.id || "").trim();
          if (!rowId) return;
          selectedRowsById.set(rowId, row);
        });

        if (currentPage === 1) {
          const totalRows = Number(response?.total || 0);
          if (totalRows > 0) {
            totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
          } else if (rows.length < pageSize) {
            break;
          } else {
            totalPages = Number.MAX_SAFE_INTEGER;
          }
        } else if (
          rows.length < pageSize &&
          totalPages === Number.MAX_SAFE_INTEGER
        ) {
          break;
        }

        if (!rows.length) break;
        currentPage += 1;
      }

      const allRows = Array.from(selectedRowsById.values());
      let allowedRows = allRows.filter((row) =>
        canAccessAssignedRecord(
          row,
          currentUserId,
          currentUserRoleId,
          recordScope,
          {
            currentOrgId,
            allowedRoleIds,
            allowedUserIds,
          },
        ),
      );

      if (
        needsClientViewConditions &&
        allowedRows.length > 0
      ) {
        const context = createWorkflowEvaluationContext(resolvedModuleId);
        const evaluatedRows: any[] = [];
        for (let offset = 0; offset < allowedRows.length; offset += 250) {
          const chunk = allowedRows.slice(offset, offset + 250);
          if (conditionFilterFields.includes("tags")) await prefetchWorkflowRecordTags({
            moduleId: resolvedModuleId, records: chunk, context,
          });
          evaluatedRows.push(...await Promise.all(chunk.map(async (row) => {
            try {
              const passed = await evaluateViewResidual(row, context);
              return passed ? row : null;
            } catch {
              return null;
            }
          })));
        }
        allowedRows = evaluatedRows.filter(Boolean) as any[];
      }
      const allowedKeys = allowedRows
        .map((row) => String(row?.id || "").trim())
        .filter(Boolean);

      if (!allowedKeys.length) {
        showListMessage("warning", "رکوردی برای انتخاب در همه صفحات پیدا نشد.");
        return;
      }

      setSelectedRowKeys((prev) =>
        Array.from(new Set([...prev, ...allowedKeys])),
      );
      setSelectedRowsMap((prev) => {
        const nextMap = { ...prev };
        allowedRows.forEach((row) => {
          const rowId = String(row?.id || "").trim();
          if (!rowId) return;
          nextMap[rowId] = {
            ...(nextMap[rowId] || {}),
            ...row,
          };
        });
        return nextMap;
      });

      showListMessage(
        "success",
        `${allowedKeys.length} رکورد از همه صفحات انتخاب شد.`,
      );
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "انتخاب همه رکوردهای صفحات ناموفق بود."),
      );
    } finally {
      if (typeof closeLoadingMessage === "function") {
        closeLoadingMessage();
      }
      setSelectAllPagesLoading(false);
    }
  }, [
    buildMergedFilters,
    canAccessAssignedRecord,
    columnFilters,
    allowedRoleIds,
    allowedUserIds,
    currentOrgId,
    currentUserId,
    currentUserRoleId,
    conditionFilterFields,
    evaluateViewResidual,
    recordScope,
    refineProvider,
    dataResource,
    resolvedModuleId,
    searchTerm,
    selectAllPagesLoading,
    showListMessage,
    needsClientViewConditions,
    stableSorters,
    viewFiltersState,
  ]);

  const handleBulkDelete = () => {
    if (selectedRowKeys.length === 0) return;
    if (hasLockedSelectedRows) {
      showListMessage(
        "warning",
        "در میان رکوردهای انتخاب‌شده، رکورد قفل‌شده وجود دارد و قابل حذف نیست.",
      );
      return;
    }
    if (isSystemManagedModule && !allowSystemManagedDelete) {
      showListMessage("warning", "رکوردهای سیستمی قابل حذف نیستند.");
      return;
    }
    if (resolvedModuleId && isRecycleBinEnabledModule(resolvedModuleId)) {
      setDeleteModalOpen(true);
      return;
    }
    modal.confirm({
      title: `حذف ${selectedRowKeys.length} رکورد`,
      content: "آیا مطمئن هستید؟",
      okType: "danger",
      okText: "بله، حذف کن",
      cancelText: "خیر",
      onOk: async () => {
        if (!resolvedModuleId) return;
        try {
          await new Promise<void>((resolve, reject) => {
            deleteMany(
              {
                resource: dataResource || resolvedModuleId,
                ids: selectedRowKeys as string[],
                successNotification: false,
                errorNotification: false,
              },
              {
                onSuccess: () => resolve(),
                onError: (error: any) => reject(error),
              },
            );
          });
          setSelectedRowKeys([]);
          showListMessage("success", "رکوردهای انتخاب‌شده حذف شدند.");
          reloadAfterListAction();
        } catch (error: any) {
          showListMessage(
            "error",
            toFaErrorMessage(error, "حذف رکوردها ناموفق بود."),
          );
        }
      },
    });
  };

  const handleBulkRecordLockToggle = useCallback(async () => {
    const recordIds = Array.from(
      new Set(
        selectedRowKeys.map((key) => String(key || "").trim()).filter(Boolean),
      ),
    );
    if (!resolvedModuleId || recordIds.length === 0 || bulkRecordLockSaving)
      return;

    setBulkRecordLockSaving(true);
    try {
      // وضعیت تازه از سرور خوانده می‌شود تا انتخاب بین چند صفحه یا تغییر هم‌زمان، تصمیم نادرست نسازد.
      const latestLocks = await fetchRecordLockMap(
        resolvedModuleId,
        recordIds,
        { forceRefresh: true, throwOnError: true },
      );
      const shouldUnlock = recordIds.every((recordId) =>
        latestLocks.has(recordId),
      );
      if (shouldUnlock && !canUnlockRecords) {
        showListMessage(
          "warning",
          "اجازه باز کردن قفل رکوردهای انتخاب‌شده را ندارید.",
        );
        return;
      }
      if (!shouldUnlock && !canLockRecords) {
        showListMessage(
          "warning",
          "اجازه قفل کردن رکوردهای انتخاب‌شده را ندارید.",
        );
        return;
      }

      await setRecordLocksState({
        moduleId: resolvedModuleId,
        recordIds,
        locked: !shouldUnlock,
      });
      const refreshedLocks = await fetchRecordLockMap(
        resolvedModuleId,
        recordIds,
        { forceRefresh: true, throwOnError: true },
      );
      setRecordLockMap((previous) => {
        const next = new Map(previous);
        recordIds.forEach((recordId) => {
          const state = refreshedLocks.get(recordId);
          if (state) next.set(recordId, state);
          else next.delete(recordId);
        });
        return next;
      });
      showListMessage(
        "success",
        shouldUnlock
          ? "قفل رکوردهای انتخاب‌شده باز شد."
          : "رکوردهای انتخاب‌شده قفل شدند.",
      );
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "تغییر وضعیت قفل رکوردها ناموفق بود."),
      );
    } finally {
      setBulkRecordLockSaving(false);
    }
  }, [
    bulkRecordLockSaving,
    canLockRecords,
    canUnlockRecords,
    resolvedModuleId,
    selectedRowKeys,
    showListMessage,
  ]);

  const handleBulkEditOpen = () => {
    if (hasLockedSelectedRows) {
      showListMessage(
        "warning",
        "در میان رکوردهای انتخاب‌شده، رکورد قفل‌شده وجود دارد و قابل ویرایش نیست.",
      );
      return;
    }
    if (isSystemManagedModule && !allowSystemManagedFullBulkEdit) {
      if (!tagsField) {
        showListMessage("warning", "برای این گزارش فیلد برچسب فعال نیست.");
        return;
      }
      setEditRecordId(null);
      setIsBulkEditMode(true);
      setIsBulkEditOpen(true);
      return;
    }
    const nextState = resolveModuleListBulkEditOpenState(
      selectedRowKeys.map((key) => String(key)),
    );
    if (!nextState.shouldOpen) return;
    setEditRecordId(nextState.editRecordId);
    setIsBulkEditMode(nextState.isBulkEditMode);
    setIsBulkEditOpen(true);
  };

  const fetchSelectedRecords = useCallback(async () => {
    if (!selectedRowKeys.length || !moduleConfig || !resolvedModuleId)
      return [];
    const tableName = moduleConfig.table || resolvedModuleId;
    const ids = Array.from(
      new Set(selectedRowKeys.map((id) => String(id).trim()).filter(Boolean)),
    );
    const rowChunks: any[][] = [];
    for (
      let index = 0;
      index < ids.length;
      index += SELECTED_RECORD_FETCH_CHUNK_SIZE
    ) {
      const idChunk = ids.slice(
        index,
        index + SELECTED_RECORD_FETCH_CHUNK_SIZE,
      );
      const { data, error } = await supabase
        .from(tableName)
        .select("*")
        .in("id", idChunk);
      if (error) throw error;
      rowChunks.push(data || []);
    }
    const rows = rowChunks.flat();

    const orderMap = new Map(ids.map((id, index) => [id, index]));
    return (rows || []).slice().sort((a: any, b: any) => {
      return (
        (orderMap.get(String(a?.id || "")) ?? 0) -
        (orderMap.get(String(b?.id || "")) ?? 0)
      );
    });
  }, [moduleConfig, resolvedModuleId, selectedRowKeys]);

  const handleMergeOpen = useCallback(async () => {
    if (!selectedRowKeys.length || !moduleConfig || !resolvedModuleId) return;
    if (isSystemManagedModule) {
      showListMessage("warning", "رکوردهای سیستمی قابل ادغام نیستند.");
      return;
    }
    if (!canEditModule) {
      showListMessage("warning", "برای ادغام رکوردها دسترسی ویرایش لازم است.");
      return;
    }
    if (selectedRowKeys.length < 2) {
      showListMessage("warning", "برای ادغام حداقل دو رکورد انتخاب کنید.");
      return;
    }

    setIsMergeModalOpen(true);
    setMergeLoading(true);
    try {
      const rows = await fetchSelectedRecords();
      if (rows.length < 2) {
        showListMessage("warning", "حداقل دو رکورد معتبر برای ادغام پیدا نشد.");
        setIsMergeModalOpen(false);
        return;
      }
      setMergeRecords(rows);
    } catch (error: any) {
      setIsMergeModalOpen(false);
      showListMessage(
        "error",
        toFaErrorMessage(error, "آماده‌سازی ادغام ناموفق بود."),
      );
    } finally {
      setMergeLoading(false);
    }
  }, [
    canEditModule,
    fetchSelectedRecords,
    isSystemManagedModule,
    moduleConfig,
    resolvedModuleId,
    selectedRowKeys.length,
    showListMessage,
  ]);

  const handleMergeConfirm = useCallback(
    async (
      payload: Record<string, any>,
      meta: { survivorId: string; duplicateIds: string[] },
    ) => {
      if (
        !moduleConfig?.table ||
        !resolvedModuleId ||
        !meta.survivorId ||
        meta.duplicateIds.length === 0
      )
        return;
      setMergeSubmitting(true);
      const hide = showListMessage("loading", "در حال ادغام رکوردها...", 0);
      try {
        const relationReferences =
          findModuleRelationReferences(resolvedModuleId);
        const { error: relationError } = await supabase.rpc(
          "merge_module_record_references",
          {
            p_module_id: resolvedModuleId,
            p_survivor_id: meta.survivorId,
            p_duplicate_ids: meta.duplicateIds,
            p_relation_fields: relationReferences,
          },
        );
        if (relationError) throw relationError;

        const { error: mergeActivityError } = await supabase.rpc(
          "log_module_record_merge",
          {
            p_module_id: resolvedModuleId,
            p_survivor_id: meta.survivorId,
            p_duplicate_ids: meta.duplicateIds,
          },
        );
        if (mergeActivityError) throw mergeActivityError;

        const { error: updateError } = await supabase
          .from(moduleConfig.table)
          .update(payload)
          .eq("id", meta.survivorId);
        if (updateError) throw updateError;

        if (isRecycleBinEnabledModule(resolvedModuleId)) {
          await moveModuleRecordsToRecycleBin(
            resolvedModuleId,
            meta.duplicateIds,
          );
        } else {
          await new Promise<void>((resolve, reject) => {
            deleteMany(
              {
                resource: dataResource || resolvedModuleId,
                ids: meta.duplicateIds,
                successNotification: false,
                errorNotification: false,
              },
              {
                onSuccess: () => resolve(),
                onError: (error: any) => reject(error),
              },
            );
          });
        }

        showListMessage("success", "رکوردهای انتخاب‌شده ادغام شدند.");
        setIsMergeModalOpen(false);
        setMergeRecords([]);
        setSelectedRowKeys([]);
        setSelectedRowsMap({});
        reloadAfterListAction();
      } catch (error: any) {
        showListMessage(
          "error",
          toFaErrorMessage(error, "ادغام رکوردها ناموفق بود."),
        );
      } finally {
        hide?.();
        setMergeSubmitting(false);
      }
    },
    [
      dataResource,
      deleteMany,
      moduleConfig?.table,
      resolvedModuleId,
      showListMessage,
      tableQueryResult,
    ],
  );

  const handleBulkSmsOpen = useCallback(async () => {
    if (!canBulkSendSms) return;
    if (!selectedRowKeys.length) {
      showListMessage("warning", "ابتدا حداقل یک رکورد انتخاب کنید.");
      return;
    }
    try {
      const rows = await fetchSelectedRecords();
      if (!rows.length) {
        showListMessage("warning", "رکوردی برای ارسال پیامک پیدا نشد.");
        return;
      }

      const recipientSet = new Set<string>();
      rows.forEach((row: any) => {
        const candidates = getRecordPhoneCandidates(resolvedModuleId, row);
        candidates.forEach((phone) => {
          const normalized = formatIranMobileForInput(phone);
          if (/^09\d{9}$/.test(String(normalized || ""))) {
            recipientSet.add(normalized);
          }
        });
      });

      const recipients = Array.from(recipientSet);
      if (!recipients.length) {
        showListMessage(
          "warning",
          "در رکوردهای انتخاب‌شده شماره موبایل معتبر پیدا نشد.",
        );
        return;
      }
      setBulkSmsRecipients(recipients);
      setBulkSmsSourceRecords(rows);
      setBulkSmsSourceRecord(rows[0] || null);
      setIsBulkSmsComposerOpen(true);
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "ارسال پیامک گروهی ناموفق بود."),
      );
    }
  }, [
    canBulkSendSms,
    fetchSelectedRecords,
    resolvedModuleId,
    selectedRowKeys.length,
    showListMessage,
  ]);

  const bulkBuildModule = useMemo(() => {
    if (!bulkBuildTarget) return null;
    if (bulkBuildTarget === "product_bundles") {
      return toHeaderOnlyModule(MODULES.product_bundles, "products");
    }
    if (bulkBuildTarget === "price_lists") {
      return toHeaderOnlyModule(MODULES.price_lists, "items");
    }
    return null;
  }, [bulkBuildTarget]);

  const handleBuildRecordFromSelection = useCallback(
    async (values: any) => {
      if (!bulkBuildTarget || !bulkBuildSourceModule) return;
      const selectedRecords = await fetchSelectedRecords();
      if (!selectedRecords.length) {
        throw new Error("هیچ موردی برای ساخت رکورد انتخاب نشده است.");
      }

      const authUser = await getCachedAuthUser(supabase);
      const authUserId = authUser?.id || null;
      const payload =
        bulkBuildTarget === "product_bundles"
          ? {
              ...values,
              products: buildPackageItemsFromRecords(
                selectedRecords,
                bulkBuildSourceModule,
              ),
            }
          : {
              ...values,
              items: buildPriceListItemsFromRecords(
                selectedRecords,
                bulkBuildSourceModule,
              ),
            };
      const auditedPayload = authUserId
        ? {
            ...payload,
            created_by: payload.created_by ?? authUserId,
            updated_by: payload.updated_by ?? authUserId,
          }
        : payload;

      const targetTable =
        bulkBuildTarget === "product_bundles"
          ? "product_bundles"
          : "price_lists";
      let insertResult = await supabase
        .from(targetTable)
        .insert(auditedPayload)
        .select("id")
        .single();
      const errorText = String(
        insertResult.error?.message || insertResult.error?.details || "",
      ).toLowerCase();
      if (
        insertResult.error &&
        (errorText.includes("created_by") || errorText.includes("updated_by"))
      ) {
        insertResult = await supabase
          .from(targetTable)
          .insert(payload)
          .select("id")
          .single();
      }
      if (insertResult.error) {
        throw insertResult.error;
      }

      if (bulkBuildTarget === "price_lists") {
        await syncDefaultPriceListItemsToProducts(supabase, {
          status: payload?.status ?? "active",
          active: payload?.active,
          items: payload?.items,
        });
      }

      setBulkBuildTarget(null);
      setSelectedRowKeys([]);
      setSelectedRowsMap({});
      reloadAfterListAction();
    },
    [
      bulkBuildSourceModule,
      bulkBuildTarget,
      fetchSelectedRecords,
      tableQueryResult,
    ],
  );

  const handleExportExcel = useCallback(async () => {
    if (!selectedRowKeys.length || !moduleConfig) return;
    const hide = showListMessage("loading", "در حال آماده‌سازی خروجی...", 0);
    try {
      const recordsToExport = await fetchSelectedRecords();
      if (recordsToExport.length === 0) {
        showListMessage("warning", "رکوردی برای خروجی یافت نشد.");
        return;
      }

      const { buildListPrintableFields, formatListCellValue } =
        await import("../utils/listPrintExport");
      const XLSX = await import("xlsx");
      const exportFields = buildListPrintableFields(
        moduleConfig,
        canViewField,
        visibleColumns,
        dynamicOptions,
      );
      const currencyLabel = readCurrencyConfig().label || "";
      const sheet = XLSX.utils.aoa_to_sheet([
        exportFields.map((field) => field.label),
        ...recordsToExport.map((row: any) =>
          exportFields.map((field) =>
            formatListCellValue(
              field,
              row,
              relationOptions,
              currencyLabel,
              "fa",
            ),
          ),
        ),
      ]);
      sheet["!views"] = [{ rightToLeft: true }];
      sheet["!cols"] = exportFields.map((field) => ({
        wch: Math.min(48, Math.max(14, String(field.label || "").length + 4)),
      }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, "گزارش");
      XLSX.writeFile(workbook, `${resolvedModuleId}_export_${Date.now()}.xlsx`);
      showListMessage("success", "خروجی آماده شد.");
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "خروجی گرفتن ناموفق بود."),
      );
    } finally {
      hide();
    }
  }, [
    canViewField,
    dynamicOptions,
    fetchSelectedRecords,
    moduleConfig,
    relationOptions,
    resolvedModuleId,
    selectedRowKeys.length,
    showListMessage,
    visibleColumns,
  ]);

  const handleExportPrint = useCallback(async () => {
    if (!selectedRowKeys.length) return;
    const hide = showListMessage(
      "loading",
      "در حال آماده‌سازی پیش‌نمایش چاپ...",
      0,
    );
    try {
      const recordsToPrint = await fetchSelectedRecords();
      if (recordsToPrint.length === 0) {
        showListMessage("warning", "رکوردی برای چاپ یافت نشد.");
        return;
      }
      setListPrintRows(recordsToPrint);
      setIsListPrintModalOpen(true);
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "آماده‌سازی چاپ ناموفق بود."),
      );
    } finally {
      hide();
    }
  }, [fetchSelectedRecords, selectedRowKeys.length, showListMessage]);

  const handleBulkCopy = () => {
    if (!selectedRowKeys.length || !resolvedModuleId || !moduleConfig) return;
    modal.confirm({
      title: `کپی ${selectedRowKeys.length} رکورد`,
      content: "از رکوردهای انتخاب‌شده نسخه کپی ساخته شود؟",
      okText: "بله، کپی کن",
      cancelText: "انصراف",
      onOk: async () => {
        const tableName = moduleConfig.table || resolvedModuleId;
        const ids = selectedRowKeys.map((id) => String(id));
        const hide = showListMessage("loading", "در حال کپی رکوردها...", 0);
        try {
          const { data: sourceRows, error: sourceError } = await supabase
            .from(tableName)
            .select("*")
            .in("id", ids);
          if (sourceError) throw sourceError;
          const records = sourceRows || [];
          if (!records.length) {
            showListMessage("warning", "رکوردی برای کپی یافت نشد.");
            return;
          }
          const nameField = detectCopyNameField(moduleConfig);
          if (
            resolvedModuleId === "production_orders" ||
            resolvedModuleId === "process_templates" ||
            resolvedModuleId === "web_forms"
          ) {
            let copiedCount = 0;
            for (let idx = 0; idx < records.length; idx += 1) {
              const record = records[idx];
              const payload = buildCopyPayload(record, {
                nameField,
                copyIndex: idx,
                moduleId: resolvedModuleId,
              });
              const { data: inserted, error: insertError } = await supabase
                .from(tableName)
                .insert(payload)
                .select("id")
                .single();
              if (insertError) throw insertError;
              if (inserted?.id) {
                if (resolvedModuleId === "production_orders") {
                  await copyProductionOrderRelations(
                    supabase,
                    String(record.id),
                    String(inserted.id),
                  );
                } else if (resolvedModuleId === "process_templates") {
                  await copyProcessTemplateStagesRelations(
                    supabase,
                    String(record.id),
                    String(inserted.id),
                  );
                } else {
                  await copyWebFormFieldsRelations(
                    supabase,
                    String(record.id),
                    String(inserted.id),
                  );
                }
              }
              copiedCount += 1;
            }
            showListMessage("success", `${copiedCount} رکورد کپی شد.`);
          } else {
            const payloads = records.map((record: any, idx: number) =>
              buildCopyPayload(record, {
                nameField,
                copyIndex: idx,
                moduleId: resolvedModuleId,
              }),
            );
            const { error: insertError } = await supabase
              .from(tableName)
              .insert(payloads);
            if (insertError) throw insertError;
            showListMessage("success", `${payloads.length} رکورد کپی شد.`);
          }
          setSelectedRowKeys([]);
          reloadAfterListAction();
        } catch (err: any) {
          showListMessage(
            "error",
            toFaErrorMessage(err, "کپی رکوردها ناموفق بود."),
          );
        } finally {
          hide();
        }
      },
    });
  };
  void handleBulkCopy;

  const handleCopyViaCreateForm = () => {
    if (!selectedRowKeys.length || !resolvedModuleId || !moduleConfig) return;
    if (isSystemManagedModule) {
      showListMessage("warning", "رکوردهای سیستمی قابل کپی نیستند.");
      return;
    }
    if (selectedRowKeys.length > 1) {
      showListMessage(
        "warning",
        "برای کپی از طریق فرم، فقط یک رکورد را انتخاب کنید.",
      );
      return;
    }
    modal.confirm({
      title: "کپی رکورد",
      content: "فرم ایجاد رکورد جدید با مقادیر کپی‌شده باز شود؟",
      okText: "بله، فرم را باز کن",
      cancelText: "انصراف",
      onOk: async () => {
        const tableName = moduleConfig.table || resolvedModuleId;
        const selectedId = String(selectedRowKeys[0]);
        const hide = showListMessage("loading", "در حال آماده‌سازی کپی...", 0);
        try {
          const { data: record, error: sourceError } = await supabase
            .from(tableName)
            .select("*")
            .eq("id", selectedId)
            .maybeSingle();
          if (sourceError) throw sourceError;
          if (!record) {
            showListMessage("warning", "رکوردی برای کپی یافت نشد.");
            return;
          }
          const nameField = detectCopyNameField(moduleConfig);
          const payload = buildCopyPayload(record, {
            nameField,
            moduleId: resolvedModuleId,
          });
          writeModuleOptionSnapshot(resolvedModuleId, {
            dynamicOptions,
            relationOptions,
            allUsers,
            allRoles,
          });
          setSelectedRowKeys([]);
          navigate(`/${resolvedModuleId}/create`, {
            state: {
              initialValues: payload,
              copySource: {
                sourceRecordId: String(record.id),
                copyRelations:
                  resolvedModuleId === "production_orders" ||
                  resolvedModuleId === "process_templates",
              },
            },
          });
          showListMessage("success", "فرم ایجاد با اطلاعات کپی‌شده باز شد.");
        } catch (err: any) {
          showListMessage(
            "error",
            toFaErrorMessage(err, "آماده‌سازی کپی ناموفق بود."),
          );
        } finally {
          hide();
        }
      },
    });
  };
  void handleCopyViaCreateForm;

  const handleCreateGroupOrderFromSelection = () => {
    if (resolvedModuleId !== "production_orders") return;
    if (!selectedRowKeys.length) return;
    if (!allSelectedPendingInProductionOrders) {
      showListMessage(
        "error",
        "برای ایجاد سفارش گروهی، همه سفارش‌های انتخاب‌شده باید در وضعیت «در انتظار» باشند.",
      );
      return;
    }
    const selectedIds = selectedRowKeys.map((item) => String(item));
    navigate("/production_group_orders/create", {
      state: { selectedOrderIds: selectedIds },
    });
  };

  const handleBulkSave = async (
    values: any,
    meta?: { selectedTags?: any[] },
  ) => {
    const changes: any = {};
    Object.keys(values).forEach((key) => {
      const currentValue = values[key];
      const isEmptyArray =
        Array.isArray(currentValue) && currentValue.length === 0;
      const isEmptyObject =
        currentValue &&
        typeof currentValue === "object" &&
        !Array.isArray(currentValue) &&
        Object.keys(currentValue).length === 0;
      if (
        currentValue !== undefined &&
        currentValue !== null &&
        currentValue !== "" &&
        !isEmptyArray &&
        !isEmptyObject
      ) {
        changes[key] = values[key];
      }
    });
    const selectedTags = Array.isArray(meta?.selectedTags)
      ? meta.selectedTags.filter(Boolean)
      : [];
    const hasTagChanges = selectedTags.length > 0;
    if (
      isSystemManagedModule &&
      Object.keys(changes).length > 0 &&
      !hasTagChanges
    ) {
      showListMessage(
        "warning",
        "برای گزارش‌های سیستمی فقط برچسب‌ها قابل ویرایش هستند.",
      );
      return;
    }
    if (Object.keys(changes).length === 0 && !hasTagChanges) return;
    if (!moduleConfig?.table) return;
    const normalizedChanges =
      Object.keys(changes).length > 0 && resolvedModuleId === "tasks"
        ? attachTaskCompletionIfNeeded(changes)
        : changes;
    const shouldUpdateRecordPayload =
      Object.keys(normalizedChanges).length > 0 && !isSystemManagedModule;
    const selectedIds = selectedRowKeys.map((id) => String(id)).filter(Boolean);
    if (!selectedIds.length) return;
    if (
      selectedIds.some((selectedId) =>
        isRecordIdLocked(selectedId, selectedRowsMap[selectedId]),
      )
    ) {
      showListMessage(
        "warning",
        "در میان رکوردهای انتخاب‌شده، رکورد قفل‌شده وجود دارد و قابل بروزرسانی نیست.",
      );
      return;
    }

    const hide = showListMessage(
      "loading",
      "در حال بروزرسانی موارد انتخاب‌شده...",
      0,
    );
    try {
      for (const id of selectedIds) {
        if (shouldUpdateRecordPayload) {
          const { error } = await supabase
            .from(moduleConfig.table)
            .update(normalizedChanges)
            .eq("id", id);
          if (error) throw error;
        }

        if (hasTagChanges && resolvedModuleId) {
          await syncRecordTags(supabase, resolvedModuleId, id, selectedTags);
        }
      }

      showListMessage("success", "رکوردهای انتخاب‌شده بروزرسانی شدند.");
      setIsBulkEditOpen(false);
      setSelectedRowKeys([]);
      setSelectedRowsMap({});
      // Only the edited records are re-read and swapped in place.
      refreshRecordsInPlace(selectedIds);
    } catch (error: any) {
      showListMessage(
        "error",
        toFaErrorMessage(error, "بروزرسانی رکورد ناموفق بود."),
      );
    } finally {
      hide?.();
    }
  };

  const handleKanbanRecordMove = useCallback(
    async (record: any, targetColumnKey: string) => {
      if (!moduleConfig?.table || !kanbanGroupBy) return;
      const groupField = moduleConfig.fields.find(
        (field) => field.key === kanbanGroupBy,
      );
      if (!groupField) return;

      if (
        !canEditModule ||
        groupField.readonly ||
        (canViewField ? canViewField(kanbanGroupBy) === false : false)
      ) {
        showListMessage("warning", "شما دسترسی ویرایش این کارت را ندارید.");
        return;
      }
      if (isRecordIdLocked(String(record?.id || ""), record)) {
        showListMessage("warning", "این کارت قفل شده و قابل جابجایی نیست.");
        return;
      }

      const targetOption = kanbanColumnOptions.find(
        (option) => String(option?.value ?? "") === String(targetColumnKey),
      );
      const nextValue = targetOption?.value ?? targetColumnKey;
      if (String(record?.[kanbanGroupBy] ?? "") === String(nextValue ?? ""))
        return;

      const changes = { [kanbanGroupBy]: nextValue };
      const normalizedChanges =
        resolvedModuleId === "tasks"
          ? attachTaskCompletionIfNeeded(changes)
          : changes;
      const hide = showListMessage("loading", "در حال جابجایی کارت...", 0);
      const sourceColumnKey = String(record?.[kanbanGroupBy] ?? "");
      const movedRecord = { ...record, ...normalizedChanges };
      const movedRecordId = String(record?.id || '');
      setKanbanSettlingRecordId(movedRecordId || null);
      window.setTimeout(() => setKanbanSettlingRecordId((current) => current === movedRecordId ? null : current), 520);

      // The move is optimistic: the user sees the card land immediately and we
      // only reload the small affected columns if persistence fails.
      setKanbanColumns((previous) => {
        if (!previous[sourceColumnKey] || !previous[targetColumnKey]) {
          return previous;
        }
        const source = previous[sourceColumnKey];
        const target = previous[targetColumnKey];
        const sourceRows = source.rows.filter(
          (row: any) => String(row?.id || "") !== String(record?.id || ""),
        );
        const targetRows = [
          movedRecord,
          ...target.rows.filter(
            (row: any) => String(row?.id || "") !== String(record?.id || ""),
          ),
        ];
        return {
          ...previous,
          [sourceColumnKey]: {
            ...source,
            rows: sourceRows,
            total: Math.max(0, Number(source.total || 0) - 1),
          },
          [targetColumnKey]: {
            ...target,
            rows: targetRows,
            total: Number(target.total || 0) + 1,
          },
        };
      });

      try {
        const { error } = await supabase
          .from(moduleConfig.table)
          .update(normalizedChanges)
          .eq("id", record.id);
        if (error) throw error;

        showListMessage("success", "کارت جابجا شد.");
      } catch (error: any) {
        setKanbanRefreshSeed((seed) => seed + 1);
        showListMessage(
          "error",
          toFaErrorMessage(error, "جابجایی کارت ناموفق بود."),
        );
      } finally {
        hide?.();
      }
    },
    [
      canEditModule,
      canViewField,
      isRecordIdLocked,
      kanbanGroupBy,
      moduleConfig,
      kanbanColumnOptions,
      resolvedModuleId,
      showListMessage,
    ],
  );

  // Inline actions on a Kanban card (task buttons, status strip) patch the
  // board in place; the card moves to its new column if the group changed.
  const handleKanbanCardPatched = useCallback(
    (record: any) => {
      const recordId = String(record?.id || "").trim();
      if (!recordId || !kanbanGroupBy) return;
      setKanbanColumns((previous) =>
        applyLiveRowChangesToKanbanColumns(
          previous,
          [{ id: recordId, row: record, action: "update" }],
          kanbanGroupBy,
        ),
      );
    },
    [kanbanGroupBy],
  );

  // Status changes with inventory/accounting side effects keep going through
  // the record page, which runs those side effects.
  const kanbanInlineStatusAllowed =
    !!resolvedModuleId &&
    !["invoices", "purchase_invoices", "stock_transfers", "production_orders"].includes(resolvedModuleId);

  const kanbanStatusChange = useMemo<RenderCardStatusChange | undefined>(() => {
    if (!kanbanInlineStatusAllowed || !canEditModule || !moduleConfig?.table) return undefined;
    return {
      canChange: (record, fieldKey, value, option) => {
        const field = moduleConfig.fields.find((item) => item.key === fieldKey);
        if (!field || field.readonly) return false;
        if (canViewField(fieldKey) === false) return false;
        if (isRecordIdLocked(String(record?.id || ""), record)) return false;
        if (resolvedModuleId === "customers" && option?.manual_assign_allowed === false) return false;
        return canWriteFieldValue(modulePermissions, fieldKey, value, false);
      },
      onChange: async (record, fieldKey, value) => {
        const recordId = String(record?.id || "").trim();
        if (!recordId) return;
        const field = moduleConfig.fields.find((item) => item.key === fieldKey);
        const previousValue = record?.[fieldKey];
        const changes = { [fieldKey]: value };
        handleKanbanCardPatched({ ...record, ...changes });
        try {
          const { data: saved, error } = await supabase
            .from(moduleConfig.table)
            .update(changes)
            .eq("id", recordId)
            .select("id")
            .maybeSingle();
          if (error) throw error;
          if (!saved) throw new Error("رکورد پیدا نشد یا اجازهٔ ویرایش آن را ندارید.");
          showListMessage("success", "وضعیت تغییر کرد.");
          void insertRecordActivity({
            supabase,
            moduleId: resolvedModuleId,
            recordId,
            action: "update",
            fieldName: fieldKey,
            fieldLabel: field ? getFieldLabelFa(field, { moduleId: resolvedModuleId }) : null,
            oldValue: previousValue,
            newValue: value,
            userId: currentUserId,
            recordTitle: getRecordTitle(record, moduleConfig) || null,
          }).catch(() => undefined);
        } catch (error: any) {
          handleKanbanCardPatched({ ...record, [fieldKey]: previousValue });
          showListMessage("error", toFaErrorMessage(error, "تغییر وضعیت ناموفق بود."));
        }
      },
    };
  }, [
    canEditModule,
    canViewField,
    currentUserId,
    handleKanbanCardPatched,
    isRecordIdLocked,
    kanbanInlineStatusAllowed,
    moduleConfig,
    modulePermissions,
    resolvedModuleId,
    showListMessage,
  ]);

  const handleKanbanLoadMore = useCallback(
    async (columnKey: string) => {
      const column = kanbanColumns[columnKey];
      if (!column || column.loading || column.rows.length >= column.total) return;
      const option = kanbanColumnOptions.find(
        (item: any) => String(item?.value ?? "") === columnKey,
      );
      if (!option) return;

      const serverFilters = buildMergedFilters(
        viewFiltersState,
        searchTerm,
        columnFilters,
      );
      setKanbanColumns((previous) => ({
        ...previous,
        [columnKey]: { ...previous[columnKey], loading: true },
      }));
      try {
        const nextPage = Math.floor(column.rows.length / getDefaultKanbanPageSize()) + 1;
        const response = await fetchKanbanColumnPage(
          option.value,
          serverFilters,
          nextPage,
        );
        setKanbanColumns((previous) => {
          const current = previous[columnKey];
          if (!current) return previous;
          const existingIds = new Set(
            current.rows.map((row: any) => String(row?.id || "")),
          );
          return {
            ...previous,
            [columnKey]: {
              rows: [
                ...current.rows,
                ...response.rows.filter(
                  (row: any) => !existingIds.has(String(row?.id || "")),
                ),
              ],
              total: response.total || current.total,
              loading: false,
            },
          };
        });
      } catch (error) {
        console.error("Error while loading more Kanban cards:", error);
        setKanbanColumns((previous) => ({
          ...previous,
          [columnKey]: previous[columnKey]
            ? { ...previous[columnKey], loading: false }
            : previous[columnKey],
        }));
      }
    },
    [
      columnFilters,
      fetchKanbanColumnPage,
      kanbanColumns,
      kanbanColumnOptions,
      kanbanGroupBy,
      moduleConfig,
      searchTerm,
      viewFiltersState,
    ],
  );

  const kanbanSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );
  const handleKanbanDragStart = useCallback((event: DragStartEvent) => {
    const item = event.active.data.current?.item;
    setKanbanDragItem(item || null);
    setKanbanDragOverColumn(
      String(event.active.data.current?.sourceColumnKey || "") || null,
    );
  }, []);
  const handleKanbanDragOver = useCallback((event: DragOverEvent) => {
    const columnKey = String(event.over?.data.current?.columnKey || "");
    setKanbanDragOverColumn(columnKey || null);
  }, []);
  const handleKanbanDragEnd = useCallback(
    (event: DragEndEvent) => {
      const record = event.active.data.current?.item;
      const sourceColumnKey = String(
        event.active.data.current?.sourceColumnKey || "",
      );
      const targetColumnKey = String(event.over?.data.current?.columnKey || "");
      setKanbanDragItem(null);
      setKanbanDragOverColumn(null);
      if (!record || !targetColumnKey || sourceColumnKey === targetColumnKey) return;
      void handleKanbanRecordMove(record, targetColumnKey);
    },
    [handleKanbanRecordMove],
  );
  const handleKanbanDragCancel = useCallback(() => {
    setKanbanDragItem(null);
    setKanbanDragOverColumn(null);
  }, []);

  const handleExport = handleExportExcel;

  const exportMenuItems: MenuProps["items"] = useMemo(() => {
    if (!selectedRowKeys.length) return [];
    return [
      {
        key: "excel_export",
        icon: <FileExcelOutlined />,
        label: "خروجی اکسل",
        onClick: () => {
          void handleExportExcel();
        },
      },
      {
        key: "print_export",
        icon: <FilePdfOutlined />,
        label: "پرینت / PDF",
        onClick: () => {
          void handleExportPrint();
        },
      },
      ...(isOnlineCatalogModule(resolvedModuleId) && canEditModule
        ? [
            {
              key: "online_catalog_export",
              icon: <EnvironmentOutlined />,
              label: "کاتالوگ آنلاین",
              onClick: () => setIsOnlineCatalogManagerOpen(true),
            },
          ]
        : []),
    ];
  }, [
    canEditModule,
    handleExportExcel,
    handleExportPrint,
    resolvedModuleId,
    selectedRowKeys.length,
  ]);

  const moduleActionItems: MenuProps["items"] = useMemo(() => {
    const items: MenuProps["items"] = [];

    if (!isSystemManagedModule && canOpenGoals) {
      items.push({ key: "goals", label: "هدف‌گذاری" });
    }
    if ((!isSystemManagedModule || resolvedModuleId === 'saas_orgs' || resolvedModuleId === 'saas_demo_requests') && canOpenWorkflows) {
      items.push({ key: "workflows", label: "گردش کارها" });
    }
    if (!isSystemManagedModule && canEditModule) {
      items.push({
        key: "excel_import",
        icon: <FileExcelOutlined />,
        label: "وارد کردن از اکسل",
      });
    }
    if (
      !isSystemManagedModule &&
      canEditModule &&
      resolvedModuleId === "products"
    ) {
      items.push({
        key: "bulk_create",
        icon: <PlusOutlined />,
        label: "افزودن گروهی",
      });
    }
    if (resolvedModuleId === "production_orders") {
      items.push({ key: "group_orders", label: "سفارشات گروهی" });
    }
    if (
      resolvedModuleId === "reservations" &&
      canEditModule &&
      fieldPermissions.__action_reservation_settings !== false
    ) {
      items.push({
        key: "reservation_settings",
        icon: <SettingOutlined />,
        label: "تنظیمات رزرواسیون",
      });
    }
    if (
      resolvedModuleId === "invoices" &&
      retailSalesInvoiceEnabled &&
      canEditModule &&
      fieldPermissions.__action_retail_invoice_settings !== false
    ) {
      items.push({
        key: "retail_invoice_settings",
        icon: <SettingOutlined />,
        label: "تنظیمات فاکتور فروشگاهی",
      });
    }

    if (isWebFormTargetModule(resolvedModuleId)) {
      items.push({ key: "web_forms", label: "وب فرم‌ها" });
    }
    if (isOnlineCatalogModule(resolvedModuleId) && canEditModule) {
      items.push({
        key: "online_catalogs",
        icon: <EnvironmentOutlined />,
        label: "کاتالوگ‌های آنلاین",
      });
    }
    if (
      !isSystemManagedModule &&
      canEditModule &&
      (resolvedModuleId === "products" ||
        resolvedModuleId === "customers" ||
        resolvedModuleId === "invoices")
    ) {
      items.push({
        key: "woo_sync",
        icon: <ShopOutlined />,
        label: "همگام‌سازی ووکامرس",
      });
    }
    if (canOpenModuleSettings && items.length > 0) {
      items.push({ type: "divider" });
    }

    if (canOpenModuleSettings) {
      items.push({
        key: "module_settings",
        icon: <SettingOutlined />,
        label: `تنظیمات «${getModuleTitleFa(moduleConfig)}»`,
      });
    }

    return items;
  }, [
    canEditModule,
    canOpenGoals,
    canOpenModuleSettings,
    canOpenWorkflows,
    fieldPermissions,
    isSystemManagedModule,
    resolvedModuleId,
    moduleConfig,
    retailSalesInvoiceEnabled,
  ]);
  const hasModuleActionItems =
    Array.isArray(moduleActionItems) && moduleActionItems.length > 0;

  const handleModuleActionClick: MenuProps["onClick"] = ({ key }) => {
    if (key === "goals") {
      setIsGoalsModalOpen(true);
      return;
    }
    if (key === "workflows") {
      setIsWorkflowsModalOpen(true);
      return;
    }
    if (key === "excel_import") {
      setIsExcelImportModalOpen(true);
      return;
    }
    if (key === "bulk_create") {
      setIsBulkProductsModalOpen(true);
      return;
    }
    if (key === "group_orders") {
      navigate("/production_group_orders");
      return;
    }
    if (key === "reservation_settings") {
      navigate("/settings?tab=reservation_settings");
      return;
    }
    if (key === "retail_invoice_settings") {
      setIsRetailInvoiceSettingsOpen(true);
      return;
    }
    if (key === "web_forms") {
      navigate(`/web_forms?targetModule=${resolvedModuleId}`);
      return;
    }
    if (key === "online_catalogs") {
      setIsOnlineCatalogManagerOpen(true);
      return;
    }
    if (key === "woo_sync") {
      setIsWooSyncModalOpen(true);
      return;
    }
    if (key === "module_settings") {
      if (!canOpenModuleSettings) {
        showListMessage("error", "دسترسی به تنظیمات این ماژول را ندارید.");
        return;
      }
      navigate(`/settings?tab=module_settings&moduleId=${resolvedModuleId}`);
    }
  };

  if (!resolvedModuleId || !moduleConfig) return null;
  if (!canViewModule && !loading && accessibleData.length === 0) {
    return (
      <div className="p-6">
        <Empty description="دسترسی مشاهده برای این ماژول ندارید" />
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? "module-list-page module-list-page--embedded box-border p-1 md:p-2 w-full mx-auto flex flex-col"
          : "module-list-page box-border p-2.5 md:p-3 w-full mx-auto pb-20 md:pb-3 h-full min-h-0 flex flex-col overflow-hidden"
      }
    >
      <div className="module-list-heading flex flex-col mb-1 shrink-0">
        {/* ردیف ۱: عنوان + شمارنده + دکمه افزودن */}
        <div className="module-list-main-header">
          <ModuleListSearchControl key={`${currentOrgId}:${resolvedModuleId}`} moduleTitle={getModuleTitleFa(moduleConfig)}
            searchTerm={searchTerm} onSearchChange={setSearchTerm} onAiSubmit={(question) => openListAiDrawer(question)}>
            <h1 className="text-lg md:text-xl font-black text-gray-800 dark:text-white m-0 flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-leather-50 text-leather-600 dark:bg-leather-900/30 dark:text-leather-300">
                {renderModuleIcon(moduleConfig, { className: "text-lg" })}
              </span>
              <span className="truncate">{getModuleTitleFa(moduleConfig)}</span>
            </h1>
            <Badge
              overflowCount={999}
              count={
                <span className="inline-flex min-w-[2rem] items-center justify-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600 shadow-none font-['Peyda'] persian-number">
                  {toPersianNumber(totalFilteredRecordCount)}
                </span>
              }
              style={{ backgroundColor: "transparent", boxShadow: "none" }}
              className="module-list-header-count"
            />
          </ModuleListSearchControl>

          {selectedRowKeys.length > 0 ||
          (isMobileViewport && canShowGoalCards && !isSystemManagedModule) ? (
            <div style={isMobileViewport && selectedRowKeys.length === 0 && !hasMobileGoalCard ? { display: "none" } : undefined} className="order-last basis-full pt-0 min-w-0 md:order-none md:mt-0 md:basis-auto md:pt-0 md:flex md:flex-[0_1_420px] md:items-center md:justify-start md:self-center xl:flex-[0_1_460px]">
              <div
                ref={
                  canShowGoalCards && selectedRowKeys.length === 0
                    ? utilitySlotRef
                    : undefined
                }
                className="w-full min-h-[30px]"
                style={
                  selectedRowKeys.length > 0 && utilitySlotHeight
                    ? { minHeight: `${utilitySlotHeight}px` }
                    : undefined
                }
              >
                {selectedRowKeys.length > 0 ? (
                  <BulkActionsBar
                    placement="inline"
                    selectedCount={selectedRowKeys.length}
                    onClear={() => {
                      setSelectedRowKeys([]);
                      setSelectedRowsMap({});
                    }}
                    onSelectAllPages={
                      visibleSelectableRowKeys.length > 0
                        ? handleSelectAllAcrossPages
                        : undefined
                    }
                    selectAllPagesLabel={
                      totalFilteredRecordCount > 0
                        ? `انتخاب همه ${toPersianNumber(totalFilteredRecordCount)} رکورد`
                        : "انتخاب همه رکوردها"
                    }
                    selectAllPagesLoading={selectAllPagesLoading}
                    selectAllPagesDisabled={selectAllPagesLoading}
                    onQuickEdit={canUseQuickEdit && !quickEditActive ? () => setQuickEditModeScope(quickEditScope) : undefined}
                    onEdit={
                      selectedRowKeys.length &&
                      canEditModule &&
                      (!isSystemManagedModule ||
                        !!tagsField ||
                        allowSystemManagedFullBulkEdit)
                        ? handleBulkEditOpen
                        : undefined
                    }
                    onCopy={
                      selectedRowKeys.length &&
                      canEditModule &&
                      !isSystemManagedModule
                        ? handleBulkCopy
                        : undefined
                    }
                    onDelete={
                      selectedRowKeys.length &&
                      canDeleteModule &&
                      (!isSystemManagedModule || allowSystemManagedDelete)
                        ? handleBulkDelete
                        : undefined
                    }
                    onExport={selectedRowKeys.length ? handleExport : undefined}
                    exportMenuItems={
                      selectedRowKeys.length ? exportMenuItems : undefined
                    }
                    extraActions={[
                      ...(selectedRowKeys.length > 0 &&
                      (allSelectedRowsLocked
                        ? canUnlockRecords
                        : canLockRecords)
                        ? [
                            {
                              key: "toggle_record_locks",
                              icon: allSelectedRowsLocked ? (
                                <UnlockOutlined />
                              ) : (
                                <LockOutlined />
                              ),
                              tooltip: allSelectedRowsLocked
                                ? "باز کردن قفل انتخاب‌ها"
                                : "قفل کردن انتخاب‌ها",
                              onClick: handleBulkRecordLockToggle,
                              disabled:
                                bulkRecordLockSaving || recordLockMapLoading,
                            },
                          ]
                        : []),
                      ...(selectedRowKeys.length > 1 &&
                      canEditModule &&
                      !isSystemManagedModule
                        ? [
                            {
                              key: "merge_records",
                              icon: <BranchesOutlined />,
                              tooltip: "ادغام",
                              onClick: handleMergeOpen,
                            },
                          ]
                        : []),
                      ...(bulkBuildSourceModule &&
                      selectedRowKeys.length > 0 &&
                      canEditModule &&
                      !isSystemManagedModule
                        ? [
                            {
                              key: "build_package",
                              icon: <AppstoreAddOutlined />,
                              tooltip: "ساخت پکیج",
                              onClick: () =>
                                setBulkBuildTarget("product_bundles"),
                            },
                            {
                              key: "build_price_list",
                              icon: <TagsOutlined />,
                              tooltip: "ساخت لیست قیمت",
                              onClick: () => setBulkBuildTarget("price_lists"),
                            },
                          ]
                        : []),
                      ...(selectedRowKeys.length > 0 && canBulkSendSms
                        ? [
                            {
                              key: "bulk_sms",
                              icon: <MessageOutlined />,
                              tooltip: "ارسال پیامک گروهی",
                              onClick: handleBulkSmsOpen,
                            },
                          ]
                        : []),
                      ...(selectedRowKeys.length > 0 &&
                      isJournalizableModule(resolvedModuleId) &&
                      canEditJournalEntries
                        ? [
                            {
                              key: "bulk_issue_accounting",
                              icon: <FileDoneOutlined />,
                              tooltip: "صدور سند حسابداری گروهی",
                              onClick: () => setIsBulkAccountingModalOpen(true),
                            },
                          ]
                        : []),
                      ...(selectedRowKeys.length > 0 &&
                      resolvedModuleId === "journal_entries" &&
                      canEditModule
                        ? [
                            {
                              key: "bulk_post_journal_entries",
                              icon: <CheckCircleOutlined />,
                              tooltip: "قطعی‌سازی گروهی اسناد",
                              disabled: bulkPostingJournalEntries,
                              onClick: () => {
                                const ids = selectedRowKeys.map((k) => String(k)).filter(Boolean);
                                if (!ids.length) return;
                                modal.confirm({
                                  title: `قطعی‌سازی ${ids.length.toLocaleString('fa-IR')} سند حسابداری`,
                                  content: "فقط اسناد پیش‌نویس، تراز و دارای سال مالی باز قطعی می‌شوند. ادامه می‌دهید؟",
                                  okText: "قطعی‌سازی",
                                  cancelText: "انصراف",
                                  onOk: async () => {
                                    setBulkPostingJournalEntries(true);
                                    try {
                                      const results = await postDraftJournalEntriesBatch({
                                        supabase: supabase as any,
                                        entryIds: ids,
                                      });
                                      const ok = results.filter((r) => r.success).length;
                                      const fail = results.filter((r) => !r.success);
                                      if (ok > 0) showListMessage("success", `${ok.toLocaleString('fa-IR')} سند با موفقیت قطعی شد.`);
                                      if (fail.length > 0) showListMessage("warning", `${fail.length.toLocaleString('fa-IR')} سند قطعی نشد: ${fail[0].message}`);
                                      setSelectedRowKeys([]);
                                      setSelectedRowsMap({});
                                      reloadAfterListAction();
                                    } finally {
                                      setBulkPostingJournalEntries(false);
                                    }
                                  },
                                });
                              },
                            },
                          ]
                        : []),
                      ...(resolvedModuleId === "content_calendar_ideas" &&
                      selectedRowKeys.length > 0 &&
                      canEditModule
                        ? [
                            {
                              key: "send_ideas_to_calendar",
                              icon: <CalendarOutlined />,
                              tooltip: "ارسال به تقویم",
                              disabled: bulkSendingIdeasToCalendar,
                              onClick: () => {
                                const selectedIdeas = selectedRowKeys
                                  .map((k) => selectedRowsMap[String(k)])
                                  .filter(Boolean);
                                if (!selectedIdeas.length) return;
                                modal.confirm({
                                  title: `ارسال ${selectedIdeas.length.toLocaleString("fa-IR")} ایده به تقویم محتوایی`,
                                  content:
                                    "برای ایده‌های انتخاب‌شده فعالیت متناظر در تقویم محتوایی ساخته می‌شود و وضعیت ایده به «زمان‌بندی شده» تغییر می‌کند. ایده‌هایی که قبلاً ارسال شده‌اند مجدداً ساخته نمی‌شوند.",
                                  okText: "ارسال به تقویم",
                                  cancelText: "انصراف",
                                  onOk: async () => {
                                    setBulkSendingIdeasToCalendar(true);
                                    try {
                                      const result = await sendIdeasToContentCalendar({
                                        supabase: supabase as any,
                                        ideas: selectedIdeas,
                                        fallbackCalendarId:
                                          createInitialValues?.content_calendar_id || null,
                                      });
                                      if (result.createdCount > 0) {
                                        showListMessage(
                                          "success",
                                          `${result.createdCount.toLocaleString("fa-IR")} ایده با موفقیت به تقویم محتوایی ارسال شد.`,
                                        );
                                      }
                                      if (result.skippedCount > 0) {
                                        showListMessage(
                                          "warning",
                                          `${result.skippedCount.toLocaleString("fa-IR")} ایده قبلاً به تقویم ارسال شده بود و رد شد.`,
                                        );
                                      }
                                      if (result.failedCount > 0) {
                                        showListMessage(
                                          "error",
                                          result.errors[0] || `${result.failedCount.toLocaleString("fa-IR")} ایده با خطا مواجه شد.`,
                                        );
                                      }
                                      setSelectedRowKeys([]);
                                      setSelectedRowsMap({});
                                      reloadAfterListAction();
                                      onRecordsChanged?.();
                                    } finally {
                                      setBulkSendingIdeasToCalendar(false);
                                    }
                                  },
                                });
                              },
                            },
                          ]
                        : []),
                      ...(resolvedModuleId === "billboards" &&
                      selectedRowKeys.length > 0 &&
                      canEditModule
                        ? [
                            {
                              key: "billboard_status_change",
                              icon: <SwapOutlined />,
                              tooltip: "تغییر وضعیت گروهی",
                              onClick: () =>
                                setIsBillboardStatusChangeOpen(true),
                            },
                          ]
                        : []),
                    ]}
                    primaryActionLabel={
                      selectedRowKeys.length > 0 &&
                      resolvedModuleId === "production_orders"
                        ? "ایجاد سفارش گروهی جدید"
                        : undefined
                    }
                    onPrimaryAction={
                      selectedRowKeys.length > 0 &&
                      resolvedModuleId === "production_orders"
                        ? handleCreateGroupOrderFromSelection
                        : undefined
                    }
                    primaryActionDisabled={
                      resolvedModuleId === "production_orders" &&
                      selectedRowKeys.length > 0
                        ? !allSelectedPendingInProductionOrders
                        : false
                    }
                    primaryActionTooltip={
                      resolvedModuleId === "production_orders" &&
                      selectedRowKeys.length > 0 &&
                      !allSelectedPendingInProductionOrders
                        ? "فقط سفارش‌های تولید با وضعیت «در انتظار» قابل تبدیل به سفارش گروهی هستند."
                        : undefined
                    }
                  />
                ) : isMobileViewport && !isSystemManagedModule ? (
                  <React.Suspense fallback={null}>
                    <GoalProgressSlider
                      key={`${currentOrgId}:${currentUserId}:${resolvedModuleId}`}
                      moduleId={resolvedModuleId}
                      placement="module_list"
                      hideWhenEmpty
                      onActiveCardChange={(card) => setHasMobileGoalCard(Boolean(card))}
                    />
                  </React.Suspense>
                ) : null}
              </div>
            </div>
          ) : null}

          {selectedRowKeys.length === 0 && (
            <div className="module-list-header-actions">
              {isMobileViewport ? <>
                <Button className="!h-10 !rounded-lg !px-2 text-xs" aria-label="تغییر حالت نمایش" aria-expanded={isMobileViewModeSheetOpen}
                  icon={mobileViewModeOptions.find((option) => option.value === viewMode)?.icon}
                  onClick={() => setIsMobileViewModeSheetOpen(true)}>
                  {mobileViewModeOptions.find((option) => option.value === viewMode)?.label}
                </Button>
                <ViewManager key={JSON.stringify([currentOrgId, currentUserId, resolvedModuleId])} moduleId={resolvedModuleId} orgId={currentOrgId} userId={currentUserId} currentView={currentView} onViewChange={handleViewChange} onRefresh={handleRefresh} renderMode="mobile-sheet" />
              </> : (
              <Toolbar viewMode={viewMode} setViewMode={handleViewModeChange}
                kanbanEnabled={availableGroupFields.length > 0} calendarEnabled={availableCalendarFields.length > 0} mapEnabled={mapEnabled}
                kanbanGroupBy={kanbanGroupBy} kanbanGroupOptions={kanbanGroupOptions} onKanbanGroupChange={setKanbanGroupBy}
                calendarDateField={calendarDateField} calendarDateFieldOptions={calendarDateFieldOptions} onCalendarDateFieldChange={setCalendarDateField} />
              )}
              {resolvedModuleId === "voip_call_reports" && (
                <Button
                  icon={<ReloadOutlined />}
                  loading={voipCallSyncing}
                  onClick={() => {
                    void handleSyncVoipCalls();
                  }}
                  className="rounded-xl"
                >
                  همگام‌سازی تماس‌ها
                </Button>
              )}
              {canUseQuickEdit && !quickEditActive && (
                <Button icon={<FormOutlined />} title="ویرایش سریع" aria-label="ویرایش سریع جدول"
                  className="!min-h-11 !min-w-11 shrink-0 rounded-xl" onClick={() => setQuickEditModeScope(quickEditScope)} />
              )}
              {canCreateModule && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openModuleCreate}
                  aria-keyshortcuts="Alt+Shift+N"
                  aria-label={`افزودن ${getModuleTitleFa(moduleConfig, { singular: true })}`}
                  className="module-list-create-button rounded-lg bg-leather-600 hover:!bg-leather-500 shrink-0"
                >
                  افزودن
                  <kbd className="keyboard-shortcut-hint hidden xl:inline-flex mr-1 text-[9px] opacity-70">
                    {MODULE_LIST_CREATE_SHORTCUT}
                  </kbd>
                </Button>
              )}
              {hasModuleActionItems && (
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: moduleActionItems,
                    onClick: handleModuleActionClick,
                  }}
                  placement="bottomLeft"
                >
                  <Button icon={<EllipsisOutlined />} className="rounded-xl" />
                </Dropdown>
              )}
            </div>
          )}
        </div>


        <AdaptivePickerSurface
          open={isMobileViewModeSheetOpen}
          title="حالت‌های نمایش"
          subtitle="نحوه نمایش رکوردها را انتخاب کنید"
          zIndex={1055}
          onClose={() => setIsMobileViewModeSheetOpen(false)}
        >
          <div className="space-y-3">
            <div className="space-y-2">
              {mobileViewModeOptions.map((option) => {
                const isActive = viewMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3 py-3 text-right transition ${
                      isActive
                        ? "border-leather-500 bg-[rgba(var(--brand-50-rgb),0.72)] dark:border-leather-500 dark:bg-white/10"
                        : "border-gray-200 bg-white dark:border-white/10 dark:bg-[#171717]"
                    }`}
                    onClick={() =>
                      handleMobileViewModeSelect(option.value as ViewMode)
                    }
                  >
                    <span className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
                      {option.icon}
                      {option.label}
                    </span>
                    {isActive ? (
                      <span className="shrink-0 rounded-full bg-leather-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        فعال
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {viewMode === ViewMode.KANBAN && kanbanGroupOptions.length > 0 ? (
              <div className="rounded-2xl border border-gray-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-[#171717]">
                <div className="mb-2 text-xs font-bold text-gray-500 dark:text-gray-400">
                  گروه‌بندی کانبان
                </div>
                <div className="space-y-2">
                  {kanbanGroupOptions.map((option) => {
                    const isActive =
                      (kanbanGroupBy || kanbanGroupOptions[0]?.value) ===
                      option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm transition ${
                          isActive
                            ? "bg-[rgba(var(--brand-50-rgb),0.72)] text-[rgb(var(--brand-700-rgb))] dark:bg-white/10 dark:text-white"
                            : "bg-gray-50 text-gray-700 dark:bg-white/5 dark:text-gray-200"
                        }`}
                        onClick={() => setKanbanGroupBy(option.value)}
                      >
                        <span>{option.label}</span>
                        {isActive ? (
                          <span className="text-[10px] font-bold">
                            انتخاب شده
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {viewMode === ViewMode.CALENDAR &&
            calendarDateFieldOptions.length > 0 ? (
              <div className="rounded-2xl border border-gray-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-[#171717]">
                <div className="mb-2 text-xs font-bold text-gray-500 dark:text-gray-400">
                  فیلد تاریخ تقویم
                </div>
                <div className="space-y-2">
                  {calendarDateFieldOptions.map((option) => {
                    const isActive =
                      (calendarDateField ||
                        calendarDateFieldOptions[0]?.value) === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm transition ${
                          isActive
                            ? "bg-[rgba(var(--brand-50-rgb),0.72)] text-[rgb(var(--brand-700-rgb))] dark:bg-white/10 dark:text-white"
                            : "bg-gray-50 text-gray-700 dark:bg-white/5 dark:text-gray-200"
                        }`}
                        onClick={() => setCalendarDateField(option.value)}
                      >
                        <span>{option.label}</span>
                        {isActive ? (
                          <span className="text-[10px] font-bold">
                            انتخاب شده
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </AdaptivePickerSurface>

        {hasListFilterBubbles ? (
          <div className="h-6 shrink-0">
            <div className="flex h-full items-center gap-1 overflow-x-auto px-0.5 no-scrollbar">
              {allListFilterBubbles.map((bubble) => (
                <span
                  key={bubble.id}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-white/92 px-2 py-0.5 text-[10px] leading-4 text-gray-600 shadow-sm dark:border-white/10 dark:bg-[#111827]/90 dark:text-gray-200"
                >
                  <span className="truncate">{bubble.label}</span>
                  {typeof bubble.onRemove === "function" ? (
                    <button
                      type="button"
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] text-gray-400 transition hover:bg-gray-100 hover:text-red-500 dark:hover:bg-white/10"
                      onClick={bubble.onRemove}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
              ))}
              {allListFilterBubbles.length > 0 ? (
                <Button
                  type="link"
                  size="small"
                  className="!h-6 !px-1 shrink-0 text-[10px]"
                  onClick={clearAllListFilters}
                >
                  حذف همه فیلترها
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {!isMobileViewport ? <div className="module-list-saved-views mb-1 shrink-0">
          <ViewManager
            key={JSON.stringify([currentOrgId, currentUserId, resolvedModuleId])}
            moduleId={resolvedModuleId}
            orgId={currentOrgId}
            userId={currentUserId}
            currentView={currentView}
            onViewChange={handleViewChange}
            onRefresh={handleRefresh}
            renderMode="inline"
          />
      </div> : null}

      <ViewWrapper isFullscreen={false}>
        {(recordApprovalMap.size > 0 || approvalStatusFilter !== "all") ? (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-200/60 bg-amber-50/40 px-2.5 py-1.5 dark:border-amber-800/40 dark:bg-amber-950/15">
            <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">وضعیت تاییدیه:</span>
            {([
              { key: "all", label: "همه" },
              { key: "pending", label: "منتظر تایید" },
              { key: "approved", label: "تایید شده" },
              { key: "rejected", label: "رد شده" },
            ] as const).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setApprovalStatusFilter(option.key)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  approvalStatusFilter === option.key
                    ? "border-amber-500 bg-amber-500 text-white"
                    : "border-gray-200 bg-white text-gray-600 hover:border-amber-300 dark:border-gray-700 dark:bg-[#1e1e1e] dark:text-gray-300"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex-1 min-h-0 overflow-hidden relative rounded-[1.5rem]">
          {showContentSkeleton || showListSkeleton ? (
            <ModuleListContentSkeleton viewMode={viewMode} />
          ) : accessibleData.length === 0 ? (
            <div className="flex h-full items-center justify-center bg-white dark:bg-[#1a1a1a] rounded-[1.5rem] border border-dashed border-gray-300">
              <Empty description="هیچ داده‌ای یافت نشد" />
            </div>
          ) : (
            <>
              {viewMode === ViewMode.LIST && (
                <div className="bg-white dark:bg-[#1a1a1a] rounded-[1.5rem] shadow-sm border border-gray-200 dark:border-gray-800 h-full overflow-hidden p-1 flex flex-col">
                  <SmartTableRenderer
                    quickEdit={quickEditController}
                    moduleConfig={moduleConfig}
                    data={enrichedData}
                    loading={queryPending && !listSilentRefetching}
                    deferredDataLoading={deferredListDataLoading}
                    relationLabelsLoading={relationLabelsLoading}
                    tableLayout="fixed"
                    singleScrollContainer
                    columnPreferencesKey={currentOrgId && currentUserId ? `kalam:table-columns:${currentOrgId}:${currentUserId}:${resolvedModuleId}:${currentView?.id || storageKeySuffix || 'default'}` : undefined}
                    visibleColumns={
                      visibleColumns.length > 0 ? visibleColumns : undefined
                    }
                    pagination={effectiveTablePagination}
                    onChange={handleTableChange}
                    rowSelection={{
                      selectedRowKeys,
                      onChange: handleRowSelectionChange,
                      preserveSelectedRowKeys: true,
                    }}
                    onVisibleDataChange={handleVisibleDataChange}
                    onRow={handleTableRowProps}
                    getRowHref={getRecordListHref}
                    onRowLinkClick={openRecordFromList}
                    dynamicOptions={dynamicOptions}
                    relationOptions={effectiveRelationOptions}
                    tagsMap={tagsMap}
                    allUsers={allUsers}
                    allRoles={allRoles}
                    canViewField={canViewField}
                    columnFilters={columnFilters}
                    onColumnFiltersChange={handleColumnFiltersChange}
                    sorters={visibleSorters}
                    showFilterBar={false}
                    containerClassName="h-full min-h-0 flex-1 rounded-[1.2rem] overflow-hidden"
                  />
                </div>
              )}
              {viewMode === ViewMode.GRID && (
                <div className="h-full overflow-y-auto px-1 pb-1 custom-scrollbar flex flex-col">
                  <React.Suspense
                    fallback={<ModuleListContentSkeleton viewMode={viewMode} />}
                  >
                    <GridView
                      data={gridData}
                      moduleId={resolvedModuleId}
                      moduleConfig={moduleConfig}
                      imageField={imageField}
                      tagsField={tagsField}
                      statusField={statusField}
                      categoryField={categoryField}
                      selectedRowKeys={selectedRowKeys}
                      setSelectedRowKeys={setSelectedRowKeys}
                      navigate={moduleListNavigate}
                      canViewField={canViewField}
                      allUsers={allUsers}
                      allRoles={allRoles}
                      relationOptions={effectiveRelationOptions}
                      canLockRecord={canLockRecords}
                      canUnlockRecord={canUnlockRecords}
                      relatedActivitySummaries={relatedActivitySummaries}
                    />
                  </React.Suspense>

                  {/* Load More Button */}
                  {gridPageSize < enrichedData.length && (
                    <div className="mt-3 flex justify-center items-center py-3 border-t border-gray-200 dark:border-gray-800">
                      <Button
                        size="large"
                        onClick={() =>
                          setGridPageSize((prev) =>
                            Math.min(prev + gridLoadStep, enrichedData.length),
                          )
                        }
                        className="h-12 px-6 sm:px-8 font-bold w-full sm:w-auto max-w-full rounded-2xl border-[rgba(var(--brand-300-rgb),0.65)] bg-white/90 hover:!border-[rgba(var(--brand-500-rgb),0.9)] hover:!text-[rgb(var(--brand-700-rgb))] dark:bg-[rgba(var(--app-dark-surface-rgb),0.9)]"
                      >
                        مشاهده بیشتر ({gridPageSize} از {enrichedData.length})
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {viewMode === ViewMode.MAP &&
                moduleConfig &&
                resolvedModuleId && (
                  <div className="h-full">
                    <React.Suspense
                      fallback={<Skeleton active paragraph={{ rows: 4 }} />}
                    >
                      <MapView
                        data={enrichedData}
                        moduleId={resolvedModuleId}
                        moduleConfig={moduleConfig}
                        navigate={moduleListNavigate}
                      />
                    </React.Suspense>
                  </div>
                )}
              {viewMode === ViewMode.CALENDAR &&
                moduleConfig &&
                resolvedModuleId && (
                  <div className="flex h-full min-h-0 flex-col">
                    <React.Suspense
                      fallback={
                        <ModuleListContentSkeleton viewMode={viewMode} />
                      }
                    >
                      {resolvedModuleId === "reservations" ? (
                        <ReservationAvailabilityPanel />
                      ) : null}
                      <div className="min-h-0 flex-1">
                        <ModuleCalendarView
                          data={enrichedData}
                          moduleId={resolvedModuleId}
                          moduleConfig={moduleConfig}
                          dateFields={availableCalendarFields}
                          dateFieldKey={
                            calendarDateField ||
                            availableCalendarFields[0]?.key ||
                            ""
                          }
                          onDateFieldChange={setCalendarDateField}
                          navigate={moduleListNavigate}
                          canViewField={canViewField}
                          fieldOptions={{
                            ...dynamicOptions,
                            ...effectiveRelationOptions,
                          }}
                        />
                      </div>
                    </React.Suspense>
                  </div>
                )}
              {viewMode === ViewMode.KANBAN && (
                <DndContext
                  sensors={kanbanSensors}
                  onDragStart={handleKanbanDragStart}
                  onDragOver={handleKanbanDragOver}
                  onDragEnd={handleKanbanDragEnd}
                  onDragCancel={handleKanbanDragCancel}
                >
                  <div className="flex items-start gap-2.5 h-full overflow-x-auto pb-1 px-0.5">
                    <React.Suspense
                      fallback={<ModuleListContentSkeleton viewMode={viewMode} />}
                    >
                      {kanbanColumnOptions.map((col: any) => {
                          const columnKey = String(col?.value ?? "");
                          const column = kanbanColumns[columnKey] || {
                            rows: [],
                            total: 0,
                            loading: true,
                          };
                          const canLoadMore = column.rows.length < column.total;
                          return (
                            <KanbanDropColumn
                              key={columnKey}
                              columnKey={columnKey}
                              isActiveTarget={kanbanDragOverColumn === columnKey}
                            >
                              <div className="module-list-kanban-header" style={{ '--kanban-color': resolveMapStatusColor(col.color) || 'rgb(var(--brand-600-rgb))' } as React.CSSProperties}>
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: 'var(--kanban-color)' }}
                                  />
                                  <span className="truncate font-bold text-gray-700 dark:text-gray-300 text-sm">
                                    {col.label}
                                  </span>
                                </div>
                                <span className="module-list-kanban-count">
                                  {toPersianNumber(column.total)}
                                </span>
                              </div>
                              <div className="flex-1 overflow-y-auto pr-0.5 flex flex-col gap-2 custom-scrollbar py-0.5 pb-1">
                                {column.loading && column.rows.length === 0 ? (
                                  <Skeleton active title={{ width: "58%" }} paragraph={{ rows: 3 }} />
                                ) : null}
                                {column.rows.map((item: any) => (
                                  <KanbanDraggableCard
                                    key={item.id}
                                    item={item}
                                    columnKey={columnKey}
                                    moduleId={resolvedModuleId}
                                    moduleConfig={moduleConfig}
                                    imageField={imageField}
                                    tagsField={tagsField}
                                    statusField={statusField}
                                    hideStatusBadge={kanbanGroupBy === statusField}
                                    categoryField={categoryField}
                                    selectedRowKeys={selectedRowKeys}
                                    setSelectedRowKeys={setSelectedRowKeys}
                                    navigate={moduleListNavigate}
                                    minimal
                                    canViewField={canViewField}
                                    allUsers={allUsers}
                                    allRoles={allRoles}
                                    relationOptions={effectiveRelationOptions}
                                    showDragHandle={
                                      canEditModule &&
                                      !!kanbanGroupBy &&
                                      !getRecordLockStateFromRecord(item).isLocked
                                    }
                                    dragHandleTitle="جابجایی کارت"
                                    canLockRecord={canLockRecords}
                                    canUnlockRecord={canUnlockRecords}
                                    relatedActivitySummary={relatedActivitySummaries[String(item?.id || '')]}
                                    settling={kanbanSettlingRecordId === String(item?.id || '')}
                                    statusChange={kanbanStatusChange}
                                    onRecordPatched={handleKanbanCardPatched}
                                  />
                                ))}
                              </div>
                              {canLoadMore ? (
                                <Button
                                  block
                                  loading={column.loading}
                                  type="text"
                                  className="mt-1 !h-8 !rounded-lg text-xs font-semibold text-leather-700 dark:text-leather-200"
                                  onClick={() => void handleKanbanLoadMore(columnKey)}
                                >
                                  نمایش بیشتر ({toPersianNumber(column.rows.length)} از {toPersianNumber(column.total)})
                                </Button>
                              ) : null}
                              {canCreateModule ? (
                                <Button
                                  type="text"
                                  block
                                  icon={<PlusOutlined />}
                                  className="mt-1 !h-8 text-xs !rounded-lg text-gray-500 hover:text-leather-600"
                                  onClick={() => {
                                    navigate(`/${resolvedModuleId}/create`, {
                                      state: {
                                        initialValues: {
                                          ...(createInitialValues || {}),
                                          [kanbanGroupBy]: col.value,
                                        },
                                      },
                                    });
                                  }}
                                >
                                  افزودن به {col.label}
                                </Button>
                              ) : null}
                            </KanbanDropColumn>
                          );
                        })}
                    </React.Suspense>
                  </div>
                  <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }}>
                    {kanbanDragItem ? (
                      <KanbanDragPreview
                        item={kanbanDragItem}
                        moduleConfig={moduleConfig}
                        imageField={imageField}
                      />
                    ) : null}
                  </DragOverlay>
                </DndContext>
              )}
            </>
          )}
          {quickEditActive && viewMode === ViewMode.LIST && (
            <div className="pointer-events-none absolute inset-x-3 bottom-14 md:bottom-16 z-30 flex justify-center">
              <div
                role="status"
                className="pointer-events-auto flex max-w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgba(var(--brand-400-rgb),0.55)] bg-white/95 px-4 py-2 text-xs text-slate-800 shadow-[0_14px_34px_rgba(15,23,42,0.16)] backdrop-blur-md dark:border-[rgba(var(--brand-300-rgb),0.35)] dark:bg-[#14161a]/95 dark:text-slate-100"
              >
                <span className="flex items-center gap-2 font-medium">
                  <FormOutlined className="text-[rgb(var(--brand-600-rgb))]" />
                  <span>
                    <strong>ویرایش سریع فعال است</strong> · روی یک خانهٔ قابل ویرایش کلیک کنید
                  </span>
                </span>
                <Button
                  size="small"
                  className="!min-h-8 !rounded-xl shrink-0"
                  onClick={() => {
                    setQuickEditModeScope('');
                    setQuickEditTarget(null);
                  }}
                >
                  لغو ویرایش سریع
                </Button>
              </div>
            </div>
          )}
        </div>
      </ViewWrapper>
      {activeQuickEditTarget && resolvedModuleId && currentOrgId && (
        <React.Suspense fallback={null}>
          <QuickEditRecordField key={`${activeQuickEditTarget.scope}:${activeQuickEditTarget.id}:${activeQuickEditTarget.fieldKey}`} quickEdit={{
            moduleId: resolvedModuleId, orgId: currentOrgId, recordId: activeQuickEditTarget.id,
            fieldKey: activeQuickEditTarget.fieldKey, label: activeQuickEditTarget.label,
            contextRecord: enrichedData.find((row: any) => String(row?.id ?? '') === activeQuickEditTarget.id) || null,
            contextRelationOptions: effectiveRelationOptions,
            onCancel: closeQuickEditField,
            onSaved: () => {
              const savedRecordId = activeQuickEditTarget.id;
              closeQuickEditField();
              refreshRecordsInPlace([savedRecordId]);
            },
          }} />
        </React.Suspense>
      )}
      {isBulkEditOpen && (
        <React.Suspense fallback={null}>
          <SmartForm
            module={
              isSystemManagedModule && isBulkEditMode
                ? tagOnlyBulkEditModule || moduleConfig
                : moduleConfig
            }
            visible={isBulkEditOpen}
            recordId={
              isSystemManagedModule ? undefined : editRecordId || undefined
            }
            onCancel={() => {
              setIsBulkEditOpen(false);
              setEditRecordId(null);
              setIsBulkEditMode(false);
              reloadAfterListAction();
            }}
            onSave={isBulkEditMode ? handleBulkSave : undefined}
            title={
              isBulkEditMode
                ? `ویرایش گروهی ${selectedRowKeys.length} مورد`
                : `ویرایش مورد انتخابی`
            }
            isBulkEdit={isBulkEditMode}
          />
        </React.Suspense>
      )}
      {deleteModalOpen && resolvedModuleId && moduleConfig ? (
        <React.Suspense fallback={null}>
          <DeleteModuleRecordsModal
            open={deleteModalOpen}
            moduleId={resolvedModuleId}
            moduleConfig={moduleConfig}
            recordIds={selectedRowKeys.map((key) => String(key))}
            seededRecords={selectedRows}
            onCancel={() => setDeleteModalOpen(false)}
            onDeleted={async () => {
              setDeleteModalOpen(false);
              setSelectedRowKeys([]);
              setSelectedRowsMap({});
              showListMessage(
                "success",
                "رکوردهای انتخاب‌شده به سطل بازیافت منتقل شدند.",
              );
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {bulkBuildModule && (
        <React.Suspense fallback={null}>
          <SmartForm
            module={bulkBuildModule}
            visible={!!bulkBuildModule}
            onCancel={() => setBulkBuildTarget(null)}
            onSave={handleBuildRecordFromSelection}
            title={
              bulkBuildTarget === "product_bundles"
                ? `ساخت پکیج از ${selectedRowKeys.length} مورد`
                : `ساخت لیست قیمت از ${selectedRowKeys.length} مورد`
            }
          />
        </React.Suspense>
      )}
      {isMergeModalOpen && moduleConfig ? (
        <React.Suspense fallback={null}>
          <MergeRecordsModal
            open={isMergeModalOpen}
            moduleConfig={moduleConfig}
            records={mergeRecords}
            loading={mergeLoading}
            submitting={mergeSubmitting}
            canViewField={canViewField}
            dynamicOptions={dynamicOptions}
            relationOptions={effectiveRelationOptions}
            onCancel={() => {
              if (mergeSubmitting) return;
              setIsMergeModalOpen(false);
              setMergeRecords([]);
            }}
            onConfirm={handleMergeConfirm}
          />
        </React.Suspense>
      ) : null}
      {resolvedModuleId === "products" && isBulkProductsModalOpen ? (
        <React.Suspense fallback={null}>
          <BulkProductsCreateModal
            open={isBulkProductsModalOpen}
            onClose={() => setIsBulkProductsModalOpen(false)}
            onCreated={() => {
              setIsBulkProductsModalOpen(false);
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {isBillboardStatusChangeOpen &&
      (resolvedModuleId === "billboards" ||
        resolvedModuleId === "billboard_status_changes") ? (
        <React.Suspense fallback={null}>
          <BillboardStatusChangeModal
            open
            billboardIds={
              resolvedModuleId === "billboards"
                ? selectedRowKeys.map((key) => String(key))
                : []
            }
            onClose={() => setIsBillboardStatusChangeOpen(false)}
            onCreated={() => {
              setIsBillboardStatusChangeOpen(false);
              setSelectedRowKeys([]);
              setSelectedRowsMap({});
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {isWorkflowsModalOpen ? (
        <React.Suspense fallback={null}>
          <WorkflowsManager
            inline={false}
            open={isWorkflowsModalOpen}
            onClose={() => setIsWorkflowsModalOpen(false)}
            defaultModuleId={resolvedModuleId}
            context="module_list"
            saasOnly={resolvedModuleId === 'saas_orgs' || resolvedModuleId === 'saas_demo_requests'}
          />
        </React.Suspense>
      ) : null}
      {isGoalsModalOpen ? (
        <React.Suspense fallback={null}>
          <GoalsManager
            inline={false}
            open={isGoalsModalOpen}
            onClose={() => setIsGoalsModalOpen(false)}
            defaultModuleId={resolvedModuleId}
          />
        </React.Suspense>
      ) : null}
      {isExcelImportModalOpen ? (
        <React.Suspense fallback={null}>
          <ExcelImportWizard
            open
            moduleId={resolvedModuleId}
            moduleConfig={moduleConfig}
            onClose={() => setIsExcelImportModalOpen(false)}
            onImported={() => {
              setIsExcelImportModalOpen(false);
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {isBulkAccountingModalOpen && isJournalizableModule(resolvedModuleId) ? (
        <React.Suspense fallback={null}>
          <BulkAccountingIssueModal
            open
            moduleId={resolvedModuleId}
            selectedIds={selectedRowKeys.map((key) => String(key))}
            selectedRows={selectedRowKeys
              .map((key) => selectedRowsMap[String(key)])
              .filter(Boolean)}
            onClose={() => {
              setIsBulkAccountingModalOpen(false);
            }}
            onCompleted={() => {
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {resolvedModuleId === "invoices" && retailSalesInvoiceEnabled ? (
        <React.Suspense fallback={null}>
          <RetailInvoiceSettingsModal
            open={isRetailInvoiceSettingsOpen}
            onClose={() => setIsRetailInvoiceSettingsOpen(false)}
          />
        </React.Suspense>
      ) : null}
      {isListPrintModalOpen && moduleConfig ? (
        <React.Suspense fallback={null}>
          <ListPrintRuntime
            open
            moduleId={resolvedModuleId || ""}
            moduleConfig={moduleConfig}
            rows={listPrintRows}
            canViewField={canViewField}
            visibleColumns={visibleColumns}
            dynamicOptions={dynamicOptions}
            relationOptions={relationOptions}
            onClose={() => setIsListPrintModalOpen(false)}
          />
        </React.Suspense>
      ) : null}
      {isBulkSmsComposerOpen ? (
        <React.Suspense fallback={null}>
          <MessageComposerModal
            open
            mode="sms"
            moduleId={resolvedModuleId}
            record={bulkSmsSourceRecord}
            smsRecords={bulkSmsSourceRecords}
            smsRecipients={bulkSmsRecipients}
            onCancel={() => {
              setIsBulkSmsComposerOpen(false);
              setBulkSmsRecipients([]);
              setBulkSmsSourceRecords([]);
              setBulkSmsSourceRecord(null);
            }}
          />
        </React.Suspense>
      ) : null}
      <Drawer
        open={isListAiDrawerOpen}
        onClose={() => {
          setIsListAiDrawerOpen(false);
          setListAiInitialPrompt("");
        }}
        placement="left"
        width="min(92vw, 440px)"
        title="دستیار هوشمند سازمان"
        classNames={{ body: "!p-0" }}
        destroyOnHidden
        getContainer={
          typeof document === "undefined" ? undefined : () => document.body
        }
      >
        <AssistantPanel
          active={isListAiDrawerOpen}
          initialPrompt={listAiInitialPrompt}
          showThreadListButton
        />
      </Drawer>
      {saasUserDrawerRecord && useSaasUserDrawer ? (
        <React.Suspense fallback={null}>
          <SaasUserAdminDrawer
            open
            record={saasUserDrawerRecord}
            onClose={() => setSaasUserDrawerRecord(null)}
            onChanged={() => {
              setSaasUserDrawerRecord(null);
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {saasOrgDrawerRecord && useSaasOrgDrawer ? (
        <React.Suspense fallback={null}>
          <SaasOrgAdminDrawer
            open
            record={saasOrgDrawerRecord}
            onClose={() => setSaasOrgDrawerRecord(null)}
            onChanged={() => {
              setSaasOrgDrawerRecord(null);
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {isOnlineCatalogManagerOpen && isOnlineCatalogModule(resolvedModuleId) ? (
        <React.Suspense fallback={null}>
          <OnlineCatalogManagerModal
            open
            moduleId={resolvedModuleId}
            sourceRecordIds={selectedRowKeys.map((key) => String(key))}
            onCancel={() => setIsOnlineCatalogManagerOpen(false)}
            onSaved={async () => {
              reloadAfterListAction();
            }}
          />
        </React.Suspense>
      ) : null}
      {isWooSyncModalOpen ? (
        <React.Suspense fallback={null}>
          <WooCommerceModuleListModal
            open
            orgId={currentOrgId}
            moduleId={resolvedModuleId}
            onClose={() => setIsWooSyncModalOpen(false)}
          />
        </React.Suspense>
      ) : null}
      {previewRecordId && useQuickPreviewModal && !useSaasUserDrawer ? (
        <React.Suspense fallback={null}>
          <RelatedRecordPopover
            mode="modal"
            moduleId={resolvedModuleId}
            recordId={previewRecordId}
            open={!!previewRecordId}
            overlayZIndex={6200}
            hideFullRecordAction={
              moduleConfig?.hideFullRecordAction ?? detailDisabled
            }
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setPreviewRecordId(null);
            }}
            onNavigate={(path) => {
              setPreviewRecordId(null);
              navigate(path);
            }}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
};

export default ModuleListRefine;
