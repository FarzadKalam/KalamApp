import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  DownloadOutlined,
  FileExcelOutlined,
  HistoryOutlined,
  InboxOutlined,
  ReloadOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { supabase } from '../supabaseClient';
import { MODULES } from '../moduleRegistry';
import { fetchCurrentUserRolePermissions, type PermissionMap } from '../utils/permissions';
import {
  generateSqlServerExtractorScript,
  getSoftwarePresetById,
  IRANIAN_SOFTWARE_PRESETS,
  MIGRATION_MODULE_LABELS_FA,
  type MigrationTargetModuleId,
} from '../utils/iranianSoftwareMigrationPresets';
import {
  type BinaryBackupNotice,
  exportTableToUtf8Csv,
  type ParsedMigrationTable,
  parseMigrationFile,
} from '../utils/migrationFileParsers';
import ExcelImportWizard, { type MigrationJobSummary } from '../components/moduleList/ExcelImportWizard';
import { safeJalaliFormat, toPersianNumber } from '../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../utils/errorMessageFa';

const { Title, Text, Paragraph } = Typography;

type MigrationJobRow = {
  id: string;
  source_software: string;
  source_format: string;
  target_module: string;
  file_name: string | null;
  file_size_bytes: number;
  total_rows: number;
  inserted_rows: number;
  updated_rows: number;
  skipped_rows: number;
  failed_rows: number;
  status: string;
  error_samples: string[] | null;
  created_at: string;
};

const TARGET_MODULE_IDS: MigrationTargetModuleId[] = [
  'products',
  'customers',
  'suppliers',
  'invoices',
  'purchase_invoices',
  'chart_of_accounts',
];

const CATEGORY_LABELS_FA: Record<string, { label: string; color: string }> = {
  accounting: { label: 'حسابداری', color: 'blue' },
  retail: { label: 'فروشگاهی', color: 'cyan' },
  cloud: { label: 'ابری', color: 'purple' },
  general: { label: 'عمومی', color: 'default' },
};

const JOB_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: 'در صف', color: 'default' },
  running: { label: 'در حال اجرا', color: 'processing' },
  completed: { label: 'تکمیل‌شده', color: 'success' },
  partial: { label: 'تکمیل ناقص', color: 'warning' },
  failed: { label: 'ناموفق', color: 'error' },
  canceled: { label: 'متوقف‌شده', color: 'default' },
};

