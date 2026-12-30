import { Input, InputNumber, Button, Space } from 'antd';
import { SearchOutlined, FilterOutlined } from '@ant-design/icons';
import { FieldType, FilterOperator, ModuleField } from '../types';

export const WORKFLOW_OPERATORS = {
  checklist_all_completed: 'همهٔ ردیف‌ها تکمیل شده‌اند',
  checklist_changed: 'چک‌لیست تغییر کرد',
  checklist_has_open: 'ردیف باز دارد',
  checklist_row_completed: 'ردیفی با این عنوان تکمیل شده است',
  checklist_row_became_completed: 'ردیفی با این عنوان همین حالا تکمیل شد',
  checklist_became_complete: 'همین حالا همهٔ ردیف‌ها تکمیل شدند',
  table_any: 'حداقل یک ردیف',
  table_all: 'همهٔ ردیف‌ها',
  eq: 'برابر است با',
  neq: 'برابر نیست با',
  contains: 'شامل است',
  not_contains: 'شامل نیست',
  starts_with: 'شروع می‌شود با',
  ends_with: 'پایان می‌یابد با',
  gt: 'بزرگ‌تر از',
  gte: 'بزرگ‌تر/مساوی',
  lt: 'کوچک‌تر از',
  lte: 'کوچک‌تر/مساوی',
  after_date: 'بعد از این روز باشد',
  before_date: 'قبل از این روز باشد',
  after_today: 'بعد از امروز باشد',
  before_today: 'قبل از امروز باشد',
  today_or_after: 'امروز و بعد از امروز باشد',
  today_or_before: 'امروز و قبل از امروز باشد',
  in: 'در بین',
  not_in: 'خارج از',
  is_true: 'فعال باشد',
  is_false: 'غیرفعال باشد',
  is_null: 'خالی باشد',
  not_null: 'خالی نباشد',
  changed: 'تغییر کرد',
  changed_from: 'تغییر کرد از',
  changed_to: 'تغییر کرد به',
  is_today: 'امروز باشد',
  is_yesterday: 'دیروز باشد',
  is_tomorrow: 'فردا باشد',
  is_friday: 'جمعه باشد',
  is_official_holiday: 'تعطیل رسمی باشد',
  occasion_eq: 'برابر با کدام مناسبت باشد',
  occasion_neq: 'نابرابر با کدام مناسبت باشد',
  occasion_contains: 'شامل کدام مناسبت(ها) باشد',
  occasion_not_contains: 'شامل کدام مناسبت(ها) نباشد',
  days_before_occasion: 'چند روز قبل از کدام مناسبت باشد',
  is_this_week: 'همین هفته باشد',
  is_last_week: 'هفته گذشته باشد',
  is_this_month: 'همین ماه باشد',
  is_last_month: 'ماه گذشته باشد',
  day_of_month_eq: 'روز چندم ماه باشد',
  day_of_month_neq: 'روز چندم ماه نباشد',
  day_of_week_eq: 'روز چندم هفته باشد',
  day_of_week_neq: 'روز چندم هفته نباشد',
  days_passed_gt: 'بیشتر از چند روز گذشته باشد',
  days_passed_lt: 'کمتر از چند روز گذشته باشد',
  days_remaining_gt: 'بیشتر از چند روز مانده باشد',
  days_remaining_lt: 'کمتر از چند روز مانده باشد',
  hours_passed_gt: 'بیشتر از چند ساعت گذشته باشد',
  hours_passed_lt: 'کمتر از چند ساعت گذشته باشد',
  hours_remaining_gt: 'بیشتر از چند ساعت مانده باشد',
  hours_remaining_lt: 'کمتر از چند ساعت مانده باشد',
  jalali_month_in: 'شامل کدام ماه‌(ها) باشد',
  jalali_month_not_in: 'شامل کدام ماه‌(ها) نباشد',
  date_between: 'بین این دو تاریخ باشد',
  datetime_between: 'بین این دو تاریخ/زمان باشد',
  time_between: 'بین این دو ساعت باشد',
  multi_count_gt: 'بیشتر از چه تعداد انتخاب شده باشد',
  multi_count_lt: 'کمتر از چه تعداد انتخاب شده باشد',
} as const;

