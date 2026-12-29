import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Button, Card, Col, Empty, Row, Skeleton, Space, Statistic, Tag, Typography } from 'antd';
import {
  AccountBookOutlined,
  ArrowRightOutlined,
  PhoneOutlined,
  ReloadOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { supabase } from '../supabaseClient';
import OperationalFinancialOverviewPanel from '../components/accounting/OperationalFinancialOverviewPanel';
import { useCurrencyConfig } from '../utils/currency';
import { toFaErrorMessage } from '../utils/errorMessageFa';
import {
  formatPersianPrice,
  safeJalaliFormat,
  toPersianNumber,
} from '../utils/persianNumberFormatter';
import type {
  OperationalFinancialEntityPrintField,
  OperationalFinancialEntityType,
} from '../utils/operationalFinancialOverview';
import {
  OPERATIONAL_ACCOUNT_BALANCE_STATUS_OPTIONS,
  OPERATIONAL_ACCOUNT_ROLE_OPTIONS,
} from '../modules/operationalAccountTurnoversConfig';

const { Title, Text } = Typography;

type OperationalAccountTurnoverRow = {
  id: string;
  org_id: string;
  name: string;
  system_code?: string | null;
  mobile?: string | null;
  primary_entity_type: OperationalFinancialEntityType;
  primary_entity_id: string;
  roles?: string[] | null;
  is_multi_role?: boolean;
  customer_id?: string | null;
  supplier_id?: string | null;
  employee_id?: string | null;
  opening_debit?: number | null;
  opening_credit?: number | null;
  opening_balance?: number | null;
  turnover_debit?: number | null;
  turnover_credit?: number | null;
  total_debit?: number | null;
  total_credit?: number | null;
  final_balance?: number | null;
  final_balance_abs?: number | null;
  balance_status?: 'debtor' | 'creditor' | 'settled' | string | null;
  transaction_count?: number | null;
  last_activity_at?: string | null;
};

const ROLE_META: Record<string, { label: string; color: string; pathPrefix: string }> = {
  customer: { label: 'مشتری', color: 'blue', pathPrefix: '/customers' },
  supplier: { label: 'تامین‌کننده', color: 'purple', pathPrefix: '/suppliers' },
  employee: { label: 'کارمند', color: 'cyan', pathPrefix: '/employees' },
};

const getBalanceSideLabel = (value: number) => {
  if (value > 0) return 'بدهکار';
  if (value < 0) return 'بستانکار';
  return 'تسویه';
};

const OperationalAccountCardPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { label: currencyLabel } = useCurrencyConfig();

  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<OperationalAccountTurnoverRow | null>(null);
  const [refreshSeed, setRefreshSeed] = useState(0);

  const loadRecord = useCallback(async () => {
    const normalizedId = String(id || '').trim();
    if (!normalizedId) {
      setRecord(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('operational_account_turnovers')
        .select('*')
        .eq('id', normalizedId)
        .maybeSingle();
      if (error) throw error;
      setRecord((data as OperationalAccountTurnoverRow | null) || null);
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'بارگذاری اطلاعات کارت حساب ناموفق بود.'));
      setRecord(null);
    } finally {
      setLoading(false);
    }
  }, [id, message]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  const roleList = useMemo(() => {
    if (!record) return [] as string[];
    if (Array.isArray(record.roles)) return record.roles.filter(Boolean);
    return [record.primary_entity_type].filter(Boolean);
  }, [record]);

  const entityPrintFields = useMemo<OperationalFinancialEntityPrintField[]>(() => {
    if (!record) return [];
    const roleLabels = roleList
      .map((role) => OPERATIONAL_ACCOUNT_ROLE_OPTIONS.find((item) => item.value === role)?.label || role)
      .join('، ');
    const fields: OperationalFinancialEntityPrintField[] = [
      { key: 'name', label: 'نام مخاطب', group: 'اطلاعات مخاطب', printValue: record.name || '-' },
      { key: 'roles', label: 'نقش‌ها', group: 'اطلاعات مخاطب', printValue: roleLabels || '-' },
    ];
    if (record.system_code) {
      fields.push({ key: 'system_code', label: 'کد مخاطب', group: 'اطلاعات مخاطب', printValue: record.system_code });
    }
    if (record.mobile) {
      fields.push({ key: 'mobile', label: 'موبایل / تلفن', group: 'اطلاعات مخاطب', printValue: record.mobile });
    }
    return fields;
  }, [record, roleList]);

  const balanceStatusMeta = useMemo(() => {
    const status = String(record?.balance_status || 'settled');
    return (
      OPERATIONAL_ACCOUNT_BALANCE_STATUS_OPTIONS.find((item) => item.value === status)
      || { label: 'تسویه', value: 'settled', color: 'default' }
    );
  }, [record?.balance_status]);

  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-[1440px] mx-auto">
        <Card className="rounded-2xl">
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="p-4 md:p-6 max-w-[1440px] mx-auto">
        <Card className="rounded-2xl">
          <Empty
            description="کارت حساب عملیاتی مورد نظر یافت نشد یا دسترسی مشاهده آن را ندارید."
          >
            <Button
              type="primary"
              icon={<ArrowRightOutlined />}
              onClick={() => navigate('/operational_account_turnovers')}
            >
              بازگشت به گردش حساب عملیاتی
            </Button>
          </Empty>
        </Card>
      </div>
    );
  }

  const openingBalance = Number(record.opening_balance || 0);
  const totalDebit = Number(record.total_debit || 0);
  const totalCredit = Number(record.total_credit || 0);
  const finalBalance = Number(record.final_balance || 0);

  return (
    <div className="p-3 md:p-6 max-w-[1480px] mx-auto pb-20">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Space wrap>
          <Button
            icon={<ArrowRightOutlined />}
            onClick={() => navigate('/operational_account_turnovers')}
          >
            بازگشت به فهرست گردش حساب عملیاتی
          </Button>
        </Space>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            setRefreshSeed((seed) => seed + 1);
            void loadRecord();
          }}
        >
          بروزرسانی
        </Button>
      </div>

      <Card className="rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm mb-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-leather-50 text-leather-600 dark:bg-leather-900/30 dark:text-leather-300">
                <AccountBookOutlined className="text-xl" />
              </span>
              <div className="min-w-0">
                <Title level={4} className="!m-0 truncate">
                  {record.name}
                </Title>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  {record.system_code ? (
                    <Tag className="!m-0 persian-number">کد: {toPersianNumber(record.system_code)}</Tag>
                  ) : null}
                  {record.mobile ? (
                    <span className="inline-flex items-center gap-1 persian-number" dir="ltr">
                      <PhoneOutlined />
                      {toPersianNumber(record.mobile)}
                    </span>
                  ) : null}
                  {record.last_activity_at ? (
                    <span>
                      آخرین گردش:{' '}
                      <span className="persian-number font-medium">
                        {toPersianNumber(safeJalaliFormat(record.last_activity_at, 'YYYY/MM/DD'))}
                      </span>
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              {roleList.map((role) => {
                const meta = ROLE_META[role];
                if (!meta) return null;
                const linkedId =
                  role === 'customer'
                    ? record.customer_id
                    : role === 'supplier'
                      ? record.supplier_id
                      : record.employee_id;
                return linkedId ? (
                  <Button
                    key={role}
                    size="small"
                    type="default"
                    icon={role === 'employee' ? <UserOutlined /> : <TeamOutlined />}
                    onClick={() => navigate(`${meta.pathPrefix}/${linkedId}`)}
                  >
                    مشاهده پروفایل {meta.label}
                  </Button>
                ) : (
                  <Tag key={role} color={meta.color} className="!m-0">
                    {meta.label}
                  </Tag>
                );
              })}
              {record.is_multi_role ? (
                <Tag color="gold" className="!m-0">
                  حساب تجمیعی چندنقشی
                </Tag>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-1 shrink-0">
            <Text type="secondary" className="text-xs">
              وضعیت نهایی حساب عملیاتی
            </Text>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black persian-number text-gray-900 dark:text-white">
                {formatPersianPrice(Math.abs(finalBalance))}
              </span>
              <span className="text-xs text-gray-500">{currencyLabel}</span>
              <Tag color={balanceStatusMeta.color} className="!m-0 text-xs font-bold">
                {balanceStatusMeta.label}
              </Tag>
            </div>
          </div>
        </div>

        <Row gutter={[12, 12]} className="mt-5">
          <Col xs={12} sm={12} md={6}>
            <Card size="small" className="rounded-xl bg-gray-50/70 dark:bg-white/5 border-gray-100 dark:border-gray-800">
              <Statistic
                title="مانده اول دوره"
                value={formatPersianPrice(Math.abs(openingBalance))}
                suffix={
                  <span className="text-xs text-gray-500">
                    {currencyLabel} ({getBalanceSideLabel(openingBalance)})
                  </span>
                }
                valueStyle={{ fontSize: 16, fontWeight: 700 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card size="small" className="rounded-xl bg-gray-50/70 dark:bg-white/5 border-gray-100 dark:border-gray-800">
              <Statistic
                title="جمع بدهکار"
                value={formatPersianPrice(totalDebit)}
                suffix={<span className="text-xs text-gray-500">{currencyLabel}</span>}
                valueStyle={{ fontSize: 16, fontWeight: 700 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card size="small" className="rounded-xl bg-gray-50/70 dark:bg-white/5 border-gray-100 dark:border-gray-800">
              <Statistic
                title="جمع بستانکار"
                value={formatPersianPrice(totalCredit)}
                suffix={<span className="text-xs text-gray-500">{currencyLabel}</span>}
                valueStyle={{ fontSize: 16, fontWeight: 700 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card size="small" className="rounded-xl bg-gray-50/70 dark:bg-white/5 border-gray-100 dark:border-gray-800">
              <Statistic
                title="تعداد گردش ثبت‌شده"
                value={toPersianNumber(Number(record.transaction_count || 0))}
                suffix={<span className="text-xs text-gray-500">ردیف</span>}
                valueStyle={{ fontSize: 16, fontWeight: 700 }}
              />
            </Card>
          </Col>
        </Row>
      </Card>

      <OperationalFinancialOverviewPanel
        key={`${record.primary_entity_type}:${record.primary_entity_id}:${refreshSeed}`}
        entityType={record.primary_entity_type}
        entityId={record.primary_entity_id}
        entityPrintFields={entityPrintFields}
      />
    </div>
  );
};

export default OperationalAccountCardPage;
