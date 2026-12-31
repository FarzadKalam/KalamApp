import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, App, Button, Card, Form, Input, InputNumber, Select, Slider, Space, Typography, Upload } from "antd";
import { ArrowLeftOutlined, ArrowRightOutlined, CheckCircleOutlined, GlobalOutlined, LockOutlined, LoginOutlined, ReloadOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import "../App.css";
import { MODULES } from "../moduleRegistry";
import PersianDatePicker from "../components/PersianDatePicker";
import { supabase } from "../supabaseClient";
import { FieldType, type ModuleField } from "../types";
import { BRANDING_APPLIED_EVENT, DEFAULT_BRANDING } from "../theme/brandTheme";
import { readRuntimeBranding } from "../utils/brandingRuntime";
import { normalizeCompanyAssetFields } from "../utils/companySettings";
import { normalizePublicAssetUrl } from "../utils/assetUrl";
import { FILE_STORAGE_BUCKET, fileStorageClient } from "../utils/storageClient";
import { joinStoragePath, sanitizeStorageFileName } from "../utils/storagePath";
import { toFaErrorMessage } from "../utils/errorMessageFa";
import { fetchDynamicOptionsMap } from "../utils/referenceData";
import { fetchRelationOptionsForField } from "../utils/relationOptions";
import ResilientImage from "../components/common/ResilientImage";
import BrandLoadingScreen from '../components/common/BrandLoadingScreen';
import MessageAttachmentGallery from "../components/messaging/MessageAttachmentGallery";
import DynamicSelectField from "../components/DynamicSelectField";
import TagInput from "../components/TagInput";
import { persistLoadingBrandIdentity, resolveLoadingBrandIdentity } from '../utils/loadingBrand';
import { toPersianNumber } from "../utils/persianNumberFormatter";
import { isUploadCanceledError } from "../utils/uploadFileWithProgress";
import { resolveNoteAttachmentFileType } from "../utils/noteContent";
import { mergeSelectOptions } from "../utils/selectOptions";
import { getMergedTaskTypeOptions, getTaskTypeProtectedValues } from "../utils/taskMeta";
import {
  formatNumericForInput,
  normalizeNumericString,
  preventNonNumericKeyDown,
  preventNonNumericPaste,
} from "../utils/persianNumericInput";
import {
  isPublicWebFormManagedDefaultOnlyField,
  isPublicWebFormCurrentEmployeeDefaultField,
  isPublicWebFormTemplateField,
  normalizePublicWebFormConfig,
  normalizePublicWebFormFieldRecord,
} from "../utils/publicWebForms";
import {
  WEB_FORM_NONE_VALUE,
  WEB_FORM_OTHER_VALUE,
  isWebFormMultiTypeMediaField,
  resolveModuleFieldDefaultValue,
  type WebFormAccessScope,
  type WebFormFieldRecord,
  type WebFormTagOption,
} from "../utils/webForms";
import {
  buildConditionalFieldStateMap,
  normalizeConditionalFieldSettings,
  type ConditionalFieldSettings,
} from "../utils/conditionalFieldRules";
import { buildResolvedConditionalFieldSettings } from "../utils/conditionalFieldDefaults";
import { usePublicTimeTheme } from '../components/public/PublicThemeBoundary';

const { Paragraph, Text, Title } = Typography;

type PublicUploadedAsset = {
  url: string;
  name: string;
  mimeType?: string | null;
  fileType: "image" | "video" | "file";
  sizeBytes?: number;
  thumbnailUrl?: string | null;
};

type PublicTagValue = {
  id: string;
  title: string;
  color: string;
};

type PublicWebFormState = {
  mode: "dynamic" | "legacy";
  slug: string;
  name: string;
  accessScope: WebFormAccessScope;
  targetModuleId: string;
  config: ReturnType<typeof normalizePublicWebFormConfig>;
  fields: WebFormFieldRecord[];
  companySettings: Record<string, any>;
  conditionalDisplay: ConditionalFieldSettings;
};

type PublicBrandingRpcRow = {
  org_id?: string | null;
  company_settings?: unknown;
  branding_settings?: unknown;
};

type PublicWebFormRpcRow = {
  org_id?: string | null;
  form_id?: string | null;
  web_form?: unknown;
  fields?: unknown;
  company_settings?: unknown;
  branding_settings?: unknown;
  conditional_display?: unknown;
};

type PublicChoiceOption = {
  label: string;
  value: string;
  special?: "other" | "none";
};

type PublicFormSubmissionSuccess = {
  message: string;
  redirectUrl: string;
};

const LEGACY_PREFIX_OPTIONS = [
  { label: "آقای", value: "آقای" },
  { label: "خانم", value: "خانم" },
  { label: "دکتر", value: "دکتر" },
  { label: "مهندس", value: "مهندس" },
];

const isChoiceWebFormField = (field: WebFormFieldRecord) =>
  field.field_type === "select" || field.field_type === "multi_select";

const isProgressWebFormField = (field: WebFormFieldRecord) =>
  (field.field_type === "number" || field.field_type === "percentage")
  && field.config?.show_progress_bar === true;

const getChoiceOtherFieldKey = (field: Pick<WebFormFieldRecord, "field_key">) =>
  `${field.field_key}__other`;

const normalizeChoiceValueList = (value: unknown) =>
  (Array.isArray(value) ? value : (value === undefined || value === null || value === "" ? [] : [value]))
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);

const isChoiceOtherSelected = (field: WebFormFieldRecord, value: unknown) => {
  if (!isChoiceWebFormField(field)) return false;
  return normalizeChoiceValueList(value).includes(WEB_FORM_OTHER_VALUE);
};

const resolvePublicSubmissionRawValue = (field: WebFormFieldRecord, values: Record<string, any>) => {
  const rawValue = values[field.field_key];
  if (!isChoiceWebFormField(field)) return rawValue;

  const otherValue = String(values[getChoiceOtherFieldKey(field)] || "").trim();
  if (field.field_type === "multi_select") {
    const selectedValues = normalizeChoiceValueList(rawValue);
    if (selectedValues.includes(WEB_FORM_NONE_VALUE)) return [];
    return selectedValues
      .map((item) => (item === WEB_FORM_OTHER_VALUE ? otherValue : item))
      .filter((item) => item && item !== WEB_FORM_NONE_VALUE);
  }

  const normalizedValue = String(rawValue ?? "").trim();
  if (normalizedValue === WEB_FORM_NONE_VALUE) return null;
  if (normalizedValue === WEB_FORM_OTHER_VALUE) return otherValue || null;
  return rawValue;
};

const getProgressMax = (field: WebFormFieldRecord) => {
  if (field.field_type === "percentage") return 100;
  const parsed = Number(field.config?.progress_max);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 100;
};

const getProgressStep = (field: WebFormFieldRecord) => {
  const max = getProgressMax(field);
  return max <= 10 ? 1 : max / 10;
};

const formatProgressValue = (field: WebFormFieldRecord, value: unknown) => {
  const parsed = Number(value);
  const safeValue = Number.isFinite(parsed) ? parsed : 0;
  const displayValue = Number.isInteger(safeValue) ? safeValue : Number(safeValue.toFixed(2));
  return field.field_type === "percentage" ? `${toPersianNumber(displayValue)}٪` : toPersianNumber(displayValue);
};

const mapWebFormFieldTypeToModuleFieldType = (fieldType: WebFormFieldRecord["field_type"]): FieldType => {
  switch (fieldType) {
    case "long_text":
      return FieldType.LONG_TEXT;
    case "number":
      return FieldType.NUMBER;
    case "percentage":
      return FieldType.PERCENTAGE;
    case "phone":
      return FieldType.PHONE;
    case "date":
      return FieldType.DATE;
    case "time":
      return FieldType.TIME;
    case "datetime":
      return FieldType.DATETIME;
    case "image":
      return FieldType.IMAGE;
    case "multi_select":
      return FieldType.MULTI_SELECT;
    case "location":
      return FieldType.LOCATION;
    case "relation":
      return FieldType.RELATION;
    case "tags":
      return FieldType.TAGS;
    case "checkbox":
      return FieldType.CHECKBOX;
    case "select":
      return FieldType.SELECT;
    default:
      return FieldType.TEXT;
  }
};

const normalizePublicTagValues = (value: unknown): PublicTagValue[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: PublicTagValue[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, any>;
    const id = String(row.id || "").trim();
    const title = String(row.title || row.label || "").trim();
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      title,
      color: String(row.color || "").trim() || "#1677ff",
    });
  }
  return result;
};

const detectUploadedFileType = (file: File): "image" | "video" | "file" => {
  const mime = String(file?.type || "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  const resolved = resolveNoteAttachmentFileType({
    name: file?.name || "",
    mimeType: file?.type || null,
  });
  if (resolved === "image") return "image";
  if (resolved === "video") return "video";
  return "file";
};

const getPublicTargetModuleField = (field: WebFormFieldRecord, targetModuleId?: string | null): ModuleField | null => {
  if (isPublicWebFormTemplateField(field)) return null;
  const targetFieldKey = String(field.target_field_key || field.field_key || "").trim();
  const moduleConfig = MODULES[String(targetModuleId || "").trim()];
  if (!targetFieldKey || !moduleConfig) return null;
  return (moduleConfig.fields || []).find((item: ModuleField) => String(item.key || "").trim() === targetFieldKey) || null;
};

const getEffectivePublicModuleFieldType = (field: WebFormFieldRecord, targetModuleId?: string | null): FieldType =>
  getPublicTargetModuleField(field, targetModuleId)?.type || mapWebFormFieldTypeToModuleFieldType(field.field_type);

const isPublicPriceWebFormField = (field: WebFormFieldRecord, targetModuleId?: string | null) =>
  field.field_type === "number" && getEffectivePublicModuleFieldType(field, targetModuleId) === FieldType.PRICE;

const buildPublicModuleField = (field: WebFormFieldRecord, targetModuleId?: string | null): ModuleField => {
  const isTemplateField = isPublicWebFormTemplateField(field);
  const targetFieldKey = String((isTemplateField ? field.field_key : (field.target_field_key || field.field_key)) || "").trim();
  const targetModuleField = getPublicTargetModuleField(field, targetModuleId);
  const configuredOptions = Array.isArray(field.config?.select_options) ? field.config.select_options : [];
  const relationTargetModule = String(field.config?.relation_target_module || "").trim();
  const dynamicOptionsCategory = String(field.config?.dynamic_options_category || "").trim();
  return {
    key: targetFieldKey || field.field_key,
    type: targetModuleField?.type || mapWebFormFieldTypeToModuleFieldType(field.field_type),
    labels: {
      fa: field.label,
      en: undefined,
    },
    options: configuredOptions.length > 0 ? configuredOptions : targetModuleField?.options,
    validation: {
      required: field.is_required === true,
    },
    dynamicOptionsCategory: dynamicOptionsCategory || targetModuleField?.dynamicOptionsCategory || undefined,
    relationConfig: relationTargetModule ? { targetModule: relationTargetModule } : targetModuleField?.relationConfig,
    readonly: false,
    hideInCreateForm: false,
  };
};

const isManagedHiddenPublicWebFormField = (field: WebFormFieldRecord, targetModuleId?: string | null) =>
  isPublicWebFormManagedDefaultOnlyField(targetModuleId, String(field.target_field_key || field.field_key || "").trim());

const isEmptyPublicSaveValue = (value: unknown) =>
  value === undefined
  || value === null
  || (typeof value === "string" && value.trim() === "");

const hasPublicDefaultValue = (value: unknown) => {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
};