Object.assign(WORKFLOW_OPERATORS as Record<string, string>, {
  in: 'شامل یکی از',
  not_in: 'شامل هیچ‌یک از',
  is_true: 'فعال باشد',
  is_false: 'غیرفعال باشد',
  days_passed_eq: 'چند روز گذشته باشد',
  days_remaining_eq: 'چند روز مانده باشد',
});

export type WorkflowOperator =
  | keyof typeof WORKFLOW_OPERATORS
  | 'days_passed_eq'
  | 'days_remaining_eq'
  | 'occasion_eq'
  | 'occasion_neq'
  | 'occasion_contains'
  | 'occasion_not_contains'
  | 'days_before_occasion';

const baseTextOperators: WorkflowOperator[] = [
  'contains',
  'not_contains',
  'starts_with',
  'ends_with',
  'eq',
  'neq',
  'changed',
  'changed_from',
  'changed_to',
  'is_null',
  'not_null',
];

const baseNumericOperators: WorkflowOperator[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'changed',
  'changed_from',
  'changed_to',
  'is_null',
  'not_null',
];

const baseSelectOperators: WorkflowOperator[] = [
  'eq',
  'neq',
  'in',
  'not_in',
  'changed',
  'changed_from',
  'changed_to',
  'is_null',
  'not_null',
];

const multiValueSelectOperators: WorkflowOperator[] = [
  ...baseSelectOperators,
  'multi_count_gt',
  'multi_count_lt',
];

const baseBooleanOperators: WorkflowOperator[] = ['is_true', 'is_false'];

const baseDateOperators: WorkflowOperator[] = [
  'eq',
  'neq',
  'after_date',
  'before_date',
  'after_today',
  'before_today',
  'today_or_after',
  'today_or_before',
  'changed',
  'changed_from',
  'changed_to',
  'is_today',
  'is_yesterday',
  'is_tomorrow',
  'is_this_week',
  'is_last_week',
  'is_this_month',
  'is_last_month',
  'is_friday',
  'is_official_holiday',
  'occasion_eq',
  'occasion_neq',
  'occasion_contains',
  'occasion_not_contains',
  'days_before_occasion',
  'day_of_month_eq',
  'day_of_month_neq',
  'day_of_week_eq',
  'day_of_week_neq',
  'days_passed_eq',
  'days_passed_gt',
  'days_passed_lt',
  'days_remaining_eq',
  'days_remaining_gt',
  'days_remaining_lt',
  'jalali_month_in',
  'jalali_month_not_in',
  'date_between',
  'is_null',
  'not_null',
];

const baseTimeOperators: WorkflowOperator[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'changed',
  'changed_from',
  'changed_to',
  'hours_passed_gt',
  'hours_passed_lt',
  'hours_remaining_gt',
  'hours_remaining_lt',
  'time_between',
  'is_null',
  'not_null',
];

const baseDateTimeOperators: WorkflowOperator[] = [
  'eq',
  'neq',
  'after_date',
  'before_date',
  'after_today',
  'before_today',
  'today_or_after',
  'today_or_before',
  'changed',
  'changed_from',
  'changed_to',
  'is_today',
  'is_yesterday',
  'is_tomorrow',
  'is_this_week',
  'is_last_week',
  'is_this_month',
  'is_last_month',
  'is_friday',
  'is_official_holiday',
  'occasion_eq',
  'occasion_neq',
  'occasion_contains',
  'occasion_not_contains',
  'days_before_occasion',
  'day_of_month_eq',
  'day_of_month_neq',
  'day_of_week_eq',
  'day_of_week_neq',
  'days_passed_eq',
  'days_passed_gt',
  'days_passed_lt',
  'days_remaining_eq',
  'days_remaining_gt',
  'days_remaining_lt',
  'hours_passed_gt',
  'hours_passed_lt',
  'hours_remaining_gt',
  'hours_remaining_lt',
  'jalali_month_in',
  'jalali_month_not_in',
  'datetime_between',
  'is_null',
  'not_null',
];