const downloadTextFile = (content: string, fileName: string, mime = 'text/plain;charset=utf-8;') => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const DataMigrationHubPage: React.FC = () => {
  const { message } = App.useApp();

  const [loading, setLoading] = useState(true);
  const [permissions, setPermissions] = useState<PermissionMap | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('mahak');
  const [moduleCounts, setModuleCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<MigrationJobRow[]>([]);
  const [jobsUnavailable, setJobsUnavailable] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [activeModuleId, setActiveModuleId] = useState<MigrationTargetModuleId>('products');

  // Tab 2: Database file preview & converter
  const [converterEncoding, setConverterEncoding] = useState<'utf-8' | 'windows-1256'>('utf-8');
  const [converterFile, setConverterFile] = useState<File | null>(null);
  const [converterParsing, setConverterParsing] = useState(false);
  const [converterTables, setConverterTables] = useState<ParsedMigrationTable[]>([]);
  const [converterFormat, setConverterFormat] = useState<string>('');
  const [converterSelectedTable, setConverterSelectedTable] = useState<string>('');
  const [converterNotice, setConverterNotice] = useState<BinaryBackupNotice | null>(null);
  const [converterWarnings, setConverterWarnings] = useState<string[]>([]);
  const [converterTargetModule, setConverterTargetModule] = useState<MigrationTargetModuleId>('products');

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('erp:breadcrumb', {
        detail: { moduleTitle: 'ابزارها', moduleId: 'tools', recordName: 'مهاجرت و ورود اطلاعات' },
      }),
    );
    return () => {
      window.dispatchEvent(new CustomEvent('erp:breadcrumb', { detail: null }));
    };
  }, []);

  const loadModuleCounts = useCallback(async () => {
    const entries = await Promise.all(
      TARGET_MODULE_IDS.map(async (modId) => {
        const table = MODULES[modId]?.table;
        if (!table) return [modId, 0] as const;
        try {
          const { count, error } = await supabase
            .from(table)
            .select('id', { count: 'exact', head: true });
          if (error) return [modId, 0] as const;
          return [modId, count ?? 0] as const;
        } catch {
          return [modId, 0] as const;
        }
      }),
    );
    setModuleCounts(Object.fromEntries(entries));
  }, []);

  const loadJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const { data, error } = await supabase
        .from('data_migration_jobs')
        .select(
          'id, source_software, source_format, target_module, file_name, file_size_bytes, total_rows, inserted_rows, updated_rows, skipped_rows, failed_rows, status, error_samples, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        const code = String((error as any)?.code || '');
        if (code === '42P01' || String(error.message || '').toLowerCase().includes('data_migration_jobs')) {
          setJobsUnavailable(true);
          setJobs([]);
          return;
        }
        throw error;
      }
      setJobsUnavailable(false);
      setJobs((data || []) as MigrationJobRow[]);
    } catch {
      setJobsUnavailable(true);
      setJobs([]);
    } finally {
      setLoadingJobs(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        const perms = await fetchCurrentUserRolePermissions(supabase);
        if (!active) return;
        setPermissions(perms);
        await Promise.all([loadModuleCounts(), loadJobs()]);
      } catch (err) {
        if (active) {
          message.error(toFaErrorMessage(err, 'بارگذاری صفحه مهاجرت اطلاعات ناموفق بود.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadJobs, loadModuleCounts, message]);

  const selectedPreset = useMemo(
    () => getSoftwarePresetById(selectedPresetId) || IRANIAN_SOFTWARE_PRESETS[0],
    [selectedPresetId],
  );

  const latestJobByModule = useMemo(() => {
    const map = new Map<string, MigrationJobRow>();
    for (const job of jobs) {
      if (!map.has(job.target_module)) {
        map.set(job.target_module, job);
      }
    }
    return map;
  }, [jobs]);

  const handleDownloadExtractor = useCallback(
    (softwareId: string) => {
      const script = generateSqlServerExtractorScript(softwareId);
      downloadTextFile(`\uFEFF${script}`, `extract-${softwareId || 'accounting'}.ps1`, 'text/plain;charset=utf-8;');
      message.success('اسکریپت استخراج امن فقط‌خواندنی دانلود شد.');
    },
    [message],
  );

  const openImporterForModule = useCallback(
    (modId: MigrationTargetModuleId) => {
      if (!MODULES[modId]) {
        message.error('ماژول مقصد در دسترس نیست.');
        return;
      }
      setActiveModuleId(modId);
      setWizardOpen(true);
    },
    [message],
  );

  const handleJobCompleted = useCallback(
    (_summary: MigrationJobSummary) => {
      void Promise.all([loadModuleCounts(), loadJobs()]);
    },
    [loadJobs, loadModuleCounts],
  );

  const parseConverterFile = useCallback(
    async (file: File, encoding: 'utf-8' | 'windows-1256') => {
      setConverterParsing(true);
      setConverterNotice(null);
      setConverterWarnings([]);
      try {
        const parsed = await parseMigrationFile(file, encoding);
        setConverterFormat(parsed.format.toUpperCase());
        setConverterTables(parsed.tables);
        setConverterNotice(parsed.binaryBackupNotice || null);
        setConverterWarnings(parsed.warnings || []);
        const firstNonEmpty = parsed.tables.find((t) => t.rowCount > 0) || parsed.tables[0];
        setConverterSelectedTable(firstNonEmpty?.name || '');
        if (!parsed.binaryBackupNotice && parsed.tables.length === 0) {
          message.warning('جدول قابل پیش‌نمایشی در این فایل پیدا نشد.');
        }
      } catch (err) {
        setConverterTables([]);
        setConverterSelectedTable('');
        message.error(toFaErrorMessage(err, 'خواندن فایل دیتابیس ناموفق بود.'));
      } finally {
        setConverterParsing(false);
      }
    },
    [message],
  );

  const activeConverterTable = useMemo(
    () => converterTables.find((t) => t.name === converterSelectedTable) || converterTables[0] || null,
    [converterSelectedTable, converterTables],
  );

  const previewColumns = useMemo<ColumnsType<Record<string, string>>>(() => {
    if (!activeConverterTable) return [];
    return activeConverterTable.headers.slice(0, 12).map((header, idx) => ({
      title: header || `ستون ${toPersianNumber(idx + 1)}`,
      dataIndex: `__col_${idx}`,
      key: `__col_${idx}`,
      ellipsis: true,
      width: 160,
    }));
  }, [activeConverterTable]);

  const previewRows = useMemo(() => {
    if (!activeConverterTable) return [];
    return activeConverterTable.matrix.slice(1, 11).map((row, rowIndex) => {
      const obj: Record<string, string> = { __key: `r-${rowIndex}` };
      activeConverterTable.headers.slice(0, 12).forEach((_, colIndex) => {
        obj[`__col_${colIndex}`] = String(row[colIndex] ?? '');
      });
      return obj;
    });
  }, [activeConverterTable]);

  const jobColumns = useMemo<ColumnsType<MigrationJobRow>>(
    () => [
      {
        title: 'تاریخ',
        dataIndex: 'created_at',
        key: 'created_at',
        width: 150,
        render: (val) => (val ? safeJalaliFormat(val, 'YYYY/MM/DD HH:mm') : '-'),
      },
      {
        title: 'نرم‌افزار مبدأ',
        dataIndex: 'source_software',
        key: 'source_software',
        width: 140,
        render: (val) => getSoftwarePresetById(val)?.nameFa || val || 'عمومی',
      },
      {
        title: 'ماژول مقصد',
        dataIndex: 'target_module',
        key: 'target_module',
        width: 160,
        render: (val) =>
          MIGRATION_MODULE_LABELS_FA[val as MigrationTargetModuleId] || MODULES[val]?.titles?.fa || val,
      },
      {
        title: 'فایل / فرمت',
        key: 'file',
        render: (_, row) => (
          <div className="min-w-0">
            <div className="truncate max-w-[220px] font-medium">{row.file_name || '-'}</div>
            <Tag className="!mt-0.5">{String(row.source_format || '').toUpperCase() || '-'}</Tag>
          </div>
        ),
      },
      {
        title: 'آمار ردیف‌ها',
        key: 'counts',
        width: 240,
        render: (_, row) => (
          <Space size={[4, 4]} wrap>
            <Tag>کل: {toPersianNumber(row.total_rows || 0)}</Tag>
            <Tag color="green">جدید: {toPersianNumber(row.inserted_rows || 0)}</Tag>
            <Tag color="blue">بروزرسانی: {toPersianNumber(row.updated_rows || 0)}</Tag>
            <Tag color="default">تکراری: {toPersianNumber(row.skipped_rows || 0)}</Tag>
            {row.failed_rows > 0 && <Tag color="red">خطا: {toPersianNumber(row.failed_rows)}</Tag>}
          </Space>
        ),
      },
      {
        title: 'وضعیت',
        dataIndex: 'status',
        key: 'status',
        width: 120,
        render: (status) => {
          const meta = JOB_STATUS_META[status] || { label: status || '-', color: 'default' };
          return <Tag color={meta.color}>{meta.label}</Tag>;
        },
      },
    ],
    [],
  );

  const canImportModule = (modId: MigrationTargetModuleId) => {
    if (!MODULES[modId]) return false;
    return permissions?.[modId]?.edit !== false;
  };

  if (loading) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto animate-fadeIn">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 p-6 min-h-[70vh] space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Title level={3} className="!mb-1">
              <SwapOutlined className="ml-2 text-leather-600" />
              هاب مهاجرت و ورود اطلاعات
            </Title>
            <Text className="text-gray-500">
              انتقال گام‌به‌گام و ایمن اطلاعات از نرم‌افزارهای ایرانی (محک، سپیدار، هلو، باران، حسابفا، دشت و...) و فایل‌های دیتابیس به تازه‌سیستم
            </Text>
          </div>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => void Promise.all([loadModuleCounts(), loadJobs()])}
          >
            بروزرسانی وضعیت
          </Button>
        </div>

        <Tabs
          defaultActiveKey="wizard"
          items={[
            {
              key: 'wizard',
              label: (
                <span>
                  <CloudUploadOutlined className="ml-1.5" />
                  ویزارد مهاجرت از نرم‌افزارها
                </span>
              ),
              children: (
                <div className="space-y-6">
                  {/* Step 1: Software preset cards */}
                  <Card
                    title="گام ۱: نرم‌افزار مبدأ خود را انتخاب کنید"
                    className="rounded-2xl"
                  >
                    <Row gutter={[12, 12]}>
                      {IRANIAN_SOFTWARE_PRESETS.map((preset) => {
                        const active = preset.id === selectedPreset.id;
                        const cat = CATEGORY_LABELS_FA[preset.category] || CATEGORY_LABELS_FA.general;
                        return (
                          <Col xs={24} sm={12} lg={8} xl={6} key={preset.id}>
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => setSelectedPresetId(preset.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedPresetId(preset.id);
                                }
                              }}
                              className={`h-full cursor-pointer rounded-2xl border p-4 transition-all ${
                                active
                                  ? 'border-leather-600 bg-leather-50/50 dark:bg-leather-900/20 shadow-sm ring-1 ring-leather-600/30'
                                  : 'border-gray-200 dark:border-gray-700 hover:border-leather-400'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2 mb-1.5">
                                <span className="font-bold text-base text-gray-800 dark:text-gray-100">
                                  {preset.nameFa}
                                </span>
                                <Tag color={cat.color} className="!m-0">
                                  {cat.label}
                                </Tag>
                              </div>
                              <div className="text-xs text-gray-500 leading-5 mb-3">
                                {preset.shortDescription}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {preset.supportedFormats.map((fmt) => (
                                  <Tag key={fmt} className="!m-0 text-[11px]">
                                    {fmt}
                                  </Tag>
                                ))}
                              </div>
                            </div>
                          </Col>
                        );
                      })}
                    </Row>
                  </Card>

                  {/* Step 2: Export instructions + SQL Server extractor */}
                  <Card
                    title={`گام ۲: راهنمای گرفتن خروجی امن از «${selectedPreset.nameFa}»`}
                    className="rounded-2xl"
                    extra={
                      selectedPreset.defaultCurrencyConversion === 'irr_to_irt' ? (
                        <Tag color="gold">پیش‌فرض: تبدیل خودکار ریال به تومان (÷۱۰)</Tag>
                      ) : selectedPreset.defaultCurrencyConversion === 'irt_to_irr' ? (
                        <Tag color="blue">پیش‌فرض: تبدیل تومان به ریال (×۱۰)</Tag>
                      ) : (
                        <Tag>بدون تبدیل واحد پولی پیش‌فرض</Tag>
                      )
                    }
                  >
                    <ol className="list-decimal pr-5 space-y-2 text-sm text-gray-700 dark:text-gray-200 leading-7">
                      {selectedPreset.exportStepsFa.map((stepText, idx) => (
                        <li key={idx}>{stepText}</li>
                      ))}
                    </ol>
                    {selectedPreset.supportsSqlServerExtractor && (
                      <Alert
                        type="info"
                        showIcon
                        className="mt-4"
                        message="دیتابیس حجیم یا فایل بکاپ SQL Server (.bak / .mdf) دارید؟"
                        description="فایل‌های باینری .bak مستقیم در مرورگر باز نمی‌شوند تا امنیت داده‌ها حفظ شود. می‌توانید اسکریپت PowerShell فقط‌خواندنی (Read-Only) را دانلود کنید، روی سیستم دارای SQL Server اجرا نمایید و فایل‌های CSV/UTF-8 تولیدشده را بدون هیچ تغییری در اطلاعات اصلی اینجا بارگذاری کنید."
                        action={
                          <Button
                            type="primary"
                            icon={<DownloadOutlined />}
                            className="bg-leather-600 hover:!bg-leather-500 border-none"
                            onClick={() => handleDownloadExtractor(selectedPreset.id)}
                          >
                            دانلود اسکریپت استخراج امن (.ps1)
                          </Button>
                        }
                      />
                    )}
                  </Card>

                  {/* Step 3: Ordered module checklist */}
                  <Card
                    title="گام ۳: ترتیب پیشنهادی انتقال بخش‌ها به تازه‌سیستم"
                    className="rounded-2xl"
                  >
                    <Paragraph className="text-xs text-gray-500 mb-4">
                      برای جلوگیری از خطای ارتباط بین رکوردها (مثلاً فاکتور بدون مشتری یا کالا)، اطلاعات را به ترتیب زیر وارد کنید.
                    </Paragraph>
                    <div className="space-y-3">
                      {selectedPreset.recommendedOrder.map((modId, index) => {
                        const allowed = canImportModule(modId);
                        const currentCount = moduleCounts[modId] ?? 0;
                        const lastJob = latestJobByModule.get(modId);
                        const jobMeta = lastJob
                          ? JOB_STATUS_META[lastJob.status] || { label: lastJob.status, color: 'default' }
                          : null;
                        return (
                          <div
                            key={modId}
                            className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-leather-600/10 text-leather-700 dark:text-leather-300 font-bold flex items-center justify-center shrink-0">
                                {toPersianNumber(index + 1)}
                              </div>
                              <div>
                                <div className="font-bold text-gray-800 dark:text-gray-100">
                                  {MIGRATION_MODULE_LABELS_FA[modId] || modId}
                                </div>
                                <Space size={[6, 4]} wrap className="mt-1">
                                  <Badge
                                    status={currentCount > 0 ? 'success' : 'default'}
                                    text={`تعداد فعلی در سازمان: ${toPersianNumber(currentCount)}`}
                                  />
                                  {lastJob && jobMeta && (
                                    <Tag color={jobMeta.color} icon={lastJob.status === 'completed' ? <CheckCircleOutlined /> : undefined}>
                                      آخرین ورود: {jobMeta.label} ({toPersianNumber(lastJob.inserted_rows)} جدید)
                                    </Tag>
                                  )}
                                </Space>
                              </div>
                            </div>
                            <Button
                              type="primary"
                              icon={<FileExcelOutlined />}
                              disabled={!allowed}
                              className={allowed ? 'bg-leather-600 hover:!bg-leather-500 border-none' : ''}
                              onClick={() => openImporterForModule(modId)}
                            >
                              {allowed ? 'شروع ورود این بخش' : 'بدون دسترسی ویرایش'}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                </div>
              ),
            },
            {
              key: 'converter',
              label: (
                <span>
                  <DatabaseOutlined className="ml-1.5" />
                  تبدیل و پیش‌نمایش فایل دیتابیس
                </span>
              ),
              children: (
                <div className="space-y-4">
                  <Card className="rounded-2xl">
                    <Row gutter={[16, 16]} align="middle">
                      <Col xs={24} md={8}>
                        <div className="text-xs text-gray-500 mb-1">کدگذاری فایل‌های متنی (CSV / SQL / JSON / XML)</div>
                        <Select
                          className="w-full"
                          value={converterEncoding}
                          onChange={(val) => {
                            setConverterEncoding(val);
                            if (converterFile) {
                              void parseConverterFile(converterFile, val);
                            }
                          }}
                          options={[
                            { label: 'UTF-8 (پیشنهادی)', value: 'utf-8' },
                            { label: 'Windows-1256 (خروجی قدیمی فارسی)', value: 'windows-1256' },
                          ]}
                        />
                      </Col>
                      <Col xs={24} md={16}>
                        <Upload.Dragger
                          multiple={false}
                          showUploadList={false}
                          accept=".sqlite,.sqlite3,.db,.sql,.xlsx,.xls,.csv,.tsv,.json,.xml,.bak,.mdf,.mdb,.accdb"
                          beforeUpload={(file) => {
                            setConverterFile(file);
                            void parseConverterFile(file, converterEncoding);
                            return false;
                          }}
                        >
                          <div className="py-2">
                            <InboxOutlined className="text-2xl text-gray-400" />
                            <div className="mt-1 font-medium text-gray-700 dark:text-gray-200">
                              فایل دیتابیس یا خروجی نرم‌افزار را اینجا رها کنید
                            </div>
                            <div className="text-xs text-gray-400 mt-0.5">
                              پشتیبانی مستقیم از SQLite (.sqlite / .db)، SQL Dump، Excel، CSV، TSV، JSON، XML و تشخیص .bak / .mdb
                            </div>
                          </div>
                        </Upload.Dragger>
                      </Col>
                    </Row>
                  </Card>

                  {converterParsing && (
                    <div className="py-8 flex justify-center items-center gap-2 text-gray-500">
                      <Spin />
                      <span>در حال تحلیل ساختار فایل...</span>
                    </div>
                  )}

                  {converterNotice && (
                    <Alert
                      type="warning"
                      showIcon
                      message={converterNotice.titleFa}
                      description={converterNotice.descriptionFa}
                      action={
                        converterNotice.supportsSqlServerExtractor ? (
                          <Button
                            type="primary"
                            icon={<DownloadOutlined />}
                            className="bg-leather-600 hover:!bg-leather-500 border-none"
                            onClick={() => handleDownloadExtractor(selectedPresetId)}
                          >
                            دانلود اسکریپت استخراج امن (.ps1)
                          </Button>
                        ) : undefined
                      }
                    />
                  )}

                  {converterWarnings.length > 0 && (
                    <Alert
                      type="info"
                      showIcon
                      message="نکات شناسایی‌شده هنگام خواندن فایل"
                      description={converterWarnings.slice(0, 4).join(' | ')}
                    />
                  )}

                  {!converterParsing && converterTables.length > 0 && (
                    <Card
                      className="rounded-2xl"
                      title={
                        <Space wrap>
                          <span>پیش‌نمایش فایل: {converterFile?.name}</span>
                          {converterFormat && <Tag color="blue">{converterFormat}</Tag>}
                          <Tag>{toPersianNumber(converterTables.length)} جدول/شیت</Tag>
                        </Space>
                      }
                    >
                      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
                        <div className="min-w-[260px] flex-1">
                          <div className="text-xs text-gray-500 mb-1">انتخاب جدول / شیت</div>
                          <Select
                            className="w-full"
                            value={activeConverterTable?.name}
                            onChange={setConverterSelectedTable}
                            options={converterTables.map((table) => ({
                              value: table.name,
                              label: `${table.name} (${toPersianNumber(table.rowCount)} ردیف، ${toPersianNumber(table.headers.length)} ستون)`,
                            }))}
                          />
                        </div>
                        <Space wrap>
                          <Select
                            className="min-w-[190px]"
                            value={converterTargetModule}
                            onChange={setConverterTargetModule}
                            options={TARGET_MODULE_IDS.map((modId) => ({
                              value: modId,
                              label: MIGRATION_MODULE_LABELS_FA[modId],
                            }))}
                          />
                          <Button
                            icon={<DownloadOutlined />}
                            disabled={!activeConverterTable}
                            onClick={() => {
                              if (activeConverterTable) {
                                exportTableToUtf8Csv(activeConverterTable);
                                message.success('فایل CSV با رمزنگاری استاندارد UTF-8 دانلود شد.');
                              }
                            }}
                          >
                            دانلود CSV (UTF-8)
                          </Button>
                          <Button
                            type="primary"
                            icon={<CloudUploadOutlined />}
                            disabled={!canImportModule(converterTargetModule)}
                            className="bg-leather-600 hover:!bg-leather-500 border-none"
                            onClick={() => openImporterForModule(converterTargetModule)}
                          >
                            باز کردن ویزارد ورود
                          </Button>
                        </Space>
                      </div>

                      {activeConverterTable && (
                        <>
                          <div className="text-xs text-gray-500 mb-2">
                            نمایش ۱۰ ردیف نخست از {toPersianNumber(activeConverterTable.rowCount)} ردیف
                            {activeConverterTable.headers.length > 12 ? ' (۱۲ ستون اول)' : ''}
                          </div>
                          <Table
                            rowKey="__key"
                            size="small"
                            pagination={false}
                            scroll={{ x: 'max-content' }}
                            columns={previewColumns}
                            dataSource={previewRows}
                          />
                        </>
                      )}
                    </Card>
                  )}
                </div>
              ),
            },
            {
              key: 'history',
              label: (
                <span>
                  <HistoryOutlined className="ml-1.5" />
                  تاریخچه مهاجرت‌ها
                </span>
              ),
              children: (
                <div className="space-y-4">
                  {jobsUnavailable && (
                    <Alert
                      type="info"
                      showIcon
                      message="جدول تاریخچه مهاجرت‌ها هنوز روی دیتابیس فعال نشده است."
                      description="پس از اجرای مایگریشن جدید روی سرور، تمام گزارش‌های ورود اطلاعات و نمونه‌خطاها در این بخش ثبت و نگهداری می‌شوند."
                    />
                  )}
                  <Table<MigrationJobRow>
                    rowKey="id"
                    loading={loadingJobs}
                    columns={jobColumns}
                    dataSource={jobs}
                    locale={{ emptyText: <Empty description="هنوز عملیات مهاجرتی ثبت نشده است." /> }}
                    scroll={{ x: 860 }}
                    pagination={{ pageSize: 15 }}
                    expandable={{
                      rowExpandable: (record) => Array.isArray(record.error_samples) && record.error_samples.length > 0,
                      expandedRowRender: (record) => (
                        <div className="space-y-1 text-xs text-red-600 dark:text-red-400">
                          {(record.error_samples || []).map((errLine, idx) => (
                            <div key={idx}>• {errLine}</div>
                          ))}
                        </div>
                      ),
                    }}
                  />
                </div>
              ),
            },
          ]}
        />
      </div>

      {MODULES[activeModuleId] && (
        <ExcelImportWizard
          open={wizardOpen}
          moduleId={activeModuleId}
          moduleConfig={MODULES[activeModuleId]}
          initialSoftwarePresetId={selectedPresetId}
          onClose={() => setWizardOpen(false)}
          onImported={() => void loadModuleCounts()}
          onJobCompleted={handleJobCompleted}
        />
      )}
    </div>
  );
};

export default DataMigrationHubPage;
