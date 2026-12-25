import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Input,
  Modal,
  Row,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { appFeedback } from '../../utils/appFeedback';
import { toFaErrorMessage } from '../../utils/errorMessageFa';

const { Title, Text } = Typography;

type BackupRow = {
  id: string;
  backup_name: string;
  backup_type: 'scheduled' | 'manual' | 'pre_restore';
  storage_target: 'local' | 's3' | 'rclone' | 'local+offsite';
  size_bytes: number;
  sha256: string | null;
  status: 'available' | 'missing' | 'corrupted';
  verify_status: 'unverified' | 'verified' | 'failed';
  verified_at: string | null;
  verify_summary: string | null;
  last_error: string | null;
  created_at: string;
};

type BackupJobRow = {
  id: string;
  job_type: 'backup_now' | 'verify_restore' | 'restore';
  target_backup_id: string | null;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  requested_at: string;
  started_at: string | null;
  finished_at: string | null;
  result_summary: string | null;
  error_message: string | null;
};

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  const units = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** idx;
  return `${value.toLocaleString('fa-IR', { maximumFractionDigits: idx === 0 ? 0 : 1 })} ${units[idx]}`;
};

const formatDateTimeFa = (value: string | null | undefined): string => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fa-IR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const backupTypeMeta: Record<BackupRow['backup_type'], { label: string; color: string }> = {
  scheduled: { label: 'زمان‌بندی‌شده', color: 'blue' },
  manual: { label: 'دستی', color: 'cyan' },
  pre_restore: { label: 'ایمنی پیش از بازگردانی', color: 'gold' },
};

const storageTargetLabel: Record<BackupRow['storage_target'], string> = {
  local: 'سرور اصلی',
  s3: 'فضای ابری S3',
  rclone: 'فضای خارج از سرور',
  'local+offsite': 'سرور + فضای ابری',
};

const verifyMeta: Record<BackupRow['verify_status'], { label: string; color: string }> = {
  verified: { label: 'تست‌شده و سالم', color: 'green' },
  unverified: { label: 'تست‌نشده', color: 'default' },
  failed: { label: 'خطا در تست', color: 'red' },
};

const jobTypeLabel: Record<BackupJobRow['job_type'], string> = {
  backup_now: 'بکاپ دستی',
  verify_restore: 'تست بازیابی امن',
  restore: 'بازگردانی دیتابیس',
};

const jobStatusMeta: Record<BackupJobRow['status'], { label: string; color: string }> = {
  pending: { label: 'در صف اجرا', color: 'orange' },
  running: { label: 'در حال انجام', color: 'processing' },
  succeeded: { label: 'انجام شد', color: 'green' },
  failed: { label: 'ناموفق', color: 'red' },
};

const mapBackupRpcError = (error: unknown): string => {
  const message = String((error as { message?: string } | null)?.message || '');
  if (message.includes('permission denied')) return 'برای مدیریت بکاپ‌ها به دسترسی ویرایش تازه سیستم نیاز دارید.';
  if (message.includes('backup_job_already_queued')) return 'یک عملیات مشابه یا بازگردانی هم‌اکنون در صف اجرا است؛ لطفاً چند لحظه صبر کنید.';
  if (message.includes('restore_confirmation_required')) return 'برای بازگردانی باید عبارت RESTORE را دقیق وارد کنید.';
  if (message.includes('backup_not_available')) return 'این فایل بکاپ دیگر روی سرور در دسترس نیست.';
  return toFaErrorMessage(error, 'ثبت درخواست بکاپ ناموفق بود.');
};