export const getWorkflowOperatorsForField = (field?: ModuleField | null): WorkflowOperator[] => {
  if (!field) return ['eq'];

  switch (field.type) {
    case FieldType.CHECKBOX:
      return baseBooleanOperators;
    case FieldType.NUMBER:
    case FieldType.PRICE:
    case FieldType.PERCENTAGE:
    case FieldType.STOCK:
      return baseNumericOperators;
    case FieldType.SELECT:
    case FieldType.STATUS:
    case FieldType.RELATION:
    case FieldType.USER:
      return baseSelectOperators;
    case FieldType.MULTI_RELATION:
    case FieldType.MULTI_SELECT:
    case FieldType.CHECKLIST:
    case FieldType.TAGS:
      return multiValueSelectOperators;
    case FieldType.DATE:
      return baseDateOperators;
    case FieldType.TIME:
      return baseTimeOperators;
    case FieldType.DATETIME:
      return baseDateTimeOperators;
    case FieldType.LINK:
    case FieldType.INSTAGRAM:
    case FieldType.PHONE:
    case FieldType.TEXT:
    case FieldType.LONG_TEXT:
    case FieldType.SUPER_LONG_TEXT:
    default:
      return baseTextOperators;
  }
};

export const getWorkflowOperatorOptions = (field?: ModuleField | null) =>
  getWorkflowOperatorsForField(field).map((op) => ({
    label: (WORKFLOW_OPERATORS as Record<string, string>)[op],
    value: op,
  }));

export const checklistWorkflowOperators = ([
  'checklist_all_completed', 'checklist_has_open', 'checklist_row_completed',
  'checklist_became_complete', 'checklist_row_became_completed', 'is_null', 'not_null', 'checklist_changed',
] satisfies WorkflowOperator[]).map(value => ({ value, label: WORKFLOW_OPERATORS[value] }));

export const getDefaultWorkflowOperator = (field?: ModuleField | null): WorkflowOperator => {
  const options = getWorkflowOperatorsForField(field);
  return options[0] || 'eq';
};

export const workflowOperatorNeedsValue = (operator?: string) => {
  return ![
    'is_true',
    'is_false',
    'is_null',
    'not_null',
    'changed',
    'checklist_all_completed',
    'checklist_has_open',
    'checklist_changed',
    'checklist_became_complete',
    'is_today',
    'after_today',
    'before_today',
    'today_or_after',
    'today_or_before',
    'is_yesterday',
    'is_tomorrow',
    'is_friday',
    'is_official_holiday',
    'is_this_week',
    'is_last_week',
    'is_this_month',
    'is_last_month',
  ].includes(String(operator || ''));
};

export const workflowOperatorNumericValue = (operator?: string) => {
  return [
    'days_passed_eq',
    'days_passed_gt',
    'days_passed_lt',
    'days_remaining_eq',
    'days_remaining_gt',
    'days_remaining_lt',
    'hours_passed_gt',
    'hours_passed_lt',
    'hours_remaining_gt',
    'hours_remaining_lt',
    'day_of_month_eq',
    'day_of_month_neq',
    'day_of_week_eq',
    'day_of_week_neq',
    'multi_count_gt',
    'multi_count_lt',
  ].includes(String(operator || ''));
};

