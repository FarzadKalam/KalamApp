import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Input,
  Progress,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CheckCircleOutlined, FileDoneOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import PersianDatePicker from '../components/PersianDatePicker';
import { ACCOUNTING_PERMISSION_KEY, fetchCurrentUserRolePermissions } from '../utils/permissions';
import {
  fetchBatchPostingCandidates,
  issueAccountingEntriesBatch,
  JOURNALIZABLE_MODULES,
  postDraftJournalEntriesBatch,
  type BatchIssueItemResult,
  type BatchPostingCandidate,
} from '../utils/accountingBatchPosting';
import { formatPersianPrice, safeJalaliFormat, toPersianNumber } from '../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../utils/errorMessageFa';

const { Title, Text } = Typography;

type DraftEntryRow = {
  id: string;
  entry_no: string | null;
  entry_date: string | null;
  description: string | null;
  source_module: string | null;
  source_record_title: string | null;
  total_debit: number;
  total_credit: number;
  fiscal_year_id: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

const AccountingBatchPostingPage: React.FC = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [canView, setCanView] = useState(true);

  const [selectedModules, setSelectedModules] = useState<string[]>([
    'invoices',
    'purchase_invoices',
    'expense_documents',
    'payroll_slips',
  ]);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>(today());
  const [onlyUnjournaled, setOnlyUnjournaled] = useState(true);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<BatchPostingCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [selectedCandidateKeys, setSelectedCandidateKeys] = useState<React.Key[]>([]);
  const [includePayments, setIncludePayments] = useState(true);
  const [autoPost, setAutoPost] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issueProgress, setIssueProgress] = useState({ current: 0, total: 0 });
  const [issueResults, setIssueResults] = useState<BatchIssueItemResult[] | null>(null);

  const [draftEntries, setDraftEntries] = useState<DraftEntryRow[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [selectedDraftIds, setSelectedDraftIds] = useState<React.Key[]>([]);
  const [postingDrafts, setPostingDrafts] = useState(false);
  const [postProgress, setPostProgress] = useState({ current: 0, total: 0 });

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('erp:breadcrumb', {
        detail: { moduleTitle: 'حسابداری', moduleId: 'accounting', recordName: 'صدور سند گروهی' },
      }),
    );
    return () => {
      window.dispatchEvent(new CustomEvent('erp:breadcrumb', { detail: null }));
    };
  }, []);

  const loadDraftEntries = useCallback(async () => {
    setLoadingDrafts(true);
    try {
      const { data, error } = await supabase
        .from('journal_entries')
        .select('id, entry_no, entry_date, description, source_module, source_record_title, total_debit, total_credit, fiscal_year_id')
        .eq('status', 'draft')
        .order('entry_date', { ascending: false })
        .limit(300);
      if (error) throw error;
      setDraftEntries(
        (data || []).map((row: any) => ({
          ...row,
          total_debit: Number(row.total_debit || 0),
          total_credit: Number(row.total_credit || 0),
        })),
      );
      setSelectedDraftIds([]);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'دریافت اسناد پیش‌نویس ناموفق بود.'));
    } finally {
      setLoadingDrafts(false);
    }
  }, [message]);

  const loadCandidates = useCallback(async () => {
    if (!selectedModules.length) {
      setCandidates([]);
      return;
    }
    setLoadingCandidates(true);
    try {
      const list = await fetchBatchPostingCandidates({
        supabase,
        moduleIds: selectedModules,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        onlyUnjournaled,
        search,
        limitPerModule: 150,
      });
      setCandidates(list);
      setSelectedCandidateKeys([]);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'دریافت رکوردهای قابل صدور سند ناموفق بود.'));
    } finally {
      setLoadingCandidates(false);
    }
  }, [dateFrom, dateTo, message, onlyUnjournaled, search, selectedModules]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        const permissions = await fetchCurrentUserRolePermissions(supabase);
        const accountingPerms = permissions?.[ACCOUNTING_PERMISSION_KEY] || {};
        const allow =
          accountingPerms.view !== false
          && accountingPerms.fields?.batch_posting !== false
          && permissions?.journal_entries?.edit !== false;
        if (!active) return;
        setCanView(allow);
        if (allow) {
          const { data: activeYear } = await supabase
            .from('fiscal_years')
            .select('start_date')
            .eq('is_active', true)
            .eq('is_closed', false)
            .order('start_date', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (activeYear?.start_date && active) {
            setDateFrom(String(activeYear.start_date));
          }
          await loadDraftEntries();
        }
      } catch {
        if (active) setCanView(false);
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadDraftEntries]);

  useEffect(() => {
    if (loading || !canView) return;
    void loadCandidates();
  }, [canView, loadCandidates, loading]);

  const handleIssueSelected = async () => {
    const keySet = new Set(selectedCandidateKeys.map(String));
    const items = candidates
      .filter((c) => keySet.has(c.key))
      .map((c) => ({ moduleId: c.moduleId, recordId: c.recordId, title: c.title }));
    if (!items.length) {
      message.warning('حداقل یک رکورد را انتخاب کنید.');
      return;
    }
    setIssuing(true);
    setIssueProgress({ current: 0, total: items.length });
    setIssueResults(null);
    try {
      const results = await issueAccountingEntriesBatch({
        supabase,
        items,
        includePayments,
        autoPost,
        onProgress: (current, total) => setIssueProgress({ current, total }),
      });
      setIssueResults(results);
      const issued = results.filter((r) => r.outcome === 'created' || r.outcome === 'posted' || r.outcome === 'warning').length;
      const failed = results.filter((r) => r.outcome === 'failed').length;
      if (issued > 0) message.success(`برای ${toPersianNumber(issued)} رکورد سند صادر شد.`);
      if (failed > 0) message.warning(`${toPersianNumber(failed)} مورد ناموفق بود؛ جزئیات در پایین نمایش داده شد.`);
      await Promise.all([loadCandidates(), loadDraftEntries()]);
    } finally {
      setIssuing(false);
    }
  };

  const handlePostDrafts = async () => {
    const ids = selectedDraftIds.map(String).filter(Boolean);
    if (!ids.length) {
      message.warning('حداقل یک سند پیش‌نویس انتخاب کنید.');
      return;
    }
    setPostingDrafts(true);
    setPostProgress({ current: 0, total: ids.length });
    try {
      const results = await postDraftJournalEntriesBatch({
        supabase,
        entryIds: ids,
        onProgress: (current, total) => setPostProgress({ current, total }),
      });
      const ok = results.filter((r) => r.success).length;
      const fail = results.filter((r) => !r.success);
      if (ok > 0) message.success(`${toPersianNumber(ok)} سند با موفقیت قطعی شد.`);
      if (fail.length > 0) {
        message.warning(`${toPersianNumber(fail.length)} سند قطعی نشد: ${fail[0].message}`);
      }
      await Promise.all([loadDraftEntries(), loadCandidates()]);
    } finally {
      setPostingDrafts(false);
    }
  };

  const candidateColumns: ColumnsType<BatchPostingCandidate> = useMemo(() => [
    {
      title: 'نوع رکورد',
      dataIndex: 'moduleLabel',
      key: 'moduleLabel',
      width: 140,
      render: (val) => <Tag color="blue">{val}</Tag>,
    },
    {
      title: 'عنوان / شماره',
      dataIndex: 'title',
      key: 'title',
      render: (val, row) => (
        <Button type="link" className="!p-0" onClick={() => navigate(`/${row.moduleId}/${row.recordId}`)}>
          {val}
        </Button>
      ),
    },
    {
      title: 'تاریخ',
      dataIndex: 'date',
      key: 'date',
      width: 120,
      render: (val) => val ? <span className="persian-number">{toPersianNumber(safeJalaliFormat(val, 'YYYY/MM/DD'))}</span> : '-',
    },
    {
      title: 'مبلغ',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      width: 160,
      render: (val) => <span className="persian-number">{formatPersianPrice(Number(val || 0))}</span>,
    },
    {
      title: 'وضعیت سند',
      dataIndex: 'accountingStatus',
      key: 'accountingStatus',
      width: 150,
      render: (status: BatchPostingCandidate['accountingStatus'], row) => {
        if (status === 'posted') return <Tag color="green">سند قطعی ({row.linkedEntryNos.join('، ')})</Tag>;
        if (status === 'draft') return <Tag color="orange">پیش‌نویس ({row.linkedEntryNos.join('، ')})</Tag>;
        return <Tag color="default">بدون سند</Tag>;
      },
    },
  ], [navigate]);

  const draftColumns: ColumnsType<DraftEntryRow> = useMemo(() => [
    {
      title: 'شماره سند',
      dataIndex: 'entry_no',
      key: 'entry_no',
      width: 120,
      render: (val, row) => (
        <Button type="link" className="!p-0 persian-number" onClick={() => navigate(`/journal_entries/${row.id}`)}>
          {toPersianNumber(val || 'مشاهده')}
        </Button>
      ),
    },
    {
      title: 'تاریخ',
      dataIndex: 'entry_date',
      key: 'entry_date',
      width: 120,
      render: (val) => val ? <span className="persian-number">{toPersianNumber(safeJalaliFormat(val, 'YYYY/MM/DD'))}</span> : '-',
    },
    {
      title: 'شرح / مبدأ',
      key: 'desc',
      render: (_, row) => (
        <div className="min-w-0">
          <div className="font-semibold text-gray-800 dark:text-gray-100 truncate">{row.source_record_title || row.description || 'سند حسابداری'}</div>
          {row.description ? <div className="text-xs text-gray-500 truncate">{row.description}</div> : null}
        </div>
      ),
    },
    {
      title: 'بدهکار',
      dataIndex: 'total_debit',
      key: 'total_debit',
      align: 'right',
      width: 150,
      render: (val) => <span className="persian-number">{formatPersianPrice(Number(val || 0))}</span>,
    },
    {
      title: 'بستانکار',
      dataIndex: 'total_credit',
      key: 'total_credit',
      align: 'right',
      width: 150,
      render: (val) => <span className="persian-number">{formatPersianPrice(Number(val || 0))}</span>,
    },
    {
      title: 'تراز',
      key: 'balanced',
      width: 110,
      render: (_, row) => {
        const balanced = row.total_debit > 0 && Math.abs(row.total_debit - row.total_credit) <= 0.01;
        return balanced ? <Tag color="green">تراز</Tag> : <Tag color="red">ناتراز</Tag>;
      },
    },
  ], [navigate]);

  if (loading) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Empty description="دسترسی به صدور سند گروهی ندارید" />
      </div>
    );
  }

  const issuePercent = issueProgress.total > 0 ? Math.round((issueProgress.current / issueProgress.total) * 100) : 0;
  const postPercent = postProgress.total > 0 ? Math.round((postProgress.current / postProgress.total) * 100) : 0;

  return (
    <div className="p-4 md:p-8 max-w-[1680px] mx-auto animate-fadeIn">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 p-6 min-h-[70vh]">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <Title level={3} className="!mb-1">صدور سند گروهی و قطعی‌سازی اسناد</Title>
            <Text className="text-gray-500">
              صدور یک‌باره سند حسابداری برای فاکتورها، هزینه‌ها، فیش‌های حقوقی و عملیات خزانه، و قطعی‌سازی گروهی اسناد پیش‌نویس
            </Text>
          </div>
          <Button onClick={() => navigate('/accounting/account-review')}>مرور حساب‌ها</Button>
        </div>

        <Tabs
          defaultActiveKey="issue"
          items={[
            {
              key: 'issue',
              label: (
                <Space>
                  <FileDoneOutlined />
                  <span>صدور سند گروهی ({toPersianNumber(candidates.length)})</span>
                </Space>
              ),
              children: (
                <div className="space-y-4">
                  <Card className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-white/5">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 items-end">
                      <div className="xl:col-span-2">
                        <Text className="text-xs text-gray-500 block mb-1">ماژول‌ها</Text>
                        <Select
                          mode="multiple"
                          className="w-full"
                          value={selectedModules}
                          onChange={setSelectedModules}
                          options={JOURNALIZABLE_MODULES.map((m) => ({ label: m.label, value: m.id }))}
                          placeholder="انتخاب ماژول‌ها..."
                          maxTagCount="responsive"
                        />
                      </div>
                      <div>
                        <Text className="text-xs text-gray-500 block mb-1">از تاریخ</Text>
                        <PersianDatePicker type="DATE" value={dateFrom} onChange={(v) => setDateFrom(v || '')} />
                      </div>
                      <div>
                        <Text className="text-xs text-gray-500 block mb-1">تا تاریخ</Text>
                        <PersianDatePicker type="DATE" value={dateTo} onChange={(v) => setDateTo(v || '')} />
                      </div>
                      <div>
                        <Text className="text-xs text-gray-500 block mb-1">جستجو</Text>
                        <Input
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="عنوان یا کد..."
                          allowClear
                          prefix={<SearchOutlined />}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <Space wrap>
                        <Space>
                          <Switch checked={onlyUnjournaled} onChange={setOnlyUnjournaled} />
                          <span className="text-sm">فقط موارد سندنشده</span>
                        </Space>
                        <Space>
                          <Switch checked={includePayments} onChange={setIncludePayments} />
                          <span className="text-sm">شامل سند پرداخت‌ها</span>
                        </Space>
                        <Space>
                          <Switch checked={autoPost} onChange={setAutoPost} />
                          <span className="text-sm">قطعی‌سازی خودکار اسناد تراز</span>
                        </Space>
                      </Space>
                      <Space>
                        <Button icon={<ReloadOutlined />} onClick={() => void loadCandidates()} loading={loadingCandidates}>
                          بروزرسانی لیست
                        </Button>
                        <Button
                          type="primary"
                          icon={<FileDoneOutlined />}
                          className="bg-leather-600 hover:!bg-leather-500 border-none"
                          disabled={!selectedCandidateKeys.length}
                          loading={issuing}
                          onClick={handleIssueSelected}
                        >
                          صدور سند برای {toPersianNumber(selectedCandidateKeys.length)} مورد انتخاب‌شده
                        </Button>
                      </Space>
                    </div>
                  </Card>

                  {(issuing || issueResults) && (
                    <Alert
                      type={issueResults?.some((r) => r.outcome === 'failed') ? 'warning' : 'success'}
                      message="نتیجه عملیات صدور گروهی"
                      description={
                        <div className="space-y-2 mt-2">
                          <Progress percent={issuePercent} status={issuing ? 'active' : 'normal'} />
                          {issueResults && (
                            <div className="flex flex-wrap gap-2">
                              <Tag color="green">
                                صادرشده: {toPersianNumber(issueResults.filter((r) => ['created', 'posted', 'warning'].includes(r.outcome)).length)}
                              </Tag>
                              <Tag>قبلاً سند داشت: {toPersianNumber(issueResults.filter((r) => r.outcome === 'existing').length)}</Tag>
                              <Tag color="red">ناموفق: {toPersianNumber(issueResults.filter((r) => r.outcome === 'failed').length)}</Tag>
                            </div>
                          )}
                          {issueResults?.filter((r) => r.outcome === 'failed' || r.outcome === 'warning').slice(0, 6).map((item) => (
                            <div key={`${item.moduleId}:${item.recordId}`} className="text-xs">
                              <strong>{item.moduleLabel} — {item.title}:</strong> {item.message}
                            </div>
                          ))}
                        </div>
                      }
                      closable
                      onClose={() => setIssueResults(null)}
                    />
                  )}

                  <Table
                    rowKey="key"
                    size="small"
                    loading={loadingCandidates}
                    columns={candidateColumns}
                    dataSource={candidates}
                    rowSelection={{
                      selectedRowKeys: selectedCandidateKeys,
                      onChange: setSelectedCandidateKeys,
                      getCheckboxProps: (row) => ({ disabled: row.accountingStatus === 'posted' }),
                    }}
                    pagination={{ pageSize: 20, showSizeChanger: false }}
                    scroll={{ x: 860 }}
                    locale={{ emptyText: 'رکورد قابل صدور سندی با این فیلترها پیدا نشد.' }}
                  />
                </div>
              ),
            },
            {
              key: 'post-drafts',
              label: (
                <Space>
                  <CheckCircleOutlined />
                  <span>قطعی‌سازی اسناد پیش‌نویس ({toPersianNumber(draftEntries.length)})</span>
                </Space>
              ),
              children: (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Text className="text-gray-500">
                      فقط اسناد تراز و دارای سال مالی باز قابل قطعی‌سازی هستند. پس از قطعی‌سازی، سند در مرور حساب‌ها و گزارش‌های رسمی نمایش داده می‌شود.
                    </Text>
                    <Space>
                      <Button icon={<ReloadOutlined />} onClick={() => void loadDraftEntries()} loading={loadingDrafts}>
                        بروزرسانی
                      </Button>
                      <Button
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        className="bg-emerald-600 hover:!bg-emerald-500 border-none"
                        disabled={!selectedDraftIds.length}
                        loading={postingDrafts}
                        onClick={handlePostDrafts}
                      >
                        قطعی‌سازی {toPersianNumber(selectedDraftIds.length)} سند انتخاب‌شده
                      </Button>
                    </Space>
                  </div>

                  {postingDrafts && <Progress percent={postPercent} status="active" />}

                  <Table
                    rowKey="id"
                    size="small"
                    loading={loadingDrafts}
                    columns={draftColumns}
                    dataSource={draftEntries}
                    rowSelection={{
                      selectedRowKeys: selectedDraftIds,
                      onChange: setSelectedDraftIds,
                      getCheckboxProps: (row) => ({
                        disabled: !(row.total_debit > 0 && Math.abs(row.total_debit - row.total_credit) <= 0.01 && row.fiscal_year_id),
                      }),
                    }}
                    pagination={{ pageSize: 20, showSizeChanger: false }}
                    scroll={{ x: 860 }}
                    locale={{ emptyText: 'هیچ سند پیش‌نویسی وجود ندارد.' }}
                  />
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
};

export default AccountingBatchPostingPage;
