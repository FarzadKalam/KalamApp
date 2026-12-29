import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Steps,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { AuditOutlined, CheckCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import PersianDatePicker from '../components/PersianDatePicker';
import { ACCOUNTING_PERMISSION_KEY, fetchCurrentUserRolePermissions } from '../utils/permissions';
import {
  buildPermanentClosingAndOpeningLines,
  buildTemporaryClosingLines,
  type ClosingJournalLine,
  type FinancialAccount,
  type FinancialJournalLine,
} from '../utils/accountingFinancialStatements';
import {
  closeSourceAndActivateTargetYear,
  fetchFiscalClosingContext,
  fetchFiscalYearClosingData,
  issueAndPostFiscalEntry,
  type FiscalYearSummary,
} from '../utils/accountingFiscalClosing';
import { formatPersianPrice, safeJalaliFormat, toPersianNumber } from '../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../utils/errorMessageFa';

const { Title, Text } = Typography;

const AccountingFiscalClosingPage: React.FC = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [createYearForm] = Form.useForm();

  const [loading, setLoading] = useState(true);
  const [canView, setCanView] = useState(true);
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [years, setYears] = useState<FiscalYearSummary[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [sourceYearId, setSourceYearId] = useState<string | null>(null);
  const [targetYearId, setTargetYearId] = useState<string | null>(null);

  const [retainedAccountId, setRetainedAccountId] = useState<string | null>(null);
  const [summaryAccountId, setSummaryAccountId] = useState<string | null>(null);
  const [closingAccountId, setClosingAccountId] = useState<string | null>(null);
  const [openingAccountId, setOpeningAccountId] = useState<string | null>(null);

  const [draftCount, setDraftCount] = useState(0);
  const [existingLinks, setExistingLinks] = useState<Map<string, { id: string; entry_no: string; status: string }>>(new Map());
  const [yearLines, setYearLines] = useState<FinancialJournalLine[]>([]);
  const [loadingYearData, setLoadingYearData] = useState(false);

  const [createYearOpen, setCreateYearOpen] = useState(false);
  const [creatingYear, setCreatingYear] = useState(false);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('erp:breadcrumb', {
        detail: { moduleTitle: 'حسابداری', moduleId: 'accounting', recordName: 'بستن سال مالی' },
      }),
    );
    return () => {
      window.dispatchEvent(new CustomEvent('erp:breadcrumb', { detail: null }));
    };
  }, []);

  const loadContext = useCallback(async () => {
    setLoading(true);
    try {
      const permissions = await fetchCurrentUserRolePermissions(supabase);
      const accountingPerms = permissions?.[ACCOUNTING_PERMISSION_KEY] || {};
      const allow =
        accountingPerms.view !== false
        && accountingPerms.fields?.fiscal_closing !== false
        && permissions?.journal_entries?.edit !== false
        && permissions?.fiscal_years?.view !== false;
      setCanView(allow);
      if (!allow) return;

      const ctx = await fetchFiscalClosingContext(supabase);
      setYears(ctx.years);
      setAccounts(ctx.accounts);
      setRetainedAccountId((prev) => prev || ctx.defaults.retainedEarningsAccountId);
      setSummaryAccountId((prev) => prev || ctx.defaults.profitLossSummaryAccountId);
      setClosingAccountId((prev) => prev || ctx.defaults.closingBalanceAccountId);
      setOpeningAccountId((prev) => prev || ctx.defaults.openingBalanceAccountId);

      const defaultSource = ctx.years.find((y) => y.is_active && !y.is_closed)
        || ctx.years.find((y) => !y.is_closed)
        || ctx.years[0]
        || null;
      if (defaultSource) setSourceYearId((prev) => prev || defaultSource.id);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'بارگذاری اطلاعات بستن سال مالی ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const loadSourceYearData = useCallback(async (yearId: string | null) => {
    if (!yearId) {
      setDraftCount(0);
      setExistingLinks(new Map());
      setYearLines([]);
      return;
    }
    setLoadingYearData(true);
    try {
      const data = await fetchFiscalYearClosingData(supabase, yearId);
      setDraftCount(data.draftCount);
      setExistingLinks(data.existingLinks);
      setYearLines(data.lines);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'خواندن اسناد سال مالی ناموفق بود.'));
    } finally {
      setLoadingYearData(false);
    }
  }, [message]);

  useEffect(() => {
    if (loading || !canView) return;
    void loadSourceYearData(sourceYearId);
  }, [canView, loadSourceYearData, loading, sourceYearId]);

  const sourceYear = useMemo(() => years.find((y) => y.id === sourceYearId) || null, [sourceYearId, years]);
  const targetYear = useMemo(() => years.find((y) => y.id === targetYearId) || null, [targetYearId, years]);

  const leafAccountOptions = useMemo(
    () => accounts
      .filter((a) => a.is_active !== false && a.is_leaf !== false)
      .map((a) => ({ value: a.id, label: `[${toPersianNumber(a.code)}] ${a.name}` })),
    [accounts],
  );

  const trialDiff = useMemo(() => {
    const debit = yearLines.reduce((s, l) => s + l.debit, 0);
    const credit = yearLines.reduce((s, l) => s + l.credit, 0);
    return { debit, credit, diff: Math.abs(debit - credit) };
  }, [yearLines]);

  const temporaryPreview = useMemo(() => {
    if (!retainedAccountId) return { lines: [] as ClosingJournalLine[], netProfit: 0 };
    return buildTemporaryClosingLines({
      accounts,
      lines: yearLines,
      retainedEarningsAccountId: retainedAccountId,
      summaryAccountId,
    });
  }, [accounts, retainedAccountId, summaryAccountId, yearLines]);

  const permanentPreview = useMemo(() => {
    if (!closingAccountId || !openingAccountId) {
      return { closingLines: [] as ClosingJournalLine[], openingLines: [] as ClosingJournalLine[], totalAmount: 0 };
    }
    return buildPermanentClosingAndOpeningLines({
      accounts,
      lines: yearLines,
      closingAccountId,
      openingAccountId,
    });
  }, [accounts, closingAccountId, openingAccountId, yearLines]);

  const handleCreateYear = async () => {
    try {
      const values = await createYearForm.validateFields();
      setCreatingYear(true);
      const { data, error } = await supabase
        .from('fiscal_years')
        .insert({
          title: String(values.title || '').trim(),
          start_date: values.start_date,
          end_date: values.end_date,
          is_active: false,
          is_closed: false,
        })
        .select('id, title, start_date, end_date, is_active, is_closed, closed_at')
        .single();
      if (error) throw error;
      setYears((prev) => [data as FiscalYearSummary, ...prev]);
      setTargetYearId(String(data.id));
      setCreateYearOpen(false);
      createYearForm.resetFields();
      message.success('سال مالی جدید ایجاد شد.');
    } catch (err) {
      if ((err as any)?.errorFields) return;
      message.error(toFaErrorMessage(err, 'ایجاد سال مالی جدید ناموفق بود.'));
    } finally {
      setCreatingYear(false);
    }
  };

  const handleIssueTemporaryClosing = async () => {
    if (!sourceYear || !retainedAccountId) return;
    setSubmitting(true);
    try {
      const res = await issueAndPostFiscalEntry({
        supabase,
        fiscalYearId: sourceYear.id,
        sourceYearId: sourceYear.id,
        entryDate: sourceYear.end_date,
        eventKey: 'fiscal_year_close_temporary',
        entryKind: 'closing_temporary',
        description: `سند بستن حساب‌های موقت - ${sourceYear.title}`,
        lines: temporaryPreview.lines,
      });
      message.success(`سند بستن حساب‌های موقت (${toPersianNumber(res.entryNo)}) ثبت و قطعی شد.`);
      await loadSourceYearData(sourceYear.id);
      setStep(2);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'صدور سند بستن حساب‌های موقت ناموفق بود.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssuePermanentClosing = async () => {
    if (!sourceYear || !closingAccountId || !openingAccountId) return;
    setSubmitting(true);
    try {
      const res = await issueAndPostFiscalEntry({
        supabase,
        fiscalYearId: sourceYear.id,
        sourceYearId: sourceYear.id,
        entryDate: sourceYear.end_date,
        eventKey: 'fiscal_year_close_permanent',
        entryKind: 'closing_permanent',
        description: `سند اختتامیه (بستن حساب‌های دائمی) - ${sourceYear.title}`,
        lines: permanentPreview.closingLines,
      });
      await closeSourceAndActivateTargetYear({
        supabase,
        sourceYearId: sourceYear.id,
        targetYearId: targetYear?.id || null,
      });
      message.success(`سند اختتامیه (${toPersianNumber(res.entryNo)}) ثبت شد و سال مالی «${sourceYear.title}» بسته شد.`);
      await loadContext();
      await loadSourceYearData(sourceYear.id);
      setStep(3);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'صدور سند اختتامیه ناموفق بود.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueOpeningEntry = async () => {
    if (!sourceYear || !targetYear || !closingAccountId || !openingAccountId) return;
    setSubmitting(true);
    try {
      const res = await issueAndPostFiscalEntry({
        supabase,
        fiscalYearId: targetYear.id,
        sourceYearId: sourceYear.id,
        entryDate: targetYear.start_date,
        eventKey: 'fiscal_year_open_entry',
        entryKind: 'opening_entry',
        description: `سند افتتاحیه - ${targetYear.title}`,
        lines: permanentPreview.openingLines,
      });
      message.success(`سند افتتاحیه (${toPersianNumber(res.entryNo)}) در سال مالی «${targetYear.title}» ثبت و قطعی شد.`);
      await loadSourceYearData(sourceYear.id);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'صدور سند افتتاحیه ناموفق بود.'));
    } finally {
      setSubmitting(false);
    }
  };

  const lineColumns: ColumnsType<ClosingJournalLine> = [
    { title: 'کد حساب', dataIndex: 'account_code', key: 'account_code', width: 110, render: (v) => <span className="persian-number">{toPersianNumber(v)}</span> },
    { title: 'نام حساب', dataIndex: 'account_name', key: 'account_name', width: 220 },
    { title: 'شرح', dataIndex: 'description', key: 'description' },
    { title: 'بدهکار', dataIndex: 'debit', key: 'debit', align: 'right', width: 160, render: (v) => <span className="persian-number">{formatPersianPrice(Number(v || 0))}</span> },
    { title: 'بستانکار', dataIndex: 'credit', key: 'credit', align: 'right', width: 160, render: (v) => <span className="persian-number">{formatPersianPrice(Number(v || 0))}</span> },
  ];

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
        <Empty description="دسترسی به بستن سال مالی ندارید" />
      </div>
    );
  }

  const hasTemp = existingLinks.has('fiscal_year_close_temporary');
  const tempStepSatisfied = hasTemp || temporaryPreview.lines.length === 0;
  const hasPerm = existingLinks.has('fiscal_year_close_permanent');
  const hasOpen = existingLinks.has('fiscal_year_open_entry');

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto animate-fadeIn">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 p-6 min-h-[70vh] space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Title level={3} className="!mb-1">
              <AuditOutlined className="ml-2 text-leather-600" />
              بستن سال مالی (سند اختتامیه و افتتاحیه)
            </Title>
            <Text className="text-gray-500">
              بستن مرحله‌ای و استاندارد حساب‌های موقت و دائمی و انتقال خودکار مانده‌ها به سال مالی جدید
            </Text>
          </div>
          <Space wrap>
            <Button onClick={() => navigate('/journal_entries/create?kind=opening')}>
              ثبت سند افتتاحیه مستقل (بدون سال قبل)
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => setCreateYearOpen(true)}>
              ایجاد سال مالی جدید
            </Button>
          </Space>
        </div>

        <Steps
          current={step}
          onChange={setStep}
          items={[
            { title: 'انتخاب سال مالی و بررسی' },
            { title: 'بستن حساب‌های موقت' },
            { title: 'سند اختتامیه و بستن سال' },
            { title: 'سند افتتاحیه سال جدید' },
          ]}
        />

        <Spin spinning={loadingYearData}>
          {step === 0 && (
            <div className="space-y-4">
              <Card className="rounded-2xl">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Text strong className="block mb-1">سال مالی مبدأ (در حال بستن)</Text>
                    <Select
                      className="w-full"
                      value={sourceYearId || undefined}
                      onChange={setSourceYearId}
                      options={years.map((y) => ({
                        value: y.id,
                        label: `${y.title} (${safeJalaliFormat(y.start_date, 'YYYY/MM/DD')} تا ${safeJalaliFormat(y.end_date, 'YYYY/MM/DD')})${y.is_closed ? ' — بسته' : y.is_active ? ' — فعال' : ''}`,
                      }))}
                      placeholder="انتخاب سال مالی مبدأ"
                    />
                  </div>
                  <div>
                    <Text strong className="block mb-1">سال مالی مقصد (جدید)</Text>
                    <Select
                      className="w-full"
                      allowClear
                      value={targetYearId || undefined}
                      onChange={(val) => setTargetYearId(val || null)}
                      options={years
                        .filter((y) => y.id !== sourceYearId)
                        .map((y) => ({
                          value: y.id,
                          label: `${y.title} (${safeJalaliFormat(y.start_date, 'YYYY/MM/DD')} تا ${safeJalaliFormat(y.end_date, 'YYYY/MM/DD')})`,
                        }))}
                      placeholder="انتخاب سال مالی مقصد (برای سند افتتاحیه)"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mt-4">
                  <div>
                    <Text className="text-xs text-gray-500 block mb-1">سود و زیان انباشته (3201)</Text>
                    <Select className="w-full" showSearch optionFilterProp="label" options={leafAccountOptions} value={retainedAccountId || undefined} onChange={setRetainedAccountId} />
                  </div>
                  <div>
                    <Text className="text-xs text-gray-500 block mb-1">خلاصه سود و زیان (3202)</Text>
                    <Select className="w-full" showSearch optionFilterProp="label" allowClear options={leafAccountOptions} value={summaryAccountId || undefined} onChange={(v) => setSummaryAccountId(v || null)} />
                  </div>
                  <div>
                    <Text className="text-xs text-gray-500 block mb-1">تراز اختتامیه (9901)</Text>
                    <Select className="w-full" showSearch optionFilterProp="label" options={leafAccountOptions} value={closingAccountId || undefined} onChange={setClosingAccountId} />
                  </div>
                  <div>
                    <Text className="text-xs text-gray-500 block mb-1">تراز افتتاحیه (9902)</Text>
                    <Select className="w-full" showSearch optionFilterProp="label" options={leafAccountOptions} value={openingAccountId || undefined} onChange={setOpeningAccountId} />
                  </div>
                </div>
              </Card>

              {sourceYear && (
                <Card title="چک‌لیست پیش از بستن سال مالی" className="rounded-2xl">
                  <div className="space-y-3">
                    <Alert
                      type={draftCount === 0 ? 'success' : 'warning'}
                      showIcon
                      message={
                        draftCount === 0
                          ? 'هیچ سند پیش‌نویسی در این سال مالی وجود ندارد.'
                          : `${toPersianNumber(draftCount)} سند پیش‌نویس در این سال مالی وجود دارد — پیش از بستن سال بهتر است آن‌ها را قطعی یا حذف کنید.`
                      }
                      action={draftCount > 0 ? <Button size="small" onClick={() => navigate('/accounting/batch-posting')}>قطعی‌سازی گروهی</Button> : undefined}
                    />
                    <Alert
                      type={trialDiff.diff < 0.01 ? 'success' : 'error'}
                      showIcon
                      message={
                        trialDiff.diff < 0.01
                          ? `تراز کل اسناد قطعی‌شده برابر است (گردش بدهکار/بستانکار: ${formatPersianPrice(trialDiff.debit)}).`
                          : `اختلاف تراز در اسناد قطعی‌شده وجود دارد: ${formatPersianPrice(trialDiff.diff)}`
                      }
                    />
                    <div className="flex flex-wrap gap-2">
                      <Tag color={hasTemp ? 'green' : 'default'}>بستن موقت: {hasTemp ? 'صادر شده' : 'در انتظار'}</Tag>
                      <Tag color={hasPerm ? 'green' : 'default'}>اختتامیه: {hasPerm ? 'صادر شده' : 'در انتظار'}</Tag>
                      <Tag color={hasOpen ? 'green' : 'default'}>افتتاحیه: {hasOpen ? 'صادر شده' : 'در انتظار'}</Tag>
                    </div>
                  </div>
                </Card>
              )}

              <div className="flex justify-end">
                <Button type="primary" className="bg-leather-600 hover:!bg-leather-500 border-none" onClick={() => setStep(1)} disabled={!sourceYear}>
                  مرحله بعد: بستن حساب‌های موقت
                </Button>
              </div>
            </div>
          )}

          {step === 1 && (
            <Card
              title="پیش‌نمایش سند بستن حساب‌های موقت (درآمد و هزینه)"
              className="rounded-2xl"
              extra={
                hasTemp ? (
                  <Tag color="green" icon={<CheckCircleOutlined />}>
                    صادر شده (شماره {toPersianNumber(existingLinks.get('fiscal_year_close_temporary')?.entry_no || '-')})
                  </Tag>
                ) : (
                  <Tag color="blue">سود (زیان) خالص: {formatPersianPrice(temporaryPreview.netProfit)}</Tag>
                )
              }
            >
              {!hasTemp && temporaryPreview.lines.length === 0 && (
                <Alert
                  type="info"
                  showIcon
                  className="mb-4"
                  message="در این سال مالی مانده‌ای در حساب‌های موقت (درآمد و هزینه) وجود ندارد؛ می‌توانید مستقیم به مرحله سند اختتامیه بروید."
                />
              )}
              <Table rowKey={(r, idx) => `${r.account_id}-${idx}`} size="small" columns={lineColumns} dataSource={temporaryPreview.lines} pagination={{ pageSize: 15 }} scroll={{ x: 760 }} />
              <div className="mt-4 flex justify-between">
                <Button onClick={() => setStep(0)}>مرحله قبل</Button>
                <Space>
                  {hasTemp ? (
                    <Button type="primary" className="bg-leather-600 hover:!bg-leather-500 border-none" onClick={() => setStep(2)}>
                      ادامه به سند اختتامیه
                    </Button>
                  ) : temporaryPreview.lines.length === 0 ? (
                    <Button type="primary" className="bg-leather-600 hover:!bg-leather-500 border-none" onClick={() => setStep(2)}>
                      ادامه به سند اختتامیه
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      loading={submitting}
                      disabled={!retainedAccountId || !temporaryPreview.lines.length || Boolean(sourceYear?.is_closed)}
                      className="bg-leather-600 hover:!bg-leather-500 border-none"
                      onClick={handleIssueTemporaryClosing}
                    >
                      صدور و قطعی‌سازی سند بستن موقت
                    </Button>
                  )}
                </Space>
              </div>
            </Card>
          )}

          {step === 2 && (
            <Card
              title="پیش‌نمایش سند اختتامیه (بستن حساب‌های دائمی)"
              className="rounded-2xl"
              extra={
                hasPerm ? (
                  <Tag color="green" icon={<CheckCircleOutlined />}>
                    صادر شده (شماره {toPersianNumber(existingLinks.get('fiscal_year_close_permanent')?.entry_no || '-')})
                  </Tag>
                ) : (
                  <Tag color="orange">مبلغ کل: {formatPersianPrice(permanentPreview.totalAmount)}</Tag>
                )
              }
            >
              {!tempStepSatisfied && (
                <Alert
                  type="warning"
                  showIcon
                  className="mb-4"
                  message="ابتدا سند بستن حساب‌های موقت را صادر کنید تا سود/زیان دوره به سود و زیان انباشته منتقل شود."
                />
              )}
              <Table rowKey={(r, idx) => `${r.account_id}-${idx}`} size="small" columns={lineColumns} dataSource={permanentPreview.closingLines} pagination={{ pageSize: 15 }} scroll={{ x: 760 }} />
              <div className="mt-4 flex justify-between">
                <Button onClick={() => setStep(1)}>مرحله قبل</Button>
                <Space>
                  {hasPerm ? (
                    <Button type="primary" className="bg-leather-600 hover:!bg-leather-500 border-none" onClick={() => setStep(3)}>
                      ادامه به سند افتتاحیه
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      loading={submitting}
                      disabled={!tempStepSatisfied || !closingAccountId || !openingAccountId || !permanentPreview.closingLines.length || Boolean(sourceYear?.is_closed)}
                      className="bg-leather-600 hover:!bg-leather-500 border-none"
                      onClick={handleIssuePermanentClosing}
                    >
                      صدور سند اختتامیه و بستن سال مالی
                    </Button>
                  )}
                </Space>
              </div>
            </Card>
          )}

          {step === 3 && (
            <Card
              title="پیش‌نمایش سند افتتاحیه در سال مالی جدید"
              className="rounded-2xl"
              extra={
                hasOpen ? (
                  <Tag color="green" icon={<CheckCircleOutlined />}>
                    صادر شده (شماره {toPersianNumber(existingLinks.get('fiscal_year_open_entry')?.entry_no || '-')})
                  </Tag>
                ) : targetYear ? (
                  <Tag color="blue">سال مقصد: {targetYear.title}</Tag>
                ) : (
                  <Tag color="orange">سال مقصد انتخاب نشده</Tag>
                )
              }
            >
              {!targetYear && (
                <Alert
                  type="info"
                  showIcon
                  className="mb-4"
                  message="برای صدور سند افتتاحیه، یک سال مالی مقصد انتخاب کنید یا سال جدید بسازید."
                  action={<Button size="small" onClick={() => setCreateYearOpen(true)}>ایجاد سال مالی جدید</Button>}
                />
              )}
              <Table rowKey={(r, idx) => `${r.account_id}-${idx}`} size="small" columns={lineColumns} dataSource={permanentPreview.openingLines} pagination={{ pageSize: 15 }} scroll={{ x: 760 }} />
              <div className="mt-4 flex justify-between">
                <Button onClick={() => setStep(2)}>مرحله قبل</Button>
                <Button
                  type="primary"
                  loading={submitting}
                  disabled={hasOpen || !hasPerm || !targetYear || !permanentPreview.openingLines.length}
                  className="bg-emerald-600 hover:!bg-emerald-500 border-none"
                  onClick={handleIssueOpeningEntry}
                >
                  صدور و قطعی‌سازی سند افتتاحیه
                </Button>
              </div>
            </Card>
          )}
        </Spin>
      </div>

      <Modal
        title="ایجاد سال مالی جدید"
        open={createYearOpen}
        onCancel={() => setCreateYearOpen(false)}
        onOk={handleCreateYear}
        confirmLoading={creatingYear}
        okText="ایجاد سال مالی"
        cancelText="انصراف"
        destroyOnHidden
      >
        <Form form={createYearForm} layout="vertical">
          <Form.Item name="title" label="عنوان سال مالی" rules={[{ required: true, message: 'عنوان را وارد کنید' }]}>
            <Input placeholder="مثلاً سال مالی ۱۴۰۶" />
          </Form.Item>
          <Form.Item name="start_date" label="تاریخ شروع" rules={[{ required: true, message: 'تاریخ شروع را انتخاب کنید' }]}>
            <PersianDatePicker type="DATE" />
          </Form.Item>
          <Form.Item name="end_date" label="تاریخ پایان" rules={[{ required: true, message: 'تاریخ پایان را انتخاب کنید' }]}>
            <PersianDatePicker type="DATE" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default AccountingFiscalClosingPage;