const normalizeEmptyPublicTargetValueForSave = (
  field: WebFormFieldRecord,
  targetModuleId: string | null | undefined,
  value: unknown,
) => {
  if (!isEmptyPublicSaveValue(value)) return value;
  const targetField = getPublicTargetModuleField(field, targetModuleId);
  const moduleDefaultValue = resolveModuleFieldDefaultValue(targetField);
  if (hasPublicDefaultValue(moduleDefaultValue)) return moduleDefaultValue;

  const effectiveType = targetField?.type || mapWebFormFieldTypeToModuleFieldType(field.field_type);
  if (
    effectiveType === FieldType.NUMBER
    || effectiveType === FieldType.PRICE
    || effectiveType === FieldType.PERCENTAGE
    || effectiveType === FieldType.STOCK
    || effectiveType === FieldType.PERCENTAGE_OR_AMOUNT
  ) {
    return 0;
  }
  if (effectiveType === FieldType.CHECKBOX) return false;
  if (effectiveType === FieldType.JSON) return {};
  if (effectiveType === FieldType.TAGS || effectiveType === FieldType.MULTI_SELECT || effectiveType === FieldType.CHECKLIST) return [];
  return value;
};

const ensurePublicModuleSystemDefaults = (targetModuleId: string | null | undefined, payload: Record<string, any>) => {
  const moduleConfig = MODULES[String(targetModuleId || "").trim()];
  if (!moduleConfig) return payload;
  const nextPayload = { ...payload };
  for (const field of moduleConfig.fields || []) {
    const key = String(field?.key || "").trim();
    if (!key || Object.prototype.hasOwnProperty.call(nextPayload, key)) continue;
    if (
      key === "execution_process_draft"
      || key === "marketing_process_draft"
      || key === "production_stages_draft"
      || key === "template_stages_preview"
      || key === "run_stages_preview"
    ) {
      nextPayload[key] = {};
    }
  }
  return nextPayload;
};

const getSlideFieldHeightClass = (field: WebFormFieldRecord) =>
  field.field_type === "long_text" ? "min-h-[180px]" : "min-h-[64px]";

const isWideField = (field: WebFormFieldRecord) =>
  field.field_type === "long_text"
  || field.field_type === "checkbox"
  || field.field_type === "location"
  || field.field_type === "multi_select"
  || field.field_type === "image"
  || field.field_type === "file"
  || field.field_type === "tags"
  || isProgressWebFormField(field);

const resolveFormatterSourceValue = (inputValue: any, currentValue: any) => {
  if (inputValue === "" && currentValue !== null && currentValue !== undefined && String(currentValue) !== "") {
    return currentValue;
  }
  return inputValue ?? currentValue;
};

const normalizePublicFieldValue = (
  field: WebFormFieldRecord,
  rawValue: any,
  options?: { forSubmission?: boolean },
) => {
  if (rawValue === undefined) return undefined;
  if (rawValue === null) return null;

  if (field.field_type === "checkbox") return Boolean(rawValue);

  if (field.field_type === "tags") {
    return normalizePublicTagValues(rawValue);
  }

  if (field.field_type === "multi_select") {
    const list = Array.isArray(rawValue)
      ? rawValue
      : (rawValue === "" ? [] : [rawValue]);
    return list
      .map((item) => (item === null || item === undefined ? "" : String(item).trim()))
      .filter(Boolean);
  }

  if (field.field_type === "image" || field.field_type === "file") {
    const list = Array.isArray(rawValue)
      ? rawValue
      : (rawValue ? [rawValue] : []);
    return list
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const record = item as Record<string, any>;
        const url = String(record.url || "").trim();
        if (!url) return null;
        const rawFileType = String(record.fileType || record.file_type || "").trim();
        const mimeType = String(record.mimeType || "").trim() || null;
        const resolvedFileType: "image" | "video" | "file" =
          rawFileType === "image" || rawFileType === "video" || rawFileType === "file"
            ? rawFileType
            : (mimeType?.startsWith("image/")
              ? "image"
              : mimeType?.startsWith("video/")
                ? "video"
                : field.field_type === "image"
                  ? "image"
                  : "file");
        const base: PublicUploadedAsset = {
          url,
          name: String(record.name || "").trim() || "file",
          mimeType,
          fileType: resolvedFileType,
        };
        if (options?.forSubmission) return base;
        const sizeBytes = Number(record.sizeBytes);
        const thumbnailUrl = String(record.thumbnailUrl || "").trim() || null;
        return {
          ...base,
          ...(Number.isFinite(sizeBytes) && sizeBytes > 0 ? { sizeBytes } : {}),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
        };
      })
      .filter(Boolean);
  }

  if (field.field_type === "number" || field.field_type === "percentage") {
    if (rawValue === "") return null;
    const parsed = Number(rawValue);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (typeof rawValue === "string") {
    const trimmed = rawValue.trim();
    return trimmed === "" ? null : trimmed;
  }

  return rawValue;
};

const LEGACY_INQUIRY_FIELDS: WebFormFieldRecord[] = [
  {
    field_key: "prefix",
    label: "پیشوند",
    target_field_key: "prefix",
    field_type: "select",
    config: { select_options: LEGACY_PREFIX_OPTIONS },
    sort_order: 10,
    is_required: false,
    is_hidden: false,
  },
  {
    field_key: "first_name",
    label: "نام",
    target_field_key: "first_name",
    field_type: "text",
    sort_order: 20,
    is_required: true,
    is_hidden: false,
  },
  {
    field_key: "last_name",
    label: "نام خانوادگی",
    target_field_key: "last_name",
    field_type: "text",
    sort_order: 30,
    is_required: true,
    is_hidden: false,
  },
  {
    field_key: "business_name",
    label: "نام کسب و کار",
    target_field_key: "business_name",
    field_type: "text",
    sort_order: 40,
    is_required: false,
    is_hidden: false,
  },
  {
    field_key: "phone",
    label: "تلفن تماس",
    target_field_key: "mobile_1",
    field_type: "phone",
    sort_order: 50,
    is_required: true,
    is_hidden: false,
  },
  {
    field_key: "description",
    label: "توضیحات",
    target_field_key: "notes",
    field_type: "long_text",
    sort_order: 60,
    is_required: false,
    is_hidden: false,
  },
];

const toRecord = (value: unknown): Record<string, any> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, any>;
};

const isMissingWebFormSetupError = (error: any) => {
  const text = String(error?.message || error?.details || error || "").toLowerCase();
  return text.includes("web_form") || text.includes("submit_public_web_form") || text.includes("get_public_web_form");
};

const buildLegacyInquiryState = (companySettings?: Record<string, any>): PublicWebFormState => ({
  mode: "legacy",
  slug: "inquiry",
  name: "فرم استعلام",
  accessScope: "public",
  targetModuleId: "customers",
  config: normalizePublicWebFormConfig({
    header_title: "فرم استعلام",
    header_subtitle: "",
    submit_label: "ثبت درخواست",
    success_message: "درخواست شما با موفقیت ثبت شد.",
  }),
  fields: LEGACY_INQUIRY_FIELDS,
  companySettings: companySettings || {},
  conditionalDisplay: normalizeConditionalFieldSettings(),
});

const ensureAbsoluteUrl = (value: string) => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

const normalizeHandle = (value: unknown) => String(value || "").trim().replace(/^@+/, "");

const buildSocialHref = (
  kind: "website" | "instagram" | "telegram" | "youtube" | "whatsapp" | "eitaa" | "rubika" | "bale",
  rawValue: unknown
) => {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  if (kind === "website") return ensureAbsoluteUrl(trimmed);
  if (kind === "instagram") return `https://instagram.com/${normalizeHandle(trimmed)}`;
  if (kind === "telegram") return `https://t.me/${normalizeHandle(trimmed)}`;
  if (kind === "youtube") {
    const normalized = trimmed.startsWith("@") ? trimmed : `@${normalizeHandle(trimmed)}`;
    return `https://youtube.com/${normalized}`;
  }
  if (kind === "whatsapp") {
    const digits = trimmed.replace(/[^\d]/g, "");
    return digits ? `https://wa.me/${digits}` : undefined;
  }
  if (kind === "eitaa") return `https://eitaa.com/${normalizeHandle(trimmed)}`;
  if (kind === "rubika") return `https://rubika.ir/${normalizeHandle(trimmed)}`;
  if (kind === "bale") return `https://ble.ir/${normalizeHandle(trimmed)}`;
  return undefined;
};

type PortalSurveyAdapter = {
  load: () => Promise<Record<string, unknown>>;
  submit: (values: Record<string, unknown>) => Promise<unknown>;
  backUrl: string;
};

const InternalWebFormTagInput: React.FC<{
  moduleId: string;
  value?: unknown;
  onChange?: (next: PublicTagValue[]) => void;
}> = ({ moduleId, value, onChange }) => {
  const serialized = JSON.stringify(Array.isArray(value) ? value : []);
  const normalizedTags = useMemo(() => normalizePublicTagValues(value), [serialized]);
  return (
    <TagInput
      moduleId={moduleId || "web_forms"}
      initialTags={normalizedTags}
      onChange={(nextTags) => onChange?.(normalizePublicTagValues(nextTags))}
      popupZIndex={13200}
    />
  );
};

const PublicWebFormTagSelector: React.FC<{
  options: WebFormTagOption[];
  value?: unknown;
  onChange?: (next: PublicTagValue[]) => void;
  isDarkMode?: boolean;
}> = ({ options, value, onChange, isDarkMode = false }) => {
  const selectedTags = useMemo(() => normalizePublicTagValues(value), [value]);
  const selectedIds = useMemo(() => new Set(selectedTags.map((tag) => tag.id)), [selectedTags]);

  if (!options.length) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 px-3 py-2 text-xs text-gray-500">
        برچسبی برای انتخاب ثبت نشده است.
      </div>
    );
  }

  const toggleTag = (option: WebFormTagOption) => {
    const color = String(option.color || "").trim() || "#1677ff";
    const next = selectedIds.has(option.id)
      ? selectedTags.filter((item) => item.id !== option.id)
      : [...selectedTags, { id: option.id, title: option.title, color }];
    onChange?.(next);
  };

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const isSelected = selectedIds.has(option.id);
        const color = String(option.color || "").trim() || "#1677ff";
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => toggleTag(option)}
            aria-pressed={isSelected}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition"
            style={{
              borderColor: isSelected ? color : (isDarkMode ? "rgba(255,255,255,0.18)" : "#d1d5db"),
              backgroundColor: isSelected ? `${color}22` : (isDarkMode ? "rgba(255,255,255,0.04)" : "#ffffff"),
              color: isSelected ? (isDarkMode ? "#ffffff" : "#111827") : (isDarkMode ? "rgba(255,255,255,0.75)" : "#4b5563"),
            }}
          >
            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
            <span>{option.title}</span>
          </button>
        );
      })}
    </div>
  );
};

