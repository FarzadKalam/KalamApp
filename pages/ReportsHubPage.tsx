import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Col, Empty, Input, Popconfirm, Row, Select, Spin, Tag, Typography } from 'antd';
import { BarChartOutlined, CopyOutlined, DeleteOutlined, EditOutlined, EyeOutlined, HistoryOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { MODULES } from '../moduleRegistry';
import { supabase } from '../supabaseClient';
import {
  fetchCurrentUserRecordAccessContext,
  resolveReportsAccessPermissions,
  type PermissionMap,
} from '../utils/permissions';
import { getSecondaryModuleOptions, normalizeReportConfig, type ReportDefinitionRecord } from '../utils/reporting';
import { toPersianNumber } from '../utils/persianNumberFormatter';
import { REPORTS_TAG_MODULE_ID, type ReportSnapshotTag } from '../utils/reportArchive';
import { loadReportTags } from '../utils/reportArchiveService';
import TagInput from '../components/TagInput';
import ViewManager from '../components/ViewManager';
import ReportSystemMetaFooter from '../components/reports/ReportSystemMetaFooter';
import type { SavedView, ViewConfig } from '../types';

const { Title, Text } = Typography;

const isMissingReportsTableError = (error: any) => {
  const text = String(error?.message || error?.details || error || '').toLowerCase();
  return text.includes('report_definitions') && (text.includes('does not exist') || text.includes('could not find'));
};

const ReportsHubPage: React.FC = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportDefinitionRecord[]>([]);
  const [tagsByReportId, setTagsByReportId] = useState<Record<string, ReportSnapshotTag[]>>({});
  const [allTags, setAllTags] = useState<ReportSnapshotTag[]>([]);
  const [permissions, setPermissions] = useState<PermissionMap | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [setupMissing, setSetupMissing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<SavedView | null>(null);
  const [viewConfig, setViewConfig] = useState<ViewConfig | null>(null);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('erp:breadcrumb', {
        detail: { moduleTitle: 'ابزارها', moduleId: 'reports', recordName: 'گزارشات' },
      })
    );
    return () => {
      window.dispatchEvent(new CustomEvent('erp:breadcrumb', { detail: null }));
    };
  }, []);

  const access = useMemo(() => resolveReportsAccessPermissions(permissions), [permissions]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const ctx = await fetchCurrentUserRecordAccessContext(supabase);
      setPermissions(ctx.permissions);
      setOrgId(ctx.orgId || null);
      setUserId(ctx.userId || null);
      const reportAccess = resolveReportsAccessPermissions(ctx.permissions);
      if (!reportAccess.canViewHub) {
        setReports([]);
        setTagsByReportId({});
        setSetupMissing(false);
        return;
      }

      const [reportsRes, tagsRes] = await Promise.all([
        supabase
          .from('report_definitions')
          .select('id, name, description, module_id, report_type, config, is_active, created_by, updated_by, created_at, updated_at')
          .order('updated_at', { ascending: false }),
        supabase.from('tags').select('id,title,color').order('title', { ascending: true }),
      ]);
      if (reportsRes.error) throw reportsRes.error;
      const list = (reportsRes.data || []) as ReportDefinitionRecord[];
      setReports(list);
      setAllTags(((tagsRes.data || []) as ReportSnapshotTag[]));
      const tagsMap = await loadReportTags(list.map((r) => r.id)).catch(() => ({} as Record<string, ReportSnapshotTag[]>));
      setTagsByReportId(tagsMap);
      setSetupMissing(false);
    } catch (error) {
      if (isMissingReportsTableError(error)) {
        setSetupMissing(true);
        setReports([]);
      } else {
        message.error('خواندن گزارشات ناموفق بود.');
      }
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleDelete = async (reportId: string) => {
    try {
      const { error } = await supabase.from('report_definitions').delete().eq('id', reportId);
      if (error) throw error;
      message.success('گزارش حذف شد.');
      await loadReports();
    } catch {
      message.error('حذف گزارش ناموفق بود.');
    }
  };

  const handleCopy = async (report: ReportDefinitionRecord) => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const currentUserId = authData?.user?.id || null;
      const { data, error } = await supabase
        .from('report_definitions')
        .insert([{
          name: `${String(report.name || 'گزارش').trim()} (کپی)`,
          description: report.description || null,
          module_id: report.module_id,
          report_type: report.report_type || 'module_report',
          config: normalizeReportConfig(report.config),
          is_active: report.is_active !== false,
          created_by: currentUserId,
          updated_by: currentUserId,
        }])
        .select('id')
        .single();
      if (error) throw error;
      message.success('کپی گزارش ساخته شد.');
      navigate(`/reports/${data.id}/edit`);
    } catch {
      message.error('کپی گزارش ناموفق بود.');
    }
  };

  const matchesSavedViewFilters = useCallback((report: ReportDefinitionRecord) => {
    const filters = Array.isArray(viewConfig?.filters) ? viewConfig!.filters : [];
    if (filters.length === 0) return true;
    const reportTagList = tagsByReportId[report.id] || [];
    return filters.every((filter: any) => {
      const field = String(filter?.field || '').trim();
      const op = String(filter?.operator || 'eq').trim();
      const target = filter?.value;
      if (!field) return true;
      if (field === 'tags') {
        const targetValues = (Array.isArray(target) ? target : [target]).map((v) => String(v || '').trim()).filter(Boolean);
        if (targetValues.length === 0) return true;
        const reportTagIds = reportTagList.map((t) => t.id);
        const reportTagTitles = reportTagList.map((t) => t.title.toLocaleLowerCase('fa-IR'));
        const hasMatch = targetValues.some((v) => reportTagIds.includes(v) || reportTagTitles.includes(v.toLocaleLowerCase('fa-IR')));
        return op === 'neq' || op === 'not_in' ? !hasMatch : hasMatch;
      }
      const rawValue = (report as any)[field];
      const strValue = String(rawValue ?? '').toLocaleLowerCase('fa-IR');
      const targetStr = String(target ?? '').toLocaleLowerCase('fa-IR');
      if (op === 'eq') return strValue === targetStr;
      if (op === 'neq') return strValue !== targetStr;
      if (op === 'contains' || op === 'ilike') return strValue.includes(targetStr);
      if (op === 'not_contains') return !strValue.includes(targetStr);
      if (op === 'is_true') return rawValue === true;
      if (op === 'is_false') return rawValue === false;
      if (op === 'in' && Array.isArray(target)) return target.map((v) => String(v)).includes(String(rawValue ?? ''));
      if (op === 'gt' || op === 'gte') {
        const left = new Date(rawValue).getTime();
        const right = new Date(target).getTime();
        if (Number.isFinite(left) && Number.isFinite(right)) return op === 'gt' ? left > right : left >= right;
      }
      if (op === 'lt' || op === 'lte') {
        const left = new Date(rawValue).getTime();
        const right = new Date(target).getTime();
        if (Number.isFinite(left) && Number.isFinite(right)) return op === 'lt' ? left < right : left <= right;
      }
      return true;
    });
  }, [tagsByReportId, viewConfig]);

  const visibleReports = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('fa-IR');
    const filtered = reports.filter((report) => {
      if (tagFilter && !(tagsByReportId[report.id] || []).some((t) => t.id === tagFilter)) return false;
      if (!matchesSavedViewFilters(report)) return false;
      if (!query) return true;
      const tagTitles = (tagsByReportId[report.id] || []).map((t) => t.title);
      return [report.name, report.description, MODULES[report.module_id]?.titles?.fa, ...tagTitles]
        .some((value) => String(value || '').toLocaleLowerCase('fa-IR').includes(query));
    });

    const sortRule = (viewConfig as any)?.sort || (viewConfig as any)?.orderBy;
    if (sortRule?.field) {
      const dir = String(sortRule.order || sortRule.direction || 'desc').toLowerCase() === 'asc' ? 1 : -1;
      const field = String(sortRule.field);
      return [...filtered].sort((a, b) =>
        String((a as any)[field] ?? '').localeCompare(String((b as any)[field] ?? ''), 'fa') * dir,
      );
    }
    return filtered;
  }, [matchesSavedViewFilters, reports, searchQuery, tagFilter, tagsByReportId, viewConfig]);

  if (loading) {
    return (
      <div className="flex h-[70vh] items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!access.canViewHub) {
    return (
      <div className="flex h-[70vh] items-center justify-center">
        <Empty description="دسترسی به بخش گزارشات ندارید" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1680px] animate-fadeIn p-4 md:p-8">
      <div className="min-h-[70vh] rounded-[2rem] border border-gray-200 bg-white p-6 shadow-sm transition-colors dark:border-gray-800 dark:bg-[#1a1a1a]">
        <div className="mb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <Title level={3} className="!mb-1">گزارشات</Title>
            <Text className="text-gray-500">
              گزارش‌ساز ماژول‌های عملیاتی با فیلترهای چندشرطی، آرشیو نتایج ذخیره‌شده، برچسب‌ها و نماساز
            </Text>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<ReloadOutlined />} onClick={() => void loadReports()}>
              بروزرسانی
            </Button>
            {access.canCreateReports && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                className="bg-leather-600 hover:!bg-leather-500"
                onClick={() => navigate('/reports/create')}
              >
                گزارش جدید
              </Button>
            )}
          </div>
        </div>

        {/* Saved Views Engine (same ViewManager used at the top of ModuleList) */}
        <div className="mb-5">
          <ViewManager
            moduleId="reports"
            orgId={orgId}
            userId={userId}
            currentView={currentView}
            onViewChange={(view, cfg) => {
              setCurrentView(view);
              setViewConfig(cfg);
            }}
            onRefresh={() => void loadReports()}
          />
        </div>

        {setupMissing ? (
          <Card className="rounded-2xl border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20">
            <div className="space-y-2">
              <div className="font-black text-amber-800 dark:text-amber-300">زیرساخت دیتابیس گزارشات هنوز اعمال نشده است</div>
              <div className="text-sm text-amber-700 dark:text-amber-200">
                قبل از استفاده از این بخش، migration مربوط به `report_definitions` را اجرا کنید.
              </div>
            </div>
          </Card>
        ) : reports.length === 0 ? (
          <Empty
            description="هنوز گزارشی ثبت نشده است"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          >
            {access.canCreateReports && (
              <Button type="primary" onClick={() => navigate('/reports/create')} className="bg-leather-600 hover:!bg-leather-500">
                ساخت اولین گزارش
              </Button>
            )}
          </Empty>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <Input
                className="max-w-xl flex-1"
                allowClear
                prefix={<SearchOutlined className="text-gray-400" />}
                placeholder="جستجو در نام، توضیح، ماژول یا برچسب گزارش"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              <Select
                allowClear
                className="min-w-[190px]"
                placeholder="فیلتر بر اساس برچسب"
                value={tagFilter || undefined}
                onChange={(value) => setTagFilter(value || null)}
                options={allTags.map((tag) => ({ label: tag.title, value: tag.id }))}
              />
            </div>

            {visibleReports.length === 0 ? <Empty description="گزارشی با این فیلتر یا نما پیدا نشد" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : <Row gutter={[16, 16]}>
            {visibleReports.map((report) => {
              const config = normalizeReportConfig(report.config);
              const moduleTitle = MODULES[report.module_id]?.titles?.fa || report.module_id;
              const chartReady = config.group_bys.length > 0;
              const secondaryModuleOptions = getSecondaryModuleOptions(report.module_id, permissions);
              const secondaryModuleTitles = config.secondary_module_ids
                .map((sourceId) => secondaryModuleOptions.find((option) => option.value === sourceId)?.label || MODULES[sourceId]?.titles?.fa || sourceId)
                .filter(Boolean);
              const reportTagList = tagsByReportId[report.id] || [];
              return (
                <Col xs={24} md={12} xl={8} key={report.id}>
                  <div className="flex h-full flex-col gap-4 rounded-[1.5rem] border border-gray-200 bg-gray-50/80 p-4 dark:border-gray-700 dark:bg-white/5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-leather-100 text-leather-700">
                          <BarChartOutlined />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate font-black text-gray-800 dark:text-white">{report.name}</div>
                          <div className="mt-1 text-xs text-gray-500">{report.description || 'بدون توضیح'}</div>
                        </div>
                      </div>
                      <Tag color={chartReady ? 'gold' : 'blue'} className="!m-0">
                        {chartReady ? 'جدولی + آماری' : 'جدولی'}
                      </Tag>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs text-gray-500">
                      <Tag className="!m-0">ماژول: {moduleTitle}</Tag>
                      {secondaryModuleTitles.length > 0 && <Tag className="!m-0">ماژول فرعی: {secondaryModuleTitles.join('، ')}</Tag>}
                      <Tag className="!m-0">ستون: {toPersianNumber(config.columns.length)}</Tag>
                      <Tag className="!m-0">حداکثر ردیف: {toPersianNumber(config.row_limit)}</Tag>
                      {config.archive_schedule.enabled && (
                        <Tag color="cyan" icon={<HistoryOutlined />} className="!m-0">
                          ذخیرهٔ دوره‌ای فعال
                        </Tag>
                      )}
                    </div>

                    <div className="rounded-2xl border border-gray-200 bg-white/80 p-2.5 dark:border-gray-700 dark:bg-black/10">
                      <TagInput
                        recordId={report.id}
                        moduleId={REPORTS_TAG_MODULE_ID}
                        initialTags={reportTagList}
                        disabled={!access.canEditReports}
                        onChange={(next) => {
                          const normalized = Array.isArray(next) ? next : [];
                          setTagsByReportId((current) => ({ ...current, [report.id]: normalized }));
                          setAllTags((current) => {
                            const map = new Map(current.map((t) => [t.id, t]));
                            normalized.forEach((t) => map.set(t.id, t));
                            return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title, 'fa'));
                          });
                        }}
                      />
                    </div>

                    <div className="rounded-2xl border border-gray-200 bg-white/80 p-3 text-sm dark:border-gray-700 dark:bg-black/10">
                      <div className="mb-2 font-bold text-gray-700 dark:text-gray-100">خلاصه تعریف</div>
                      <div className="text-gray-500">
                        {config.group_bys.length > 0
                          ? `گروه‌بندی روی ${toPersianNumber(config.group_bys.length)} معیار و ${config.metric_type === 'sum' || config.metric_type === 'avg' ? `${config.metric_type === 'avg' ? 'میانگین' : 'جمع'} ${toPersianNumber(config.metric_fields.length || 0)} فیلد عددی` : 'تعداد رکوردها'}`
                          : 'بدون گروه‌بندی؛ خروجی به‌صورت جدول عملیاتی'}
                      </div>
                    </div>

                    <ReportSystemMetaFooter
                      compact
                      createdBy={report.created_by}
                      updatedBy={report.updated_by}
                      createdAt={report.created_at}
                      updatedAt={report.updated_at}
                    />

                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button icon={<EyeOutlined />} onClick={() => navigate(`/reports/${report.id}`)}>
                        مشاهده
                      </Button>
                      {access.canEditReports && (
                        <Button icon={<EditOutlined />} onClick={() => navigate(`/reports/${report.id}/edit`)}>
                          ویرایش
                        </Button>
                      )}
                      {access.canCreateReports && (
                        <Button icon={<CopyOutlined />} onClick={() => void handleCopy(report)}>
                          کپی
                        </Button>
                      )}
                      {access.canDeleteReports && (
                        <Popconfirm
                          title="حذف گزارش"
                          description="آیا از حذف این گزارش و آرشیو نتایج آن مطمئن هستید؟"
                          okText="حذف"
                          cancelText="انصراف"
                          onConfirm={() => void handleDelete(report.id)}
                        >
                          <Button danger icon={<DeleteOutlined />}>
                            حذف
                          </Button>
                        </Popconfirm>
                      )}
                    </div>
                  </div>
                </Col>
              );
            })}
            </Row>}
          </>
        )}
      </div>
    </div>
  );
};

export default ReportsHubPage;