export const normalizeWorkflowValueByFieldType = (field: ModuleField | undefined, value: any) => {
  if (!field) return value;
  if (value === undefined) return value;
  if (value === null) return null;

  if (
    field.type === FieldType.MULTI_SELECT
    || field.type === FieldType.MULTI_RELATION
    || field.type === FieldType.CHECKLIST
    || field.type === FieldType.TAGS
  ) {
    return Array.isArray(value) ? value : value ? [value] : [];
  }

  if ([FieldType.NUMBER, FieldType.PRICE, FieldType.PERCENTAGE, FieldType.STOCK].includes(field.type)) {
    const parsed = parseFloat(String(value).replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (field.type === FieldType.CHECKBOX) {
    if (typeof value === 'boolean') return value;
    const normalized = String(value).toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return !!value;
  }

  return value;
};


// نگاشت نوع فیلد به عملگر پیش‌فرض
export const getMessageForOperator = (op: FilterOperator) => {
    switch(op) {
        case FilterOperator.CONTAINS: return 'شامل';
        case FilterOperator.EQUALS: return 'برابر با';
        case FilterOperator.GREATER_THAN: return 'بزرگتر از';
        case FilterOperator.LESS_THAN: return 'کوچکتر از';
        default: return '';
    }
};

// تابع اصلی که پراپرتی‌های سرچ ستون جدول رو می‌سازه
export const getColumnSearchProps = (
  field: any, 
  handleSearch: (selectedKeys: any[], confirm: () => void, dataIndex: string) => void,
  handleReset: (clearFilters: () => void) => void
) => {
  
  // 1. جستجوی متنی (Text, Email, Phone)
  if ([FieldType.TEXT, FieldType.PHONE, FieldType.INSTAGRAM].includes(field.type)) {
    return {
      filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters }: any) => (
        <div style={{ padding: 8 }} onKeyDown={(e) => e.stopPropagation()}>
          <Input
            placeholder={`جستجو در ${field.labels.fa}`}
            value={selectedKeys[0]}
            onChange={(e) => setSelectedKeys(e.target.value ? [e.target.value] : [])}
            onPressEnter={() => handleSearch(selectedKeys, confirm, field.key)}
            style={{ marginBottom: 8, display: 'block' }}
          />
          <Space>
            <Button
              type="primary"
              onClick={() => handleSearch(selectedKeys, confirm, field.key)}
              icon={<SearchOutlined />}
              size="small"
              style={{ width: 90 }}
            >
              جستجو
            </Button>
            <Button onClick={() => clearFilters && handleReset(clearFilters)} size="small" style={{ width: 90 }}>
              پاک کردن
            </Button>
          </Space>
        </div>
      ),
      filterIcon: (filtered: boolean) => (
        <SearchOutlined style={{ color: filtered ? 'rgb(var(--brand-500-rgb))' : undefined }} />
      ),
      onFilter: (value: any, record: any) =>
        record[field.key]?.toString().toLowerCase().includes((value as string).toLowerCase()),
    };
  }

  // 2. جستجوی بازه‌ای (Price, Number, Stock)
  if ([FieldType.PRICE, FieldType.NUMBER, FieldType.STOCK].includes(field.type)) {
    return {
      filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters }: any) => (
        <div style={{ padding: 8, width: 250 }}>
          <div className="flex gap-2 mb-2">
              <InputNumber
                placeholder="از"
                value={selectedKeys[0]}
                onChange={(v) => setSelectedKeys([v, selectedKeys[1]])}
                style={{ width: '100%' }}
              />
              <InputNumber
                placeholder="تا"
                value={selectedKeys[1]}
                onChange={(v) => setSelectedKeys([selectedKeys[0], v])}
                style={{ width: '100%' }}
              />
          </div>
          <Space>
            <Button type="primary" onClick={() => handleSearch(selectedKeys, confirm, field.key)} size="small">اعمال</Button>
            <Button onClick={() => clearFilters && handleReset(clearFilters)} size="small">حذف</Button>
          </Space>
        </div>
      ),
      filterIcon: (filtered: boolean) => <FilterOutlined style={{ color: filtered ? 'rgb(var(--brand-500-rgb))' : undefined }} />,
      // نکته: فیلترینگ کلاینت‌ساید برای دمو (در عمل این باید سمت سرور انجام بشه)
      onFilter: (_value: any, _record: any) => true, 
    };
  }

  // 3. جستجوی انتخابی (Select, Status, Relation)
  if ([FieldType.SELECT, FieldType.STATUS, FieldType.RELATION].includes(field.type)) {
    return {
      filters: field.options?.map((opt: any) => ({ text: opt.label, value: opt.value })),
      filterSearch: true, // قابلیت سرچ در لیست دراپ‌داون
      onFilter: (value: any, record: any) => record[field.key] === value,
      filterIcon: (filtered: boolean) => <FilterOutlined style={{ color: filtered ? 'rgb(var(--brand-500-rgb))' : undefined }} />,
    };
  }
  
  return {};
};
