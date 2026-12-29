import React, { useMemo, useState } from 'react';
import { App, Button, Modal, Progress, Space, Switch, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import {
  getJournalizableModuleMeta,
  issueAccountingEntriesBatch,
  type BatchIssueItemResult,
} from '../../utils/accountingBatchPosting';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import { getRecordTitle } from '../../utils/recordTitle';
import { MODULES } from '../../moduleRegistry';

const { Text } = Typography;

interface BulkAccountingIssueModalProps {
  open: boolean;
  moduleId: string;
  selectedIds: string[];
  selectedRows?: Array<Record<string, any>>;
  onClose: () => void;
  onCompleted?: () => void;
}

const OUTCOME_TAG: Record<BatchIssueItemResult['outcome'], { label: string; color: string }> = {
  created: { label: 'پیش‌نویس صادر شد', color: 'blue' },
  posted: { label: 'صادر و قطعی شد', color: 'green' },
  existing: { label: 'قبلاً سند داشت', color: 'default' },
  warning: { label: 'صادر شد (با هشدار)', color: 'orange' },
  failed: { label: 'ناموفق', color: 'red' },
};

const BulkAccountingIssueModal: React.FC<BulkAccountingIssueModalProps> = ({
  open,
  moduleId,
  selectedIds,
  selectedRows = [],
  onClose,
  onCompleted,
}) => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [includePayments, setIncludePayments] = useState(true);
  const [autoPost, setAutoPost] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<BatchIssueItemResult[] | null>(null);

  const meta = useMemo(() => getJournalizableModuleMeta(moduleId), [moduleId]);
  const rowsById = useMemo(
    () => new Map(selectedRows.map((row) => [String(row?.id || ''), row])),
    [selectedRows],
  );

  const handleRun = async () => {
    if (!selectedIds.length || !meta) return;
    setRunning(true);
    setProgress({ current: 0, total: selectedIds.length });
    setResults(null);
    try {
      const modConfig = MODULES[moduleId];
      const items = selectedIds.map((id) => {
        const row = rowsById.get(String(id));
        const title = row && modConfig
          ? getRecordTitle(row, modConfig)
          : String(row?.system_code || row?.name || row?.serial_no || row?.description || meta.label);
        return { moduleId, recordId: String(id), title };
      });

      const batchResults = await issueAccountingEntriesBatch({
        supabase,
        items,
        includePayments,
        autoPost,
        onProgress: (current, total) => setProgress({ current, total }),
      });

      setResults(batchResults);
      const createdCount = batchResults.filter((r) => r.outcome === 'created' || r.outcome === 'posted' || r.outcome === 'warning').length;
      const failedCount = batchResults.filter((r) => r.outcome === 'failed').length;
      if (createdCount > 0) {
        message.success(`برای ${toPersianNumber(createdCount)} رکورد سند حسابداری صادر شد.`);
      } else if (failedCount > 0) {
        message.warning('هیچ سند جدیدی صادر نشد. جزئیات خطاها را بررسی کنید.');
      } else {
        message.info('رکوردهای انتخاب‌شده قبلاً سند حسابداری داشتند.');
      }
      onCompleted?.();
    } finally {
      setRunning(false);
    }
  };

  const handleClose = () => {
    if (running) return;
    setResults(null);
    setProgress({ current: 0, total: 0 });
    onClose();
  };

  const columns: ColumnsType<BatchIssueItemResult> = [
    { title: 'عنوان رکورد', dataIndex: 'title', key: 'title', width: 200 },
    {
      title: 'وضعیت',
      dataIndex: 'outcome',
      key: 'outcome',
      width: 150,
      render: (value: BatchIssueItemResult['outcome']) => {
        const tag = OUTCOME_TAG[value];
        return <Tag color={tag.color}>{tag.label}</Tag>;
      },
    },
    { title: 'توضیح', dataIndex: 'message', key: 'message' },
    {
      title: 'سند',
      key: 'action',
      width: 110,
      render: (_, row) => row.journalEntryId ? (
        <Button
          type="link"
          size="small"
          onClick={() => {
            handleClose();
            navigate(`/journal_entries/${row.journalEntryId}`);
          }}
        >
          مشاهده سند
        </Button>
      ) : null,
    },
  ];

  const percent = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <Modal
      title={`صدور سند حسابداری گروهی (${meta?.label || moduleId})`}
      open={open}
      onCancel={handleClose}
      width={780}
      destroyOnHidden
      footer={[
        <Button key="close" onClick={handleClose} disabled={running}>
          {results ? 'بستن' : 'انصراف'}
        </Button>,
        !results ? (
          <Button
            key="run"
            type="primary"
            loading={running}
            onClick={handleRun}
            className="bg-leather-600 hover:!bg-leather-500 border-none"
          >
            شروع صدور سند ({toPersianNumber(selectedIds.length)} مورد)
          </Button>
        ) : null,
      ]}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-white/5 p-4 space-y-3">
          <div className="text-sm text-gray-700 dark:text-gray-200">
            تعداد رکوردهای انتخاب‌شده: <strong className="persian-number">{toPersianNumber(selectedIds.length)}</strong>
          </div>
          {meta?.kind === 'invoice' && (
            <div className="flex items-center justify-between gap-3">
              <Text>صدور هم‌زمان سند پرداخت‌های ثبت‌شده</Text>
              <Switch checked={includePayments} onChange={setIncludePayments} disabled={running || Boolean(results)} />
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div>قطعی‌سازی خودکار اسناد تراز و بی‌خطا</div>
              <Text type="secondary" className="text-xs">در صورت وجود هشدار یا ناترازی، سند به‌صورت پیش‌نویس می‌ماند.</Text>
            </div>
            <Switch checked={autoPost} onChange={setAutoPost} disabled={running || Boolean(results)} />
          </div>
        </div>

        {(running || results) && (
          <Progress
            percent={percent}
            status={running ? 'active' : results?.some((r) => r.outcome === 'failed') ? 'exception' : 'success'}
            format={() => `${toPersianNumber(progress.current)} / ${toPersianNumber(progress.total)}`}
          />
        )}

        {results && (
          <div className="space-y-2">
            <Space wrap>
              <Tag color="green">
                صادرشده: {toPersianNumber(results.filter((r) => r.outcome === 'created' || r.outcome === 'posted' || r.outcome === 'warning').length)}
              </Tag>
              <Tag>قبلاً سند داشت: {toPersianNumber(results.filter((r) => r.outcome === 'existing').length)}</Tag>
              <Tag color="red">ناموفق: {toPersianNumber(results.filter((r) => r.outcome === 'failed').length)}</Tag>
            </Space>
            <Table
              rowKey={(r) => `${r.moduleId}:${r.recordId}`}
              size="small"
              columns={columns}
              dataSource={results}
              pagination={{ pageSize: 8, showSizeChanger: false }}
              scroll={{ x: 640 }}
            />
          </div>
        )}
      </div>
    </Modal>
  );
};

export default BulkAccountingIssueModal;