const SaasAdminBackups: React.FC = () => {
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [jobs, setJobs] = useState<BackupJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupRow | null>(null);
  const [confirmPhrase, setConfirmPhrase] = useState('');

  const loadData = useCallback(async (silent = false) => {
    try {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);

      const [backupsRes, jobsRes] = await Promise.all([
        supabase
          .from('system_backups')
          .select('id,backup_name,backup_type,storage_target,size_bytes,sha256,status,verify_status,verified_at,verify_summary,last_error,created_at')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('system_backup_jobs')
          .select('id,job_type,target_backup_id,status,requested_at,started_at,finished_at,result_summary,error_message')
          .order('requested_at', { ascending: false })
          .limit(20),
      ]);

      if (backupsRes.error) throw backupsRes.error;
      if (jobsRes.error) throw jobsRes.error;

      setBackups((backupsRes.data as BackupRow[]) || []);
      setJobs((jobsRes.data as BackupJobRow[]) || []);
    } catch (error) {
      setLoadError(toFaErrorMessage(error, 'بارگذاری فهرست بکاپ‌ها ناموفق بود. اگر این صفحه تازه‌اضافه شده، ابتدا به‌روزرسانی دیتابیس را روی سرور اجرا کنید.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const hasActiveJob = useMemo(
    () => jobs.some((job) => job.status === 'pending' || job.status === 'running'),
    [jobs]
  );

  useEffect(() => {
    if (!hasActiveJob) return undefined;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [hasActiveJob, loadData]);

  const backupNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of backups) {
      map.set(row.id, row.backup_name);
    }
    return map;
  }, [backups]);

  const latestBackup = useMemo(
    () => backups.find((row) => row.status === 'available') || null,
    [backups]
  );

  const latestVerified = useMemo(
    () => backups.find((row) => row.verify_status === 'verified' && row.verified_at) || null,
    [backups]
  );

  const requestJob = async (
    jobType: BackupJobRow['job_type'],
    targetBackupId?: string,
    phrase?: string
  ) => {
    setSubmitting(true);
    try {
      const { error } = await supabase.rpc('request_system_backup_job', {
        p_job_type: jobType,
        p_target_backup_id: targetBackupId || null,
        p_confirmation_phrase: phrase || null,
      });
      if (error) throw error;

      const label = jobTypeLabel[jobType];
      appFeedback.success({
        title: `درخواست «${label}» ثبت شد`,
        description: 'سرویس پشتیبان سرور ظرف حدود یک دقیقه آن را اجرا می‌کند و وضعیت اینجا به‌روز می‌شود.',
      });
      if (jobType === 'restore') {
        setRestoreTarget(null);
        setConfirmPhrase('');
      }
      await loadData(true);
    } catch (error) {
      appFeedback.error({
        title: 'ثبت درخواست ناموفق بود',
        description: mapBackupRpcError(error),
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-leather-600 text-white">
            <DatabaseOutlined />
          </div>
          <div>
            <Title level={4} className="!mb-0">بکاپ و بازیابی اطلاعات</Title>
            <Text type="secondary" className="text-xs">
              مدیریت سادهٔ پشتیبان‌های پایگاه داده — ویژهٔ مدیران تازه سیستم
            </Text>
          </div>
        </div>

        <Space wrap>
          <Button
            icon={<ReloadOutlined spin={refreshing} />}
            onClick={() => void loadData(true)}
            loading={refreshing}
          >
            به‌روزرسانی
          </Button>
          <Button
            type="primary"
            icon={<CloudUploadOutlined />}
            loading={submitting}
            disabled={hasActiveJob}
            onClick={() => void requestJob('backup_now')}
          >
            گرفتن بکاپ همین الان
          </Button>
        </Space>
      </div>

      {loadError && (
        <Alert type="error" showIcon message="خطا در خواندن اطلاعات بکاپ" description={loadError} />
      )}

      {hasActiveJob && (
        <Alert
          type="info"
          showIcon
          icon={<ClockCircleOutlined />}
          message="یک عملیات بکاپ یا بررسی در صف/حال اجرا است"
          description="این صفحه به‌صورت خودکار هر ۱۰ ثانیه تازه می‌شود تا نتیجه را ببینید."
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Card className="rounded-2xl border-0 shadow-sm">
            <Statistic
              title="بکاپ‌های در دسترس"
              value={backups.filter((b) => b.status === 'available').length}
              prefix={<DatabaseOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="rounded-2xl border-0 shadow-sm">
            <Statistic
              title="حجم آخرین بکاپ"
              value={latestBackup ? formatBytes(latestBackup.size_bytes) : '—'}
              valueStyle={{ fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="rounded-2xl border-0 shadow-sm">
            <Statistic
              title="آخرین تست سالم"
              value={latestVerified ? formatDateTimeFa(latestVerified.verified_at) : 'ثبت نشده'}
              prefix={<SafetyCertificateOutlined className="text-green-600" />}
              valueStyle={{ fontSize: 16 }}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="rounded-2xl border-0 shadow-sm">
            <Statistic
              title="عملیات در صف"
              value={jobs.filter((j) => j.status === 'pending' || j.status === 'running').length}
              prefix={<HistoryOutlined />}
            />
          </Card>
        </Col>
      </Row>

      <Card
        className="rounded-2xl border-0 shadow-sm"
        title="فهرست بکاپ‌ها"
        extra={<Text type="secondary" className="text-xs">تست بازیابی امن به اطلاعات زنده دست نمی‌زند.</Text>}
      >
        <Table<BackupRow>
          rowKey="id"
          dataSource={backups}
          size="middle"
          scroll={{ x: 760 }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          locale={{
            emptyText: (
              <Empty description="هنوز بکاپی ثبت نشده است. با دکمهٔ بالا یا زمان‌بندی شبانهٔ سرور اولین بکاپ ثبت می‌شود." />
            ),
          }}
          columns={[
            {
              title: 'نام نسخه',
              dataIndex: 'backup_name',
              render: (name: string, row) => (
                <div>
                  <div className="font-medium" dir="ltr">{name}</div>
                  <Text type="secondary" className="text-xs">{formatDateTimeFa(row.created_at)}</Text>
                </div>
              ),
            },
            {
              title: 'نوع',
              dataIndex: 'backup_type',
              render: (type: BackupRow['backup_type']) => (
                <Tag color={backupTypeMeta[type]?.color || 'default'}>
                  {backupTypeMeta[type]?.label || type}
                </Tag>
              ),
            },
            {
              title: 'محل ذخیره',
              dataIndex: 'storage_target',
              render: (target: BackupRow['storage_target']) => storageTargetLabel[target] || target,
            },
            {
              title: 'حجم',
              dataIndex: 'size_bytes',
              render: (size: number) => formatBytes(size),
            },
            {
              title: 'سلامت بازیابی',
              dataIndex: 'verify_status',
              render: (status: BackupRow['verify_status'], row) => (
                <div className="flex flex-col gap-1">
                  <Tag
                    icon={status === 'verified' ? <CheckCircleOutlined /> : status === 'failed' ? <WarningOutlined /> : undefined}
                    color={verifyMeta[status]?.color || 'default'}
                  >
                    {verifyMeta[status]?.label || status}
                  </Tag>
                  {row.verified_at && (
                    <Text type="secondary" className="text-[11px]">{formatDateTimeFa(row.verified_at)}</Text>
                  )}
                </div>
              ),
            },
            {
              title: 'وضعیت',
              dataIndex: 'status',
              render: (status: BackupRow['status']) => (
                <Tag color={status === 'available' ? 'green' : status === 'missing' ? 'default' : 'red'}>
                  {status === 'available' ? 'آماده' : status === 'missing' ? 'حذف‌شده از سرور' : 'ناقص'}
                </Tag>
              ),
            },
            {
              title: 'اقدام',
              key: 'actions',
              render: (_, row) => (
                <Space wrap size="small">
                  <Button
                    size="small"
                    icon={<SafetyCertificateOutlined />}
                    disabled={row.status !== 'available' || submitting || hasActiveJob}
                    onClick={() => void requestJob('verify_restore', row.id)}
                  >
                    تست امن
                  </Button>
                  <Button
                    size="small"
                    danger
                    disabled={row.status !== 'available' || submitting || hasActiveJob}
                    onClick={() => {
                      setConfirmPhrase('');
                      setRestoreTarget(row);
                    }}
                  >
                    بازگردانی
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card className="rounded-2xl border-0 shadow-sm" title="تاریخچهٔ عملیات">
        <Table<BackupJobRow>
          rowKey="id"
          dataSource={jobs}
          size="small"
          scroll={{ x: 640 }}
          pagination={{ pageSize: 8, showSizeChanger: false }}
          locale={{ emptyText: <Empty description="هنوز درخواستی ثبت نشده است." /> }}
          columns={[
            {
              title: 'نوع عملیات',
              dataIndex: 'job_type',
              render: (jobType: BackupJobRow['job_type']) => jobTypeLabel[jobType] || jobType,
            },
            {
              title: 'نسخهٔ هدف',
              dataIndex: 'target_backup_id',
              render: (targetId: string | null) =>
                targetId ? (
                  <span dir="ltr">{backupNameById.get(targetId) || 'نسخهٔ آرشیوشده'}</span>
                ) : (
                  '—'
                ),
            },
            {
              title: 'وضعیت',
              dataIndex: 'status',
              render: (status: BackupJobRow['status']) => (
                <Tag color={jobStatusMeta[status]?.color || 'default'}>
                  {jobStatusMeta[status]?.label || status}
                </Tag>
              ),
            },
            {
              title: 'زمان ثبت',
              dataIndex: 'requested_at',
              render: (value: string) => formatDateTimeFa(value),
            },
            {
              title: 'نتیجه',
              key: 'result',
              render: (_, row) => (
                <Text type={row.error_message ? 'danger' : 'secondary'} className="text-xs">
                  {row.error_message || row.result_summary || '—'}
                </Text>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={Boolean(restoreTarget)}
        title="تأیید بازگردانی پایگاه داده"
        okText="ثبت درخواست بازگردانی"
        cancelText="انصراف"
        okButtonProps={{
          danger: true,
          disabled: confirmPhrase.trim() !== 'RESTORE',
          loading: submitting,
        }}
        onCancel={() => {
          setRestoreTarget(null);
          setConfirmPhrase('');
        }}
        onOk={() => {
          if (!restoreTarget) return;
          void requestJob('restore', restoreTarget.id, confirmPhrase.trim());
        }}
      >
        <div className="space-y-4">
          <Alert
            type="warning"
            showIcon
            message="اقدام حساس روی داده‌های اصلی"
            description="پیش از بازگردانی، سیستم به‌صورت خودکار یک بکاپ ایمنی جدید از وضعیت فعلی می‌گیرد. با این حال، در زمان بازگردانی بهتر است کاربران فعال نباشند."
          />
          {restoreTarget && (
            <div className="rounded-xl border border-slate-200 p-3 text-sm dark:border-dark-border">
              <div><Text type="secondary">نسخهٔ انتخاب‌شده: </Text><span dir="ltr">{restoreTarget.backup_name}</span></div>
              <div><Text type="secondary">تاریخ بکاپ: </Text>{formatDateTimeFa(restoreTarget.created_at)}</div>
              <div><Text type="secondary">وضعیت تست سلامت: </Text>{verifyMeta[restoreTarget.verify_status]?.label}</div>
            </div>
          )}
          <div>
            <Text className="mb-1 block text-xs">
              برای تأیید نهایی، کلمهٔ <Text strong code>RESTORE</Text> را وارد کنید:
            </Text>
            <Input
              dir="ltr"
              value={confirmPhrase}
              onChange={(event) => setConfirmPhrase(event.target.value)}
              placeholder="RESTORE"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SaasAdminBackups;
