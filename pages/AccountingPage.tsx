import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Empty, Row, Spin, Statistic, Typography } from 'antd';
import {
  ApartmentOutlined,
  AuditOutlined,
  BankOutlined,
  CreditCardOutlined,
  FileDoneOutlined,
  FileTextOutlined,
  FundProjectionScreenOutlined,
  NodeIndexOutlined,
  ProfileOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { formatPersianPrice, toPersianNumber } from '../utils/persianNumberFormatter';
import { ACCOUNTING_PERMISSION_KEY, fetchCurrentUserRoleContext } from '../utils/permissions';
import { canFieldAction } from '../utils/fieldAccess';
import { useCurrencyConfig } from '../utils/currency';
import { ACCOUNTING_REPORTS, getAccountingReportPath } from '../utils/accountingReports';
import { fetchAccountingPendingOverview } from '../utils/accountingBatchPosting';

const { Title, Text } = Typography;

type AccountingStats = {
  draftEntries: number;
  postedEntries: number;
  unjournaledCount: number;
  dueChequesSoon: number;
  receivableBalance: number;
  payableBalance: number;
};

const DEFAULT_STATS: AccountingStats = {
  draftEntries: 0,
  postedEntries: 0,
  unjournaledCount: 0,
  dueChequesSoon: 0,
  receivableBalance: 0,
  payableBalance: 0,
};

const AccountingPage: React.FC = () => {
  const navigate = useNavigate();
  const { label: currencyLabel } = useCurrencyConfig();
  const [loading, setLoading] = useState(true);
  const [canViewPage, setCanViewPage] = useState(true);
  const [sectionPerms, setSectionPerms] = useState<Record<string, boolean>>({});
  const [moduleViewPerms, setModuleViewPerms] = useState<Record<string, boolean>>({});
  const [stats, setStats] = useState<AccountingStats>(DEFAULT_STATS);

  const canShowSection = (key: string) => {
    if (sectionPerms.__all === false) return false;
    return sectionPerms[key] !== false;
  };

  useEffect(() => {
    let active = true;

    const fetchPermissionsAndData = async () => {
      setLoading(true);
      try {
        const context = await fetchCurrentUserRoleContext(supabase);
        if (!context.userId) {
          if (active) {
            setCanViewPage(false);
            setLoading(false);
          }
          return;
        }

        const permissions = context.permissions || {};
        const accountingPerms = permissions?.[ACCOUNTING_PERMISSION_KEY] || {};
        const canViewAccounting =
          accountingPerms.view !== false &&
          accountingPerms.fields?.dashboard_page !== false;

        const moduleIds = [
          'journal_entries',
          'chart_of_accounts',
          'cheques',
          'fiscal_years',
          'accounting_event_rules',
          'cost_centers',
          'cash_boxes',
          'bank_accounts',
          'petty_funds',
          'barters',
          'operational_account_turnovers',
        ];

        const modulePermMap = moduleIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = permissions?.[id]?.view !== false;
          return acc;
        }, {});
        modulePermMap.cash_bank =
          canViewAccounting &&
          canFieldAction(accountingPerms, 'cash_bank_page', 'view') &&
          canFieldAction(permissions?.cash_bank_operations, 'amount', 'view');
        modulePermMap.batch_posting =
          canViewAccounting &&
          accountingPerms.fields?.batch_posting !== false &&
          permissions?.journal_entries?.edit !== false;
        modulePermMap.fiscal_closing =
          canViewAccounting &&
          accountingPerms.fields?.fiscal_closing !== false &&
          permissions?.journal_entries?.edit !== false;

        if (active) {
          setCanViewPage(canViewAccounting);
          setSectionPerms(canViewAccounting ? accountingPerms.fields || {} : { __all: false });
          setModuleViewPerms(modulePermMap);
        }

        if (!canViewAccounting) {
          if (active) setLoading(false);
          return;
        }

        const today = new Date();
        const dueDate = new Date(today);
        dueDate.setDate(today.getDate() + 7);
        const dueDateStr = dueDate.toISOString().slice(0, 10);

        const [pendingOverview, chequesRes, salesRes, purchaseRes] = await Promise.all([
          fetchAccountingPendingOverview(supabase),
          supabase
            .from('cheques')
            .select('id', { count: 'exact', head: true })
            .in('status', ['new', 'in_bank'])
            .lte('due_date', dueDateStr),
          supabase.from('invoices').select('remaining_balance').limit(1000),
          supabase.from('purchase_invoices').select('remaining_balance').limit(1000),
        ]);

        const receivableBalance = (salesRes.data || []).reduce(
          (sum: number, row: any) => sum + (Number(row?.remaining_balance) || 0),
          0,
        );
        const payableBalance = (purchaseRes.data || []).reduce(
          (sum: number, row: any) => sum + (Number(row?.remaining_balance) || 0),
          0,
        );

        if (active) {
          setStats({
            draftEntries: pendingOverview.draftEntriesCount,
            postedEntries: pendingOverview.postedEntriesCount,
            unjournaledCount: pendingOverview.unjournaledCount,
            dueChequesSoon: chequesRes.count ?? 0,
            receivableBalance,
            payableBalance,
          });
        }
      } catch {
        if (active) {
          setCanViewPage(false);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchPermissionsAndData();
    return () => {
      active = false;
    };
  }, []);

  const operationLinks = useMemo(
    () => [
      { key: 'journal_entries', title: 'اسناد حسابداری', icon: <FileTextOutlined />, path: '/journal_entries' },
      { key: 'batch_posting', title: 'صدور سند گروهی', icon: <FileDoneOutlined />, path: '/accounting/batch-posting' },
      { key: 'account_review', title: 'مرور حساب ها', icon: <NodeIndexOutlined />, path: '/accounting/account-review' },
      { key: 'operational_account_turnovers', title: 'گردش حساب عملیاتی', icon: <ProfileOutlined />, path: '/operational_account_turnovers' },
      { key: 'chart_of_accounts', title: 'جدول حساب ها', icon: <NodeIndexOutlined />, path: '/chart_of_accounts' },
      { key: 'cheques', title: 'چک ها', icon: <CreditCardOutlined />, path: '/cheques' },
      { key: 'cash_bank', title: 'نقد و بانک', icon: <BankOutlined />, path: '/cash_bank_operations' },
      { key: 'barters', title: 'تهاترها', icon: <ApartmentOutlined />, path: '/barters' },
      { key: 'fiscal_closing', title: 'بستن سال مالی', icon: <AuditOutlined />, path: '/accounting/fiscal-closing' },
    ],
    [],
  );

  const settingsLinks = useMemo(
    () => [
      { key: 'accounting_settings', title: 'تنظیمات حسابداری', icon: <SettingOutlined />, path: '/accounting/settings' },
    ],
    [],
  );

  const featuredReports = useMemo(
    () =>
      ACCOUNTING_REPORTS.filter((report) =>
        ['account_review', 'income_statement', 'balance_sheet', 'trial_balance', 'journal_book', 'general_ledger'].includes(report.key),
      ),
    [],
  );

  if (loading) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!canViewPage) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Empty description="دسترسی به داشبورد حسابداری ندارید" />
      </div>
    );
  }

  const hasPendingActions = stats.unjournaledCount > 0 || stats.draftEntries > 0;

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto animate-fadeIn">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 p-6 min-h-[70vh] transition-colors">
        <div className="mb-6">
          <Title level={3} className="!mb-1">داشبورد حسابداری</Title>
          <Text className="text-gray-500">نمای کلی مالی، وضعیت صدور اسناد، صورت‌های مالی و تنظیمات حسابداری</Text>
        </div>

        {hasPendingActions && (
          <Alert
            type="info"
            showIcon
            className="mb-6 rounded-2xl"
            message="اسناد در انتظار صدور یا قطعی‌سازی"
            description={
              <span>
                اکنون <strong className="persian-number">{toPersianNumber(stats.unjournaledCount)}</strong> رکورد عملیاتی سندنشده و{' '}
                <strong className="persian-number">{toPersianNumber(stats.draftEntries)}</strong> سند پیش‌نویس در انتظار قطعی‌سازی دارید. گزارش‌های رسمی و مرور حساب‌ها به‌صورت پیش‌فرض فقط اسناد قطعی‌شده را نمایش می‌دهند.
              </span>
            }
            action={
              moduleViewPerms.batch_posting !== false ? (
                <Button type="primary" size="small" className="bg-leather-600 hover:!bg-leather-500 border-none" onClick={() => navigate('/accounting/batch-posting')}>
                  صدور / قطعی‌سازی گروهی
                </Button>
              ) : undefined
            }
          />
        )}

        {canShowSection('overview_cards') && (
          <Row gutter={[16, 16]} className="mb-6">
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic title="اسناد پیش‌نویس" value={toPersianNumber(stats.draftEntries)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic title="اسناد قطعی‌شده" value={toPersianNumber(stats.postedEntries)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic title="رکوردهای سندنشده (نمونه اخیر)" value={toPersianNumber(stats.unjournaledCount)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic title="چک‌های سررسید ۷ روزه" value={toPersianNumber(stats.dueChequesSoon)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={12}>
              <Card>
                <Statistic
                  title="مانده عملیاتی فاکتورهای فروش"
                  value={formatPersianPrice(stats.receivableBalance)}
                  suffix={currencyLabel}
                />
                <Text type="secondary" className="text-xs">مبتنی بر فاکتورهای ثبت‌شده (مستقل از صدور سند حسابداری)</Text>
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={12}>
              <Card>
                <Statistic
                  title="مانده عملیاتی فاکتورهای خرید"
                  value={formatPersianPrice(stats.payableBalance)}
                  suffix={currencyLabel}
                />
                <Text type="secondary" className="text-xs">مبتنی بر فاکتورهای خرید ثبت‌شده (مستقل از صدور سند حسابداری)</Text>
              </Card>
            </Col>
          </Row>
        )}

        {canShowSection('operation_links') && (
          <Card title="عملیات ضروری" className="mb-6">
            <Row gutter={[12, 12]}>
              {operationLinks
                .filter((item) => moduleViewPerms[item.key] !== false)
                .map((item) => (
                  <Col xs={24} sm={12} lg={6} key={item.key}>
                    <Button block icon={item.icon} onClick={() => navigate(item.path)} style={{ height: '40px' }}>
                      {item.title}
                    </Button>
                  </Col>
                ))}
            </Row>
          </Card>
        )}

        {canShowSection('reports_hub') && (
          <Card
            title="گزارشات و صورت‌های مالی"
            extra={
              <Button type="link" onClick={() => navigate('/accounting/reports')}>
                مشاهده همه
              </Button>
            }
            className="mb-6"
          >
            <Row gutter={[12, 12]}>
              {featuredReports.map((report) => {
                const Icon =
                  report.key === 'trial_balance'
                    ? FundProjectionScreenOutlined
                    : report.key === 'journal_book'
                      ? ProfileOutlined
                      : report.icon;
                return (
                  <Col xs={24} sm={12} lg={8} key={report.key}>
                    <Button
                      block
                      icon={<Icon />}
                      onClick={() => navigate(getAccountingReportPath(report))}
                      style={{ height: '40px' }}
                    >
                      {report.title}
                    </Button>
                  </Col>
                );
              })}
            </Row>
          </Card>
        )}

        {canShowSection('settings_links') && (
          <Card title="تنظیمات حسابداری">
            <Row gutter={[12, 12]}>
              {settingsLinks
                .filter((item) => moduleViewPerms[item.key] !== false)
                .map((item) => (
                  <Col xs={24} sm={12} lg={8} key={item.key}>
                    <Button block icon={item.icon} onClick={() => navigate(item.path)}>
                      {item.title}
                    </Button>
                  </Col>
                ))}
            </Row>
          </Card>
        )}
      </div>
    </div>
  );
};

export default AccountingPage;