const InquiryForm = ({ portalSurvey }: { portalSurvey?: PortalSurveyAdapter } = {}) => {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [form] = Form.useForm<Record<string, any>>();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submissionSuccess, setSubmissionSuccess] = useState<PublicFormSubmissionSuccess | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [publicForm, setPublicForm] = useState<PublicWebFormState | null>(null);
  const [branding, setBranding] = useState(() => readRuntimeBranding() || DEFAULT_BRANDING);
  const isDarkMode = usePublicTimeTheme();
  const [authUser, setAuthUser] = useState<any>(null);
  const [currentEmployee, setCurrentEmployee] = useState<Record<string, any> | null>(null);
  const [currentEmployeeLoaded, setCurrentEmployeeLoaded] = useState(false);
  const [uploadingFieldCounts, setUploadingFieldCounts] = useState<Record<string, number>>({});
  const localBlobUrlsRef = useRef<Set<string>>(new Set());
  const [dynamicFieldOptions, setDynamicFieldOptions] = useState<Record<string, PublicChoiceOption[]>>({});
  const [relationFieldOptions, setRelationFieldOptions] = useState<Record<string, PublicChoiceOption[]>>({});
  const [loadingRelationFieldKeys, setLoadingRelationFieldKeys] = useState<Record<string, boolean>>({});
  const watchedFormValues = Form.useWatch([], form) || {};

  const revokeLocalBlobUrl = useCallback((url?: string | null) => {
    const normalized = String(url || "").trim();
    if (!normalized || !localBlobUrlsRef.current.has(normalized)) return;
    localBlobUrlsRef.current.delete(normalized);
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(normalized);
    }
  }, []);

  const revokeAllLocalBlobUrls = useCallback(() => {
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      localBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    }
    localBlobUrlsRef.current.clear();
  }, []);

  useEffect(() => () => {
    revokeAllLocalBlobUrls();
  }, [revokeAllLocalBlobUrls]);

  const requestedSlug = useMemo(() => {
    const wildcard = String(params["*"] || "").trim();
    if (wildcard) {
      const firstSegment = wildcard.split("/").filter(Boolean)[0];
      if (firstSegment) return firstSegment;
    }
    const querySlug = String(new URLSearchParams(location.search).get("slug") || "").trim();
    return querySlug || "inquiry";
  }, [location.search, params]);
  const accessToken = useMemo(
    () => String(new URLSearchParams(location.search).get("token") || "").trim(),
    [location.search]
  );

  const currentPathWithQuery = useMemo(
    () => `${location.pathname}${location.search || ""}${location.hash || ""}`,
    [location.hash, location.pathname, location.search]
  );

  const loginRedirectUrl = useMemo(
    () => `/login?redirectTo=${encodeURIComponent(currentPathWithQuery)}`,
    [currentPathWithQuery]
  );

  const initialFieldValues = useMemo(
    () =>
      (publicForm?.fields || []).reduce<Record<string, any>>((acc, field) => {
        if (isPublicWebFormCurrentEmployeeDefaultField(field, publicForm?.accessScope)) {
          if (currentEmployee?.id) {
            acc[field.field_key] = currentEmployee.id;
          }
          return acc;
        }
        if (field.default_value !== undefined && field.default_value !== null) {
          acc[field.field_key] = field.default_value;
        }
        return acc;
      }, {}),
    [currentEmployee?.id, publicForm?.accessScope, publicForm?.fields, publicForm?.targetModuleId]
  );
  const conditionalDisplaySettings = useMemo(
    () => buildResolvedConditionalFieldSettings(
      MODULES[String(publicForm?.targetModuleId || "").trim()] || null,
      publicForm?.conditionalDisplay
    ),
    [publicForm?.conditionalDisplay, publicForm?.targetModuleId]
  );
  const publicModuleFields = useMemo(
    () => (publicForm?.fields || []).map((field) => buildPublicModuleField(field, publicForm?.targetModuleId)),
    [publicForm?.fields, publicForm?.targetModuleId]
  );
  const runtimeEvaluationValues = useMemo(() => {
    const baseValues = {
      ...(publicForm?.config.default_record_values || {}),
      ...initialFieldValues,
      ...watchedFormValues,
    };
    return (publicForm?.fields || []).reduce<Record<string, any>>((acc, field) => {
      const fieldKey = String(field.field_key || "").trim();
      const targetFieldKey = String(field.target_field_key || "").trim();
      if (fieldKey && isChoiceWebFormField(field)) {
        acc[fieldKey] = resolvePublicSubmissionRawValue(field, acc);
      }
      if (fieldKey && targetFieldKey && Object.prototype.hasOwnProperty.call(acc, fieldKey)) {
        acc[targetFieldKey] = acc[fieldKey];
      }
      return acc;
    }, { ...baseValues });
  }, [initialFieldValues, publicForm?.config.default_record_values, publicForm?.fields, watchedFormValues]);
  const publicFieldRuntimeStateMap = useMemo(
    () => buildConditionalFieldStateMap(publicModuleFields, runtimeEvaluationValues, conditionalDisplaySettings),
    [conditionalDisplaySettings, publicModuleFields, runtimeEvaluationValues]
  );
  const isPublicFieldVisible = useCallback((field: WebFormFieldRecord) => {
    const targetFieldKey = String(field.target_field_key || field.field_key || "").trim();
    if (!targetFieldKey) return true;
    return publicFieldRuntimeStateMap[targetFieldKey]?.visible !== false;
  }, [publicFieldRuntimeStateMap]);
  const isPublicFieldRequired = useCallback((field: WebFormFieldRecord) => {
    const targetFieldKey = String(field.target_field_key || field.field_key || "").trim();
    if (!targetFieldKey) return field.is_required === true;
    return publicFieldRuntimeStateMap[targetFieldKey]?.required ?? (field.is_required === true);
  }, [publicFieldRuntimeStateMap]);
  useEffect(() => {
    const syncBranding = () => {
      setBranding(readRuntimeBranding() || DEFAULT_BRANDING);
    };
    syncBranding();
    window.addEventListener(BRANDING_APPLIED_EVENT, syncBranding as EventListener);
    return () => {
      window.removeEventListener(BRANDING_APPLIED_EVENT, syncBranding as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!publicForm) return;
    form.resetFields();
    form.setFieldsValue(initialFieldValues);
  }, [form, initialFieldValues, publicForm]);

  const loadDynamicOptions = useCallback(async (force = false) => {
    const categories = Array.from(new Set(
      (publicForm?.fields || [])
        .map((field) => {
          const moduleField = buildPublicModuleField(field, publicForm?.targetModuleId);
          const category = String(moduleField.dynamicOptionsCategory || "").trim();
          if (category) return category;
          if (
            publicForm?.targetModuleId === "tasks"
            && (field.target_field_key === "task_type" || field.field_key === "task_type")
          ) {
            return "task_type";
          }
          return "";
        })
        .filter(Boolean),
    ));
    if (categories.length === 0) {
      setDynamicFieldOptions({});
      return;
    }
    try {
      const result = await fetchDynamicOptionsMap(supabase, categories, { force });
      setDynamicFieldOptions(result);
    } catch {
      if (!force) setDynamicFieldOptions({});
    }
  }, [publicForm]);

  useEffect(() => {
    void loadDynamicOptions(false);
  }, [loadDynamicOptions]);

  useEffect(() => {
    if (publicForm?.accessScope !== "internal") {
      setAuthUser(null);
      return;
    }

    let active = true;
    const loadSession = async () => {
      const { data } = await supabase.auth.getSession();
      if (active) setAuthUser(data.session?.user || null);
    };
    void loadSession();
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setAuthUser(session?.user || null);
    });
    return () => {
      active = false;
      subscription?.subscription?.unsubscribe();
    };
  }, [publicForm?.accessScope]);

  useEffect(() => {
    let cancelled = false;
    const needsCurrentEmployee = Boolean(
      authUser?.id
      && publicForm?.accessScope === "internal"
      && (publicForm?.fields || []).some((field) => isPublicWebFormCurrentEmployeeDefaultField(field, publicForm?.accessScope))
    );

    if (!needsCurrentEmployee) {
      setCurrentEmployee(null);
      setCurrentEmployeeLoaded(true);
      return () => {
        cancelled = true;
      };
    }

    setCurrentEmployeeLoaded(false);
    const run = async () => {
      try {
        const { data, error } = await supabase
          .from("employees")
          .select("id, full_name, related_profile_id")
          .eq("related_profile_id", authUser.id)
          .maybeSingle();
        if (error) throw error;
        if (!cancelled) setCurrentEmployee(data || null);
      } catch (error) {
        console.error("Current employee lookup failed", error);
        if (!cancelled) setCurrentEmployee(null);
      } finally {
        if (!cancelled) setCurrentEmployeeLoaded(true);
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [authUser?.id, publicForm?.accessScope, publicForm?.fields, publicForm?.targetModuleId]);

  useEffect(() => {
    let cancelled = false;

    const loadCompanySettings = async () => {
      const { data, error } = await supabase
        .rpc("get_public_branding", {
          p_hostname: typeof window !== "undefined" ? window.location.hostname : null,
        });
      if (error) throw error;
      const response = (Array.isArray(data) ? data[0] : data || null) as PublicBrandingRpcRow | null;
      return toRecord(normalizeCompanyAssetFields(response?.company_settings));
    };

    const loadDynamicForm = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const { data, error } = portalSurvey ? { data: await portalSurvey.load(), error: null } : await supabase
          .rpc("get_public_web_form", {
            p_slug: requestedSlug,
            p_hostname: typeof window !== "undefined" ? window.location.hostname : null,
            p_access_token: accessToken || null,
          });

        if (error) throw error;

        const response = (Array.isArray(data) ? data[0] : data || null) as PublicWebFormRpcRow | null;

        if (portalSurvey && (data as { answered?: boolean } | null)?.answered) {
          if (!cancelled) setSubmissionSuccess({ message: "پاسخ این نظرسنجی ثبت شده است.", redirectUrl: portalSurvey.backUrl });
          return;
        }

        if (response?.form_id) {
          const webForm = toRecord(response.web_form);
          const config = normalizePublicWebFormConfig(webForm.config);
          const targetModuleId = String(webForm.target_module_id || "");
          const fields = Array.isArray(response.fields)
            ? response.fields.map((item: unknown, index: number) => normalizePublicWebFormFieldRecord(item, index))
            : [];

          if (!cancelled) {
            const normalizedCompanySettings = toRecord(normalizeCompanyAssetFields(response.company_settings));
            persistLoadingBrandIdentity(resolveLoadingBrandIdentity(normalizedCompanySettings));
            setPublicForm({
              mode: "dynamic",
              slug: String(webForm.route_slug || requestedSlug),
              name: String(webForm.name || config.header_title || "وب فرم"),
              accessScope: (webForm.access_scope || "public") as WebFormAccessScope,
              targetModuleId,
              config,
              fields,
              companySettings: normalizedCompanySettings,
              conditionalDisplay: normalizeConditionalFieldSettings(toRecord(response.conditional_display)),
            });
          }
          return;
        }

        if (!portalSurvey && requestedSlug === "inquiry") {
          const companySettings = await loadCompanySettings();
          if (!cancelled) setPublicForm(buildLegacyInquiryState(companySettings));
          return;
        }

        if (!cancelled) {
          setPublicForm(null);
          setLoadError("وب فرم موردنظر پیدا نشد یا غیرفعال است.");
        }
      } catch (error: any) {
        if (String(error?.message || "").includes("WEB_FORM_ORG_ACCESS_DENIED")) {
          if (!cancelled) {
            setPublicForm(null);
            setLoadError("برای دسترسی به این فرم باید عضو فعال سازمان باشید.");
          }
        } else if (requestedSlug === "inquiry" && isMissingWebFormSetupError(error)) {
          const companySettings = await loadCompanySettings().catch(() => ({}));
          if (!cancelled) setPublicForm(buildLegacyInquiryState(companySettings));
        } else {
          console.error("Public web form load failed", error);
          if (!cancelled) {
            setPublicForm(null);
            setLoadError("بارگذاری فرم ناموفق بود.");
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadDynamicForm();

    return () => {
      cancelled = true;
    };
  }, [accessToken, requestedSlug, authUser?.id, portalSurvey?.load, portalSurvey?.backUrl]);

  const palette = branding.palette || DEFAULT_BRANDING.palette;
  const companySettings = publicForm?.companySettings || {};
  const currencyLabel = String(companySettings.currency_label || "تومان").trim() || "تومان";
  const brandTitle =
    String(companySettings.trade_name || companySettings.company_full_name || companySettings.company_name || "").trim()
    || branding.shortName
    || DEFAULT_BRANDING.shortName;
  const appTitle =
    String(companySettings.company_full_name || companySettings.company_name || "").trim()
    || branding.appTitle
    || DEFAULT_BRANDING.appTitle;
  const headerTitle = publicForm?.config.header_title || publicForm?.name || appTitle;
  const headerSubtitle =
    publicForm?.config.header_subtitle
    || String(companySettings.website || companySettings.email || "").trim()
    || "";
  const contactItems = [
    { key: "website", label: "وب‌سایت", value: String(companySettings.website || "").trim(), href: buildSocialHref("website", companySettings.website) },
    { key: "mobile", label: "موبایل", value: String(companySettings.mobile || "").trim(), href: String(companySettings.mobile || "").trim() ? `tel:${companySettings.mobile}` : undefined },
    { key: "phone", label: "تلفن", value: String(companySettings.phone || "").trim(), href: String(companySettings.phone || "").trim() ? `tel:${companySettings.phone}` : undefined },
    { key: "email", label: "ایمیل", value: String(companySettings.email || "").trim(), href: String(companySettings.email || "").trim() ? `mailto:${companySettings.email}` : undefined },
    { key: "instagram_id", label: "اینستاگرام", value: String(companySettings.instagram_id || "").trim(), href: buildSocialHref("instagram", companySettings.instagram_id) },
    { key: "telegram_id", label: "تلگرام", value: String(companySettings.telegram_id || "").trim(), href: buildSocialHref("telegram", companySettings.telegram_id) },
    { key: "youtube_url", label: "یوتیوب", value: String(companySettings.youtube_url || "").trim(), href: buildSocialHref("youtube", companySettings.youtube_url) },
    { key: "whatsapp_number", label: "واتساپ", value: String(companySettings.whatsapp_number || "").trim(), href: buildSocialHref("whatsapp", companySettings.whatsapp_number) },
    { key: "eitaa_id", label: "ایتا", value: String(companySettings.eitaa_id || "").trim(), href: buildSocialHref("eitaa", companySettings.eitaa_id) },
    { key: "rubika_id", label: "روبیکا", value: String(companySettings.rubika_id || "").trim(), href: buildSocialHref("rubika", companySettings.rubika_id) },
    { key: "bale_id", label: "بله", value: String(companySettings.bale_id || "").trim(), href: buildSocialHref("bale", companySettings.bale_id) },
    { key: "address", label: "نشانی", value: String(companySettings.address || "").trim() },
  ].filter((item) => item.value);

  const visibleFields = useMemo(
    () => (publicForm?.fields || []).filter((field) =>
      !field.is_hidden
      && !isManagedHiddenPublicWebFormField(field, publicForm?.targetModuleId)
      && !(field.field_type === "relation" && publicForm?.accessScope !== "internal")
      && !isPublicWebFormCurrentEmployeeDefaultField(field, publicForm?.accessScope)
      && isPublicFieldVisible(field)
    ),
    [isPublicFieldVisible, publicForm?.accessScope, publicForm?.fields, publicForm?.targetModuleId]
  );
  const isSlideMode = publicForm?.config.display_mode === "slide";
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const currentSlideField = visibleFields[currentSlideIndex] || null;
  const slideProgressPercent = visibleFields.length > 0 ? Math.round(((currentSlideIndex + 1) / visibleFields.length) * 100) : 0;

  useEffect(() => {
    setCurrentSlideIndex(0);
  }, [publicForm?.slug]);

  useEffect(() => {
    setCurrentSlideIndex((previousIndex) => {
      if (visibleFields.length === 0) return 0;
      return Math.min(Math.max(previousIndex, 0), visibleFields.length - 1);
    });
  }, [visibleFields.length]);

  const surfaceStyle = isDarkMode
    ? {
        backgroundColor: palette.darkSurface,
        borderColor: `${palette.darkBorder}CC`,
        color: "#fff",
      }
    : {
        backgroundColor: "#ffffff",
        borderColor: `${palette.primary}2E`,
        color: "#111827",
      };

  const pageStyle = {
    background: isDarkMode
      ? `linear-gradient(155deg, ${palette.darkBg} 0%, ${palette.darkSurface} 45%, ${palette.secondary} 100%)`
      : `linear-gradient(155deg, ${palette.primary}18 0%, #ffffff 36%, ${palette.secondary}12 100%)`,
  } as const;

  useEffect(() => {
    const redirectUrl = String(submissionSuccess?.redirectUrl || "").trim();
    if (!redirectUrl) return;
    const timer = window.setTimeout(() => {
      window.location.assign(redirectUrl);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [submissionSuccess?.redirectUrl]);

  const buildPublicUploadPath = (field: WebFormFieldRecord, file: File) => {
    const finalName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${sanitizeStorageFileName(file.name || "file")}`;
    return joinStoragePath("record_files", "web_forms", publicForm?.slug || "public", field.field_key, finalName);
  };

  const uploadPublicAttachment = async (field: WebFormFieldRecord, file: File): Promise<PublicUploadedAsset | null> => {
    try {
      setUploadingFieldCounts((prev) => ({
        ...prev,
        [field.field_key]: (prev[field.field_key] || 0) + 1,
      }));
      const filePath = buildPublicUploadPath(field, file);
      const { uploadFileWithProgress } = await import("../utils/uploadFileWithProgress");
      await uploadFileWithProgress({
        client: fileStorageClient,
        bucket: FILE_STORAGE_BUCKET,
        path: filePath,
        file,
        label: file.name || field.label,
        detail: field.label,
        allowManualRetry: false,
      });
      const { data: { publicUrl } } = fileStorageClient.storage.from(FILE_STORAGE_BUCKET).getPublicUrl(filePath);
      const resolvedFileType = detectUploadedFileType(file);
      let thumbnailUrl: string | null = null;
      if (resolvedFileType === "image" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        thumbnailUrl = URL.createObjectURL(file);
        localBlobUrlsRef.current.add(thumbnailUrl);
      }
      return {
        url: normalizePublicAssetUrl(publicUrl) || publicUrl,
        name: file.name || "file",
        mimeType: file.type || null,
        fileType: resolvedFileType,
        sizeBytes: Number(file.size || 0) > 0 ? Number(file.size) : undefined,
        thumbnailUrl,
      };
    } catch (error: any) {
      if (isUploadCanceledError(error)) {
        return null;
      }
      console.error("Public web form upload failed", error);
      message.error(toFaErrorMessage(error, "آپلود فایل ناموفق بود."));
      return null;
    } finally {
      setUploadingFieldCounts((prev) => {
        const nextCount = Math.max(0, (prev[field.field_key] || 1) - 1);
        if (nextCount === 0) {
          const next = { ...prev };
          delete next[field.field_key];
          return next;
        }
        return { ...prev, [field.field_key]: nextCount };
      });
    }
  };

  const setPublicFormFieldValue = (fieldKey: string, nextValue: any) => {
    form.setFields([{ name: fieldKey, value: nextValue, touched: true }]);
  };

  const removePublicAttachment = (fieldKey: string, assetUrl: string) => {
    const currentList = normalizePublicFieldValue(
      { field_key: fieldKey, label: "", field_type: "file" } as WebFormFieldRecord,
      form.getFieldValue(fieldKey),
    );
    const list = Array.isArray(currentList) ? (currentList as PublicUploadedAsset[]) : [];
    const removed = list.find((item) => String(item?.url || "") === assetUrl);
    if (removed?.thumbnailUrl) {
      revokeLocalBlobUrl(removed.thumbnailUrl);
    }
    const nextList = list.filter((item) => String(item?.url || "") !== assetUrl);
    setPublicFormFieldValue(fieldKey, nextList);
  };

  const normalizeChoiceList = (options: unknown): PublicChoiceOption[] =>
    Array.isArray(options)
      ? (options
          .map((option: any) => {
            const label = String(option?.label || option?.value || "").trim();
            const value = String(option?.value || option?.label || "").trim();
            if (!label || !value) return null;
            return { label, value };
          })
          .filter(Boolean) as PublicChoiceOption[])
      : [];

  const getChoiceOptions = (field: WebFormFieldRecord) => {
    if (field.field_type === "relation") {
      return relationFieldOptions[String(field.field_key || "")] || [];
    }
    const moduleField = buildPublicModuleField(field, publicForm?.targetModuleId);
    const targetModuleField = getPublicTargetModuleField(field, publicForm?.targetModuleId);
    const moduleStaticOptions = normalizeChoiceList(targetModuleField?.options);
    const savedOptions = normalizeChoiceList(field.config?.select_options);
    const liveDynamicOptions = normalizeChoiceList(field.config?.live_dynamic_options);
    const dynamicCategory = String(moduleField.dynamicOptionsCategory || "").trim();
    const clientDynamicOptions = dynamicCategory ? normalizeChoiceList(dynamicFieldOptions[dynamicCategory]) : [];
    const isTaskTypeField =
      dynamicCategory === "task_type"
      || (publicForm?.targetModuleId === "tasks" && (field.target_field_key === "task_type" || field.field_key === "task_type"));

    if (isTaskTypeField) {
      return getMergedTaskTypeOptions([...liveDynamicOptions, ...clientDynamicOptions, ...savedOptions]);
    }
    if (dynamicCategory) {
      return normalizeChoiceList(
        mergeSelectOptions(
          moduleStaticOptions,
          mergeSelectOptions([...liveDynamicOptions, ...clientDynamicOptions], savedOptions),
        ),
      );
    }
    return savedOptions.length > 0 ? savedOptions : moduleStaticOptions;
  };

  const loadPublicRelationOptions = useCallback(async (field: WebFormFieldRecord, search = "") => {
    const fieldKey = String(field.field_key || "").trim();
    const relationField = buildPublicModuleField(field, publicForm?.targetModuleId);
    if (!fieldKey || relationField.type !== FieldType.RELATION || !relationField.relationConfig?.targetModule) return;
    setLoadingRelationFieldKeys((current) => ({ ...current, [fieldKey]: true }));
    try {
      const options = await fetchRelationOptionsForField(supabase, relationField, {
        allValues: form.getFieldsValue(true),
        search,
        // برای فهرست اولیه سبک می‌ماند، اما جست‌وجو روی همهٔ رکوردهای مجازِ ماژول هدف انجام می‌شود.
        limit: search.trim() ? 80 : 50,
      });
      setRelationFieldOptions((current) => ({
        ...current,
        [fieldKey]: (options || []).map((option: any) => ({
          label: String(option?.label || option?.value || "").trim(),
          value: String(option?.value || "").trim(),
        })).filter((option: PublicChoiceOption) => Boolean(option.label && option.value)),
      }));
    } catch {
      setRelationFieldOptions((current) => ({ ...current, [fieldKey]: [] }));
    } finally {
      setLoadingRelationFieldKeys((current) => ({ ...current, [fieldKey]: false }));
    }
  }, [form, publicForm?.targetModuleId]);

  useEffect(() => {
    if (!publicForm || publicForm.accessScope !== "internal") {
      setRelationFieldOptions({});
      return;
    }
    const relationFields = publicForm.fields.filter((field) => buildPublicModuleField(field, publicForm.targetModuleId).type === FieldType.RELATION);
    void Promise.all(relationFields.map((field) => loadPublicRelationOptions(field)));
  }, [loadPublicRelationOptions, publicForm]);

  const getRenderedChoiceOptions = (field: WebFormFieldRecord) => {
    const options: PublicChoiceOption[] = [...getChoiceOptions(field)];
    if (field.config?.allow_other === true) {
      options.push({ label: "سایر", value: WEB_FORM_OTHER_VALUE, special: "other" });
    }
    if (field.config?.allow_none === true) {
      options.push({ label: "هیچ‌کدام", value: WEB_FORM_NONE_VALUE, special: "none" });
    }
    return options;
  };

  const normalizeNextChoiceValue = (field: WebFormFieldRecord, nextValue: unknown, previousValue: unknown) => {
    if (field.field_type !== "multi_select") return nextValue;
    const nextValues = normalizeChoiceValueList(nextValue);
    const previousValues = normalizeChoiceValueList(previousValue);
    if (nextValues.includes(WEB_FORM_NONE_VALUE)) {
      if (!previousValues.includes(WEB_FORM_NONE_VALUE) || nextValues.length === 1) return [WEB_FORM_NONE_VALUE];
      return nextValues.filter((item) => item !== WEB_FORM_NONE_VALUE);
    }
    return nextValues.filter((item) => item !== WEB_FORM_NONE_VALUE);
  };

  const setChoiceFieldValue = (field: WebFormFieldRecord, nextValue: unknown) => {
    const normalizedValue = normalizeNextChoiceValue(field, nextValue, form.getFieldValue(field.field_key));
    setPublicFormFieldValue(field.field_key, normalizedValue);
    if (!isChoiceOtherSelected(field, normalizedValue)) {
      form.setFields([{ name: getChoiceOtherFieldKey(field), value: undefined, touched: false }]);
    }
  };

  const validatePublicChoiceValue = async (field: WebFormFieldRecord, value: unknown) => {
    const selectedValues = normalizeChoiceValueList(value);
    const hasValue = field.field_type === "multi_select"
      ? selectedValues.length > 0
      : String(value ?? "").trim() !== "";
    if (isPublicFieldRequired(field) && !hasValue) {
      throw new Error(`${field.label} را انتخاب کنید.`);
    }
    if (selectedValues.includes(WEB_FORM_OTHER_VALUE)) {
      const otherValue = String(form.getFieldValue(getChoiceOtherFieldKey(field)) || "").trim();
      if (!otherValue) throw new Error(`مقدار سایر ${field.label} را وارد کنید.`);
    }
  };

  const renderSlideChoiceField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const isMultiSelect = field.field_type === "multi_select";
    const choiceOptions = getRenderedChoiceOptions(field);
    const currentValue = form.getFieldValue(field.field_key);
    const normalizedValues = isMultiSelect
      ? (Array.isArray(currentValue) ? currentValue.map((item) => String(item)) : [])
      : [String(currentValue ?? "")].filter(Boolean);
    const isOtherSelected = normalizedValues.includes(WEB_FORM_OTHER_VALUE);
    const rules = [{
      validator: async (_: unknown, value: unknown) => validatePublicChoiceValue(field, value),
    }];

    return (
      <div key={field.field_key} className="space-y-3">
        <Form.Item
          name={field.field_key}
          label={options?.showLabel === false ? undefined : field.label}
          required={isPublicFieldRequired(field)}
          rules={rules}
          extra={options?.showHelp !== false && field.help_text ? (
            <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
              {field.help_text}
            </span>
          ) : undefined}
        >
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              {choiceOptions.map((option, index) => {
                const isSelected = normalizedValues.includes(String(option.value));
                return (
                  <button
                    key={`${field.field_key}_${option.value}_${index}`}
                    type="button"
                    onClick={() => {
                      if (isMultiSelect) {
                        const nextValues = isSelected
                          ? normalizedValues.filter((item) => item !== String(option.value))
                          : [...normalizedValues, String(option.value)];
                        setChoiceFieldValue(field, nextValues);
                        return;
                      }
                      setChoiceFieldValue(field, option.value);
                    }}
                    className="group relative overflow-hidden rounded-[24px] border px-4 py-4 text-right transition duration-200"
                    style={{
                      borderColor: isSelected
                        ? palette.primary
                        : (isDarkMode ? `${palette.darkBorder}` : `${palette.primary}22`),
                      background: isSelected
                        ? `linear-gradient(135deg, ${palette.primary}18 0%, ${palette.secondary}14 100%)`
                        : (isDarkMode ? `${palette.darkBg}CC` : "#fff"),
                      boxShadow: isSelected ? `0 16px 34px ${palette.primary}22` : "none",
                      color: surfaceStyle.color,
                    }}
                  >
                    <div
                      className="absolute inset-y-0 right-0 w-1.5 rounded-r-[24px] transition-opacity"
                      style={{ backgroundColor: palette.primary, opacity: isSelected ? 1 : 0 }}
                    />
                    <div className="flex items-start gap-3">
                      <div
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl border text-xs font-black"
                        style={{
                          borderColor: isSelected ? palette.primary : (isDarkMode ? `${palette.darkBorder}` : "#d1d5db"),
                          backgroundColor: isSelected ? palette.primary : "transparent",
                          color: isSelected ? "#fff" : surfaceStyle.color,
                        }}
                      >
                        {isSelected ? "✓" : toPersianNumber(index + 1)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-semibold">{option.label}</div>
                        <div
                          className="mt-1 text-xs"
                          style={{ color: isDarkMode ? "rgba(255,255,255,0.56)" : "#6b7280" }}
                        >
                          {isMultiSelect
                            ? (option.special === "none"
                              ? "با انتخاب این گزینه، انتخاب‌های دیگر کنار گذاشته می‌شوند"
                              : (isSelected ? "برای حذف دوباره لمس کنید" : "برای انتخاب لمس کنید"))
                            : "برای انتخاب این گزینه لمس کنید"}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {isMultiSelect ? (
              <div className="text-xs" style={{ color: isDarkMode ? "rgba(255,255,255,0.62)" : "#6b7280" }}>
                امکان انتخاب چند گزینه وجود دارد.
              </div>
            ) : null}
          </div>
        </Form.Item>
        {isOtherSelected ? (
          <Form.Item
            name={getChoiceOtherFieldKey(field)}
            className="mb-0"
            rules={[{ required: true, message: `مقدار سایر ${field.label} را وارد کنید.` }]}
          >
            <Input
              placeholder={`مقدار سایر ${field.label}`}
              style={{
                borderRadius: 18,
                background: isDarkMode ? `${palette.darkBg}D9` : "#fff",
                color: surfaceStyle.color,
              }}
            />
          </Form.Item>
        ) : null}
      </div>
    );
  };

  const renderSlideTextLikeField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const rules = isPublicFieldRequired(field)
      ? [{
          required: true,
          message: `${field.label} را ${field.field_type === "long_text" ? "تکمیل" : "وارد"} کنید.`,
        }]
      : [];
    const sharedClassName = `w-full rounded-[24px] border-0 bg-white/90 px-5 text-[16px] font-medium shadow-[0_18px_48px_rgba(15,23,42,0.08)] outline-none transition focus:shadow-[0_22px_54px_rgba(15,23,42,0.12)] ${getSlideFieldHeightClass(field)}`;
    const placeholder = field.placeholder || field.label;
    const isPriceField = isPublicPriceWebFormField(field, publicForm?.targetModuleId);

    let control: JSX.Element;
    if (field.field_type === "long_text") {
      control = (
        <Input.TextArea
          rows={6}
          className="webform-slide-textarea"
          placeholder={placeholder}
          autoSize={{ minRows: 6, maxRows: 10 }}
          style={{
            borderRadius: 24,
            padding: "18px 20px",
            fontSize: 16,
            lineHeight: 2,
            background: isDarkMode ? `${palette.darkBg}D9` : "rgba(255,255,255,0.92)",
            color: surfaceStyle.color,
            boxShadow: "0 18px 48px rgba(15,23,42,0.08)",
            border: "none",
          }}
        />
      );
    } else if (field.field_type === "date") {
      control = <PersianDatePicker type="DATE" placeholder={placeholder} className="webform-slide-date-trigger" />;
    } else if (field.field_type === "time") {
      control = <PersianDatePicker type="TIME" placeholder={placeholder} className="webform-slide-date-trigger" />;
    } else if (field.field_type === "datetime") {
      control = <PersianDatePicker type="DATETIME" placeholder={placeholder} className="webform-slide-date-trigger" />;
    } else if (isPriceField) {
      control = (
        <InputNumber
          className="w-full persian-number webform-slide-price-input"
          controls={false}
          stringMode
          inputMode="decimal"
          suffix={currencyLabel}
          placeholder={placeholder}
          formatter={(val, info) => formatNumericForInput(
            resolveFormatterSourceValue(info?.input, val),
            true,
          )}
          parser={(val) => normalizeNumericString(val)}
          onKeyDown={preventNonNumericKeyDown}
          onPaste={preventNonNumericPaste}
          style={{
            width: "100%",
            minHeight: 64,
            borderRadius: 24,
            background: isDarkMode ? `${palette.darkBg}D9` : "rgba(255,255,255,0.92)",
            color: surfaceStyle.color,
            boxShadow: "0 18px 48px rgba(15,23,42,0.08)",
            border: "none",
          }}
        />
      );
    } else {
      control = (
        <input
          type={field.field_type === "phone" ? "tel" : field.field_type === "number" || field.field_type === "percentage" ? "number" : "text"}
          inputMode={field.field_type === "number" || field.field_type === "percentage" ? "decimal" : field.field_type === "phone" ? "tel" : "text"}
          className={sharedClassName}
          placeholder={placeholder}
          style={{
            background: isDarkMode ? `${palette.darkBg}D9` : "rgba(255,255,255,0.92)",
            color: surfaceStyle.color,
          }}
        />
      );
    }

    return (
      <Form.Item
        key={field.field_key}
        name={field.field_key}
        label={options?.showLabel === false ? undefined : field.label}
        required={isPublicFieldRequired(field)}
        rules={rules}
        extra={options?.showHelp !== false && field.help_text ? (
          <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
            {field.help_text}
          </span>
        ) : undefined}
      >
        {control}
      </Form.Item>
    );
  };

  const renderProgressField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const max = getProgressMax(field);
    const step = getProgressStep(field);
    const rules = isPublicFieldRequired(field)
      ? [{
          validator: async (_: unknown, value: unknown) => {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) return;
            throw new Error(`${field.label} را انتخاب کنید.`);
          },
        }]
      : [];
    const markLabelStyle = {
      color: isDarkMode ? "rgba(226,232,240,0.82)" : "#64748b",
      fontWeight: 700,
    } as const;
    const marks = {
      0: { label: field.field_type === "percentage" ? "۰٪" : "۰", style: markLabelStyle },
      [max]: { label: field.field_type === "percentage" ? "۱۰۰٪" : toPersianNumber(max), style: markLabelStyle },
    };

    return (
      <Form.Item
        key={field.field_key}
        label={options?.showLabel === false ? undefined : field.label}
        required={isPublicFieldRequired(field)}
        extra={options?.showHelp !== false && field.help_text ? (
          <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
            {field.help_text}
          </span>
        ) : undefined}
      >
        <div
          className={isSlideMode ? "rounded-[24px] px-5 py-5 shadow-[0_18px_48px_rgba(15,23,42,0.08)]" : "rounded-2xl border px-4 py-4"}
          style={{
            background: isDarkMode ? `${palette.darkBg}D9` : "rgba(255,255,255,0.95)",
            borderColor: isDarkMode ? `${palette.darkBorder}` : "#e5e7eb",
            color: surfaceStyle.color,
          }}
        >
          <Form.Item name={field.field_key} noStyle rules={rules} initialValue={field.default_value ?? 0}>
            <Slider
              className="public-web-form-progress-slider"
              min={0}
              max={max}
              step={step}
              marks={marks}
              tooltip={{ formatter: (value) => formatProgressValue(field, value) }}
            />
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {() => (
              <div className="mt-4 flex items-center justify-between gap-3 text-sm">
                <span style={{ color: isDarkMode ? "rgba(255,255,255,0.62)" : "#6b7280" }}>
                  مقدار انتخاب‌شده
                </span>
                <span
                  className="rounded-full px-3 py-1 text-base font-black"
                  style={{
                    backgroundColor: isDarkMode ? "rgba(255,255,255,0.12)" : `${palette.primary}18`,
                    color: isDarkMode ? "rgba(255,255,255,0.96)" : palette.primary,
                    border: isDarkMode ? `1px solid ${palette.darkBorder}` : undefined,
                  }}
                >
                  {formatProgressValue(field, form.getFieldValue(field.field_key))}
                </span>
              </div>
            )}
          </Form.Item>
        </div>
      </Form.Item>
    );
  };

  const renderAttachmentField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const currentAssets = normalizePublicFieldValue(field, form.getFieldValue(field.field_key));
    const assetList = Array.isArray(currentAssets) ? currentAssets as PublicUploadedAsset[] : [];
    const isUploading = (uploadingFieldCounts[field.field_key] || 0) > 0;
    const allowsAnyFile = isWebFormMultiTypeMediaField(
      publicForm?.targetModuleId,
      field.target_field_key,
      field.field_type,
    );
    const accept = allowsAnyFile ? undefined : "image/*";
    const rules = isPublicFieldRequired(field)
      ? [{
          validator: async (_: unknown, value: unknown) => {
            const normalized = normalizePublicFieldValue(field, value);
            if (Array.isArray(normalized) && normalized.length > 0) return;
            throw new Error(`${field.label} را وارد کنید.`);
          },
        }]
      : [];

    return (
      <Form.Item
        key={field.field_key}
        name={field.field_key}
        label={options?.showLabel === false ? undefined : field.label}
        required={isPublicFieldRequired(field)}
        rules={rules}
        extra={options?.showHelp !== false && field.help_text ? (
          <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
            {field.help_text}
          </span>
        ) : undefined}
      >
        <div className={`space-y-3 ${isSlideMode ? "webform-slide-upload" : ""}`}>
          <Upload
            multiple
            accept={accept}
            showUploadList={false}
            beforeUpload={(file) => {
              void (async () => {
                const uploaded = await uploadPublicAttachment(field, file);
                if (!uploaded) return;
                const latestAssets = normalizePublicFieldValue(field, form.getFieldValue(field.field_key));
                const latestList = Array.isArray(latestAssets) ? (latestAssets as PublicUploadedAsset[]) : [];
                const alreadyExists = latestList.some((item) => item.url === uploaded.url);
                const nextList = alreadyExists ? latestList : [...latestList, uploaded];
                setPublicFormFieldValue(field.field_key, nextList);
              })();
              return false;
            }}
          >
            {isSlideMode ? (
              <button
                type="button"
                className="w-full rounded-[28px] border border-dashed px-5 py-7 text-right transition"
                style={{
                  borderColor: isDarkMode ? `${palette.darkBorder}` : `${palette.primary}44`,
                  background: isDarkMode ? `${palette.darkBg}CC` : `linear-gradient(135deg, ${palette.primary}10 0%, #fff 100%)`,
                  color: surfaceStyle.color,
                }}
              >
                <div className="mb-2 text-lg font-black">
                  {allowsAnyFile ? "آپلود فایل یا تصویر" : "آپلود تصویر"}
                </div>
                <div className="text-sm" style={{ color: isDarkMode ? "rgba(255,255,255,0.65)" : "#6b7280" }}>
                  می‌توانید چند فایل یا تصویر به‌صورت هم‌زمان انتخاب کنید.
                </div>
                {isUploading ? (
                  <div className="mt-3 text-sm font-semibold" style={{ color: palette.primary }}>
                    در حال بارگذاری ({toPersianNumber(uploadingFieldCounts[field.field_key] || 0)} فایل)…
                  </div>
                ) : null}
              </button>
            ) : (
              <Button loading={isUploading}>
                {allowsAnyFile ? "افزودن فایل یا تصویر" : "افزودن تصویر"}
              </Button>
            )}
          </Upload>

          {assetList.length > 0 ? (
            <MessageAttachmentGallery
              attachments={assetList.map((asset) => ({
                name: asset.name,
                url: asset.url,
                mimeType: asset.mimeType || undefined,
                fileType: asset.fileType,
                sizeBytes: asset.sizeBytes,
                thumbnailUrl: asset.thumbnailUrl || undefined,
              }))}
              onRemove={(attachment) => removePublicAttachment(field.field_key, String(attachment.url || ""))}
            />
          ) : null}
        </div>
      </Form.Item>
    );
  };

  const renderTagsField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const rules = isPublicFieldRequired(field)
      ? [{
          validator: async (_: unknown, value: unknown) => {
            if (normalizePublicTagValues(value).length > 0) return;
            throw new Error(`${field.label} را انتخاب کنید.`);
          },
        }]
      : [];
    const tagOptions = Array.isArray(field.config?.live_tag_options) ? field.config.live_tag_options : [];

    return (
      <Form.Item
        key={field.field_key}
        name={field.field_key}
        label={options?.showLabel === false ? undefined : field.label}
        required={isPublicFieldRequired(field)}
        rules={rules}
        extra={options?.showHelp !== false && field.help_text ? (
          <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
            {field.help_text}
          </span>
        ) : undefined}
      >
        {publicForm?.accessScope === "internal" ? (
          <InternalWebFormTagInput moduleId={publicForm?.targetModuleId || "web_forms"} />
        ) : (
          <PublicWebFormTagSelector options={tagOptions} isDarkMode={isDarkMode} />
        )}
      </Form.Item>
    );
  };

  const renderListModeField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    const sharedExtra = options?.showHelp !== false && field.help_text ? (
      <span style={{ color: isDarkMode ? "rgba(255,255,255,0.64)" : "#6b7280" }}>
        {field.help_text}
      </span>
    ) : undefined;
    const rules = isPublicFieldRequired(field)
      ? [{
          validator: async (_: unknown, value: unknown) => {
            if (field.field_type === "checkbox") {
              if (typeof value === "boolean") return;
            } else if (field.field_type === "multi_select") {
              if (Array.isArray(value) && value.length > 0) return;
            } else if (value !== undefined && value !== null && String(value).trim() !== "") {
              return;
            }
            throw new Error(`${field.label} را ${field.field_type === "checkbox" ? "تعیین" : "وارد"} کنید.`);
          },
        }]
      : [];

    if (isProgressWebFormField(field)) {
      return renderProgressField(field, options);
    }

    if (field.field_type === "tags") {
      return renderTagsField(field, options);
    }

    if (field.field_type === "select" || field.field_type === "multi_select" || field.field_type === "relation") {
      const moduleField = buildPublicModuleField(field, publicForm?.targetModuleId);
      const dynamicCategory = String(moduleField.dynamicOptionsCategory || "").trim();
      const isTaskTypeField =
        dynamicCategory === "task_type"
        || (publicForm?.targetModuleId === "tasks" && (field.target_field_key === "task_type" || field.field_key === "task_type"));
      const resolvedDynamicCategory = isTaskTypeField ? "task_type" : dynamicCategory;
      const selectOptions = getRenderedChoiceOptions(field).map((option) => ({
        label: option.label,
        value: option.value,
      }));
      const choiceRules = field.field_type === "select" || field.field_type === "multi_select"
        ? [{ validator: async (_: unknown, value: unknown) => validatePublicChoiceValue(field, value) }]
        : rules;
      const useDynamicSelect =
        publicForm?.accessScope === "internal"
        && (field.field_type === "select" || field.field_type === "multi_select")
        && Boolean(resolvedDynamicCategory)
        && field.config?.allow_other !== true
        && field.config?.allow_none !== true;
      const isOtherSelected = isChoiceOtherSelected(field, form.getFieldValue(field.field_key));
      return (
        <div key={field.field_key} className="space-y-2">
          <Form.Item name={field.field_key} label={options?.showLabel === false ? undefined : field.label} required={isPublicFieldRequired(field)} rules={choiceRules} extra={sharedExtra}>
            {useDynamicSelect ? (
              <DynamicSelectField
                category={resolvedDynamicCategory}
                options={selectOptions}
                mode={field.field_type === "multi_select" ? "multiple" : undefined}
                protectedValues={isTaskTypeField ? getTaskTypeProtectedValues() : []}
                placeholder={field.placeholder || field.label}
                onOptionsUpdate={() => void loadDynamicOptions(true)}
                onChange={(nextValue) => setChoiceFieldValue(field, nextValue)}
              />
            ) : (
              <Select
                mode={field.field_type === "multi_select" ? "multiple" : undefined}
                allowClear
                showSearch
                optionFilterProp="label"
                filterOption={field.field_type === "relation" ? false : true}
                loading={field.field_type === "relation" && !!loadingRelationFieldKeys[String(field.field_key || "")]}
                options={selectOptions}
                placeholder={field.placeholder || field.label}
                onSearch={field.field_type === "relation" ? (search) => { void loadPublicRelationOptions(field, search); } : undefined}
                onDropdownVisibleChange={field.field_type === "relation" ? (open) => {
                  if (open && selectOptions.length === 0) void loadPublicRelationOptions(field);
                } : undefined}
                onChange={(nextValue) => setChoiceFieldValue(field, nextValue)}
              />
            )}
          </Form.Item>
          {isOtherSelected ? (
            <Form.Item
              name={getChoiceOtherFieldKey(field)}
              rules={[{ required: true, message: `مقدار سایر ${field.label} را وارد کنید.` }]}
            >
              <Input placeholder={`مقدار سایر ${field.label}`} />
            </Form.Item>
          ) : null}
        </div>
      );
    }

    if (field.field_type === "checkbox") {
      return (
        <Form.Item
          key={field.field_key}
          name={field.field_key}
          valuePropName="checked"
          label={options?.showLabel === false ? undefined : field.label}
          required={isPublicFieldRequired(field)}
          rules={rules}
          extra={sharedExtra}
        >
          <input type="checkbox" />
        </Form.Item>
      );
    }

    if (field.field_type === "long_text") {
      return (
        <Form.Item key={field.field_key} name={field.field_key} label={options?.showLabel === false ? undefined : field.label} required={isPublicFieldRequired(field)} rules={rules} extra={sharedExtra}>
          <Input.TextArea rows={5} placeholder={field.placeholder || field.label} />
        </Form.Item>
      );
    }

    if (field.field_type === "date" || field.field_type === "time" || field.field_type === "datetime") {
      return (
        <Form.Item key={field.field_key} name={field.field_key} label={options?.showLabel === false ? undefined : field.label} required={isPublicFieldRequired(field)} rules={rules} extra={sharedExtra}>
          <PersianDatePicker
            className="webform-list-date-trigger"
            type={field.field_type === "date" ? "DATE" : field.field_type === "time" ? "TIME" : "DATETIME"}
            placeholder={field.placeholder || field.label}
          />
        </Form.Item>
      );
    }

    if (isPublicPriceWebFormField(field, publicForm?.targetModuleId)) {
      return (
        <Form.Item key={field.field_key} name={field.field_key} label={options?.showLabel === false ? undefined : field.label} required={isPublicFieldRequired(field)} rules={rules} extra={sharedExtra}>
          <InputNumber
            className="w-full persian-number"
            controls={false}
            stringMode
            inputMode="decimal"
            suffix={currencyLabel}
            placeholder={field.placeholder || field.label}
            formatter={(val, info) => formatNumericForInput(
              resolveFormatterSourceValue(info?.input, val),
              true,
            )}
            parser={(val) => normalizeNumericString(val)}
            onKeyDown={preventNonNumericKeyDown}
            onPaste={preventNonNumericPaste}
          />
        </Form.Item>
      );
    }

    const inputType = field.field_type === "phone" ? "tel" : field.field_type === "number" || field.field_type === "percentage" ? "number" : "text";
    const inputMode = field.field_type === "phone" ? "tel" : field.field_type === "number" || field.field_type === "percentage" ? "decimal" : "text";

    return (
      <Form.Item key={field.field_key} name={field.field_key} label={options?.showLabel === false ? undefined : field.label} required={isPublicFieldRequired(field)} rules={rules} extra={sharedExtra}>
        <Input type={inputType} inputMode={inputMode} placeholder={field.placeholder || field.label} />
      </Form.Item>
    );
  };

  const renderField = (field: WebFormFieldRecord, options?: { showHelp?: boolean; showLabel?: boolean }) => {
    if (field.is_hidden || isManagedHiddenPublicWebFormField(field, publicForm?.targetModuleId) || !isPublicFieldVisible(field)) return null;
    if (field.field_type === "relation" && publicForm?.accessScope !== "internal") return null;
    if (field.field_type === "image" || field.field_type === "file") {
      return renderAttachmentField(field, options);
    }
    if (field.field_type === "tags") {
      return renderTagsField(field, options);
    }
    if (isProgressWebFormField(field)) {
      return renderProgressField(field, options);
    }
    if (isSlideMode && ["select", "multi_select"].includes(field.field_type)) {
      return renderSlideChoiceField(field, options);
    }
    if (isSlideMode && ["text", "phone", "number", "percentage", "long_text", "date", "time", "datetime"].includes(field.field_type)) {
      return renderSlideTextLikeField(field, options);
    }
    return renderListModeField(field, options);
  };

  const buildSubmissionPayload = (values: Record<string, any>) => {
    const basePayload = { ...(publicForm?.config.default_record_values || {}) };
    const fieldPayload = (publicForm?.fields || []).reduce<Record<string, any>>((acc, field) => {
      if (isPublicWebFormCurrentEmployeeDefaultField(field, publicForm?.accessScope)) {
        if (currentEmployee?.id) {
          acc[field.field_key] = currentEmployee.id;
        }
        return acc;
      }
      const targetFieldKey = String(field.target_field_key || field.field_key || "").trim();
      if (targetFieldKey && publicFieldRuntimeStateMap[targetFieldKey]?.visible === false) {
        return acc;
      }
      const value = normalizePublicFieldValue(field, resolvePublicSubmissionRawValue(field, values), { forSubmission: true });
      if (value !== undefined) {
        acc[field.field_key] = normalizeEmptyPublicTargetValueForSave(field, publicForm?.targetModuleId, value);
      } else if (field.default_value !== undefined && field.default_value !== null) {
        const defaultValue = normalizePublicFieldValue(field, field.default_value, { forSubmission: true });
        acc[field.field_key] = normalizeEmptyPublicTargetValueForSave(field, publicForm?.targetModuleId, defaultValue);
      }
      return acc;
    }, basePayload);
    return ensurePublicModuleSystemDefaults(publicForm?.targetModuleId, fieldPayload);
  };

  const submitLegacyInquiry = async (values: Record<string, any>) => {
    const payload: Record<string, unknown> = {
      prefix: values.prefix || null,
      first_name: String(values.first_name || "").trim(),
      last_name: String(values.last_name || "").trim(),
      business_name: String(values.business_name || "").trim() || null,
      mobile_1: String(values.phone || "").trim() || null,
      lead_source: "web_form",
    };

    if (String(values.description || "").trim()) {
      payload.notes = String(values.description || "").trim();
    }

    let insertedRecord: Record<string, any> | null = null;
    let { data: inserted, error } = await supabase.from("customers").insert(payload).select("*").single();
    insertedRecord = inserted || null;

    if (error && error.code === "PGRST204") {
      const fallbackPayload = { ...payload } as Record<string, unknown>;
      const errText = String(error.message || "").toLowerCase();
      if (errText.includes("notes")) delete fallbackPayload.notes;
      if (errText.includes("lead_source")) delete fallbackPayload.lead_source;

      ({ data: inserted, error } = await supabase.from("customers").insert(fallbackPayload).select("*").single());
      insertedRecord = inserted || null;
    }

    if (error) throw error;

    try {
      const { runWorkflowsForEvent } = await import("../utils/workflowRuntime");
      await runWorkflowsForEvent({
        moduleId: "customers",
        event: "create",
        currentRecord: insertedRecord || (payload as Record<string, any>),
      });
    } catch (workflowError) {
      console.warn("Legacy inquiry workflow execution failed", workflowError);
    }
  };

  const handleSubmit = async (values: Record<string, any>) => {
    if (!publicForm) return;
    if (isSlideMode && currentSlideIndex < visibleFields.length - 1) {
      await goToNextSlide();
      return;
    }
    const completeValues = {
      ...form.getFieldsValue(true),
      ...values,
    };

    if (publicForm.accessScope === "internal" && !authUser) {
      navigate(loginRedirectUrl);
      return;
    }

    const needsCurrentEmployee = (publicForm.fields || []).some((field) =>
      isPublicWebFormCurrentEmployeeDefaultField(field, publicForm.accessScope)
    );
    if (needsCurrentEmployee && !currentEmployeeLoaded) {
      message.error("در حال بررسی کارمند مرتبط با حساب کاربری هستیم. چند لحظه بعد دوباره تلاش کنید.");
      return;
    }
    if (needsCurrentEmployee && !currentEmployee?.id) {
      message.error("حساب کاربری شما به هیچ کارمندی وصل نیست. ابتدا کاربر را در ماژول کارکنان به کارمند مرتبط کنید.");
      return;
    }

    setSubmitting(true);
    try {
      if (publicForm.mode === "legacy") {
        await submitLegacyInquiry(completeValues);
        setSubmissionSuccess({
          message: publicForm.config.success_message || "درخواست شما ثبت شد.",
          redirectUrl: String(publicForm.config.success_redirect_url || "").trim(),
        });
        return;
      }

      const submissionPayload = buildSubmissionPayload(completeValues);
      if (portalSurvey) {
        await portalSurvey.submit(submissionPayload);
        setSubmissionSuccess({ message: publicForm.config.success_message || "پاسخ شما ثبت شد.", redirectUrl: portalSurvey.backUrl });
        return;
      }
      const { data, error } = await supabase.rpc("submit_public_web_form", {
        p_slug: publicForm.slug,
        p_submission: submissionPayload,
        p_meta: {
          pathname: typeof window !== "undefined" ? window.location.pathname : null,
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
          theme_mode: isDarkMode ? "dark" : "light",
        },
        p_hostname: typeof window !== "undefined" ? window.location.hostname : null,
        p_access_token: accessToken || null,
      });

      if (error) throw error;

      const result = toRecord(data);
      const targetModuleId = String(result.target_module_id || publicForm.targetModuleId || "").trim();
      const targetRecord = toRecord(result.target_record);
      const recordAction = String(result.record_action || "created").trim();
      if (targetModuleId && Object.keys(targetRecord).length > 0 && ["created", "updated"].includes(recordAction)) {
        try {
          const { runWorkflowsForEvent } = await import("../utils/workflowRuntime");
          await runWorkflowsForEvent({
            moduleId: targetModuleId,
            event: recordAction === "updated" ? "upsert" : "create",
            currentRecord: targetRecord,
          });
        } catch (workflowError) {
          console.warn("Public web form workflow execution failed", workflowError);
        }
      }

      setSubmissionSuccess({
        message: String(result.success_message || publicForm.config.success_message || "درخواست شما ثبت شد."),
        redirectUrl: String(publicForm.config.success_redirect_url || "").trim(),
      });
    } catch (error: any) {
      if (String(error?.message || "").includes("WEB_FORM_AUTH_REQUIRED")) {
        navigate(loginRedirectUrl);
      } else if (String(error?.message || "").includes("WEB_FORM_ORG_ACCESS_DENIED")) {
        message.error("برای ثبت این فرم باید عضو فعال سازمان باشید.");
      } else {
        const debugInfo = {
          message: String(error?.message || ""),
          details: String(error?.details || ""),
          hint: String(error?.hint || ""),
          code: String(error?.code || ""),
        };
        console.error("Public web form submit failed", debugInfo, {
          slug: publicForm.slug,
          targetModuleId: publicForm.targetModuleId,
        });
        message.error(debugInfo.message || "ثبت فرم ناموفق بود.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const goToPreviousSlide = () => {
    if (!publicForm?.config.slide_allow_back) return;
    setCurrentSlideIndex((prev) => Math.max(0, prev - 1));
  };

  const goToNextSlide = async () => {
    if (!currentSlideField) return;
    try {
      await form.validateFields([currentSlideField.field_key]);
      if (currentSlideIndex >= visibleFields.length - 1) {
        form.submit();
        return;
      }
      setCurrentSlideIndex((prev) => Math.min(visibleFields.length - 1, prev + 1));
    } catch {
      // Validation feedback is handled by Ant Form.
    }
  };

  const handlePublicFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (!isSlideMode || !currentSlideField || submitting) return;
    if (event.key !== "Enter" || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.(".ant-select")) return;
    if (target?.tagName === "TEXTAREA" && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    void goToNextSlide();
  };

  const handleFormValuesChange = (changedValues: Record<string, any>) => {
    if (!isSlideMode || !publicForm?.config.slide_auto_advance || !currentSlideField) return;
    if (!Object.prototype.hasOwnProperty.call(changedValues, currentSlideField.field_key)) return;
    if (!["select", "checkbox"].includes(currentSlideField.field_type)) return;
    if (currentSlideField.field_type === "select" && changedValues[currentSlideField.field_key] === WEB_FORM_OTHER_VALUE) return;
    window.setTimeout(() => {
      void goToNextSlide();
    }, 140);
  };

  const startNewSubmission = () => {
    revokeAllLocalBlobUrls();
    setSubmissionSuccess(null);
    form.resetFields();
    form.setFieldsValue(initialFieldValues);
    setCurrentSlideIndex(0);
  };

  if (loading) {
    return <BrandLoadingScreen branding={branding} message="در حال بارگذاری وب‌فرم…" />;
  }

  if (!publicForm) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={pageStyle}>
        <Alert type="error" showIcon message={loadError || "فرم عمومی یافت نشد."} />
      </div>
    );
  }

  const requiresLogin = publicForm.accessScope === "internal" && !authUser;

  if (submissionSuccess) {
    const websiteButtonLabel = String(publicForm.config.success_website_label || "").trim() || "مشاهده سایت ما";
    const configuredWebsiteUrl = String(publicForm.config.success_website_url || "").trim();
    const websiteButtonHref = configuredWebsiteUrl
      ? ensureAbsoluteUrl(configuredWebsiteUrl)
      : (buildSocialHref("website", companySettings.website) || "");

    return (
      <main
        dir="rtl"
        className="flex min-h-screen items-center justify-center px-4 py-10"
        style={pageStyle}
      >
        <section
          className="w-full max-w-lg overflow-hidden rounded-[32px] border text-center shadow-[0_24px_80px_rgba(15,23,42,0.16)]"
          style={surfaceStyle}
        >
          <div
            className="relative overflow-hidden px-6 py-10 md:px-10"
            style={{ background: `linear-gradient(145deg, ${palette.secondary} 0%, ${palette.primary} 100%)` }}
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(255,255,255,0.2),transparent_32%),radial-gradient(circle_at_85%_0%,rgba(255,255,255,0.16),transparent_28%)]" />
            <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-white/15 text-6xl text-white shadow-lg backdrop-blur">
              <CheckCircleOutlined />
            </div>
          </div>
          <div className="px-6 py-9 md:px-10">
            {companySettings.logo_url ? (
              <ResilientImage
                src={companySettings.logo_url}
                preset="thumb"
                alt={appTitle}
                className="mx-auto -mt-16 mb-5 h-16 w-16 rounded-2xl bg-white object-contain p-2 shadow-lg"
                loading="lazy"
                decoding="async"
              />
            ) : null}
            <h1 className="text-2xl font-black" style={{ color: surfaceStyle.color }}>
              فرم با موفقیت ثبت شد
            </h1>
            <p className="mx-auto mt-3 max-w-md text-base leading-8" style={{ color: isDarkMode ? "rgba(255,255,255,0.74)" : "#4b5563" }}>
              {submissionSuccess.message}
            </p>
            <div
              className="mx-auto mt-6 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: isDarkMode ? "rgba(52,211,153,0.14)" : "#ecfdf5", color: isDarkMode ? "#6ee7b7" : "#047857" }}
            >
              <SafetyCertificateOutlined />
              ثبت شما دریافت شد و نیازی به ارسال دوباره نیست.
            </div>
            {submissionSuccess.redirectUrl ? (
              <p className="mt-5 text-sm" style={{ color: isDarkMode ? "rgba(255,255,255,0.6)" : "#6b7280" }}>
                تا چند لحظه دیگر به صفحهٔ بعد منتقل می‌شوید.
              </p>
            ) : (
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                {websiteButtonHref ? (
                  <Button
                    className="min-w-48"
                    type="primary"
                    size="large"
                    icon={<GlobalOutlined />}
                    href={websiteButtonHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ backgroundColor: palette.primary }}
                  >
                    {websiteButtonLabel}
                  </Button>
                ) : null}
                <Button
                  className="min-w-48"
                  type={websiteButtonHref ? "default" : "primary"}
                  size="large"
                  icon={<ReloadOutlined />}
                  onClick={startNewSubmission}
                  style={websiteButtonHref ? undefined : { backgroundColor: palette.primary }}
                >
                  ثبت فرم جدید
                </Button>
              </div>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 md:px-6 md:py-10" style={pageStyle}>
      <div className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="overflow-hidden rounded-[32px] border shadow-[0_24px_80px_rgba(15,23,42,0.16)]" style={surfaceStyle}>
          <div
            className="relative overflow-hidden px-6 py-8 md:px-10 md:py-10"
            style={{
              background: `linear-gradient(145deg, ${palette.secondary} 0%, ${palette.primary} 100%)`,
              color: "#fff",
            }}
          >
            <div
              className="absolute inset-0"
              style={{
                background: "radial-gradient(circle at 15% 20%, rgba(255,255,255,0.18), transparent 30%), radial-gradient(circle at 85% 0%, rgba(255,255,255,0.14), transparent 26%)",
              }}
            />
            <div className="relative flex flex-wrap items-start justify-between gap-6">
              <div className="max-w-2xl">
                <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                  <span className="h-2 w-2 rounded-full bg-white" />
                  {brandTitle}
                </div>
                <Title level={1} className="!mb-3 !text-white">
                  {headerTitle}
                </Title>
                {headerSubtitle ? (
                  <Paragraph className="!mb-0 !text-white/85">{headerSubtitle}</Paragraph>
                ) : null}
              </div>

              {companySettings.logo_url ? (
                <div className="rounded-3xl bg-white/10 p-3 backdrop-blur">
                  <ResilientImage
                    src={companySettings.logo_url}
                    preset="gallery"
                    alt={appTitle}
                    className="h-16 w-16 rounded-2xl object-contain md:h-20 md:w-20"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              ) : null}
            </div>
          </div>

          <div className="px-6 py-8 md:px-10">
            {requiresLogin ? (
              <Card
                bordered={false}
                className="rounded-[28px]"
                style={{
                  background: isDarkMode ? `${palette.darkBg}CC` : `${palette.primary}10`,
                  color: surfaceStyle.color,
                }}
              >
                <Space direction="vertical" size="middle" className="w-full">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20">
                      <LockOutlined style={{ color: isDarkMode ? "#fff" : palette.primary, fontSize: 20 }} />
                    </div>
                    <div>
                      <Title level={4} className="!mb-1" style={{ color: surfaceStyle.color }}>
                        این فرم داخلی است
                      </Title>
                      <Paragraph className="!mb-0" style={{ color: isDarkMode ? "rgba(255,255,255,0.75)" : "#4b5563" }}>
                        برای تکمیل این فرم باید وارد حساب کاربری شوید. بعد از ورود دوباره مستقیم به همین صفحه برمی‌گردید.
                      </Paragraph>
                    </div>
                  </div>
                  <Button type="primary" icon={<LoginOutlined />} onClick={() => navigate(loginRedirectUrl)} style={{ backgroundColor: palette.primary }}>
                    ورود و ادامه
                  </Button>
                </Space>
              </Card>
            ) : (
              <Form
                form={form}
                layout="vertical"
                className={`public-web-form ${isDarkMode ? "public-web-form--dark" : "public-web-form--light"}`}
                onFinish={handleSubmit}
                onKeyDown={handlePublicFormKeyDown}
                onValuesChange={handleFormValuesChange}
              >
                {isSlideMode && currentSlideField ? (
                  <div className="space-y-6">
                    {publicForm.config.slide_show_progress !== false ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-sm">
                          <span style={{ color: isDarkMode ? "rgba(255,255,255,0.72)" : "#6b7280" }}>
                            مرحله {currentSlideIndex + 1} از {visibleFields.length}
                          </span>
                          <span className="font-semibold" style={{ color: surfaceStyle.color }}>
                            {slideProgressPercent}%
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: isDarkMode ? `${palette.darkBorder}88` : "#e5e7eb" }}>
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${slideProgressPercent}%`,
                              background: `linear-gradient(90deg, ${palette.secondary} 0%, ${palette.primary} 100%)`,
                            }}
                          />
                        </div>
                      </div>
                    ) : null}

                    <div
                      key={currentSlideField.field_key}
                      className="rounded-[28px] border p-5 md:p-7"
                      style={{
                        borderColor: isDarkMode ? `${palette.darkBorder}` : `${palette.primary}22`,
                        background: isDarkMode ? `${palette.darkBg}BB` : `${palette.primary}08`,
                      }}
                    >
                      <div className="mb-5">
                        <Title level={3} className="!mb-2" style={{ color: surfaceStyle.color }}>
                          {currentSlideField.label}
                          {isPublicFieldRequired(currentSlideField) ? (
                            <span className="mr-1 align-middle text-base font-black text-red-500">*</span>
                          ) : null}
                        </Title>
                        {currentSlideField.help_text ? (
                          <Paragraph className="!mb-0" style={{ color: isDarkMode ? "rgba(255,255,255,0.72)" : "#6b7280" }}>
                            {currentSlideField.help_text}
                          </Paragraph>
                        ) : null}
                      </div>

                      {renderField(currentSlideField, { showHelp: false, showLabel: false })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <Button
                        icon={<ArrowRightOutlined />}
                        onClick={goToPreviousSlide}
                        disabled={currentSlideIndex === 0 || publicForm.config.slide_allow_back === false}
                        className="h-11 rounded-2xl px-5"
                      >
                        مرحله قبل
                      </Button>

                      <div className="flex items-center gap-3">
                        <div className="text-sm" style={{ color: isDarkMode ? "rgba(255,255,255,0.68)" : "#6b7280" }}>
                          {currentSlideIndex < visibleFields.length - 1 ? "پس از تکمیل این سؤال به مرحله بعد می‌روید." : "پس از این مرحله فرم ثبت می‌شود."}
                        </div>
                        <Button
                          type="primary"
                          onClick={() => void goToNextSlide()}
                          loading={submitting}
                          icon={currentSlideIndex < visibleFields.length - 1 ? <ArrowLeftOutlined /> : <CheckCircleOutlined />}
                          className="h-12 rounded-2xl px-8 text-base font-bold"
                          style={{ backgroundColor: palette.primary, boxShadow: `0 16px 34px ${palette.primary}33` }}
                        >
                          {currentSlideIndex < visibleFields.length - 1 ? "ادامه" : (publicForm.config.submit_label || "ثبت درخواست")}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid gap-3 md:grid-cols-2">
                      {visibleFields.map((field) => (
                        <div key={field.field_key} className={isWideField(field) ? "md:col-span-2" : ""}>
                          {renderField(field)}
                        </div>
                      ))}
                    </div>

                    <Button
                      type="primary"
                      htmlType="submit"
                      loading={submitting}
                      className="mt-2 h-12 rounded-2xl px-8 text-base font-bold"
                      style={{ backgroundColor: palette.primary, boxShadow: `0 16px 34px ${palette.primary}33` }}
                    >
                      {publicForm.config.submit_label || "ثبت درخواست"}
                    </Button>
                  </>
                )}
              </Form>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <Card className="rounded-[28px] border-0 shadow-[0_18px_48px_rgba(15,23,42,0.10)]" style={surfaceStyle}>
            <Text type="secondary">سازمان</Text>
            <Title level={4} className="!mt-2 !mb-3" style={{ color: surfaceStyle.color }}>
              {appTitle}
            </Title>
            {String(companySettings.address || "").trim() ? (
              <Paragraph className="!mb-0" style={{ color: isDarkMode ? "rgba(255,255,255,0.75)" : "#6b7280" }}>
                {companySettings.address}
              </Paragraph>
            ) : null}
          </Card>

          {contactItems.length > 0 ? (
            <Card className="rounded-[28px] border-0 shadow-[0_18px_48px_rgba(15,23,42,0.10)]" style={surfaceStyle}>
              <Title level={5} className="!mb-4" style={{ color: surfaceStyle.color }}>
                اطلاعات تماس
              </Title>
              <div className="space-y-3">
                {contactItems.map((item) => (
                  <a
                    key={item.key}
                    href={item.href}
                    target={item.href?.startsWith("http") ? "_blank" : undefined}
                    rel={item.href?.startsWith("http") ? "noopener noreferrer" : undefined}
                    className="block rounded-2xl border px-4 py-3 transition hover:-translate-y-[1px] hover:shadow-sm"
                    style={{
                      borderColor: isDarkMode ? `${palette.darkBorder}` : `${palette.primary}22`,
                      color: surfaceStyle.color,
                      backgroundColor: isDarkMode ? `${palette.darkBg}AA` : "#fff",
                    }}
                  >
                    <div className="text-xs" style={{ color: isDarkMode ? "rgba(255,255,255,0.6)" : "#9ca3af" }}>
                      {item.label}
                    </div>
                    <div className="mt-1 font-medium">{item.value}</div>
                  </a>
                ))}
              </div>
            </Card>
          ) : null}

        </div>
      </div>
    </div>
  );
};

export default InquiryForm;
