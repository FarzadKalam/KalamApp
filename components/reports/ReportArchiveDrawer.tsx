import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App,
  Badge,
  Button,
  Checkbox,
  Drawer,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Spin,
  Statistic,
  Table,
  Tag,
} from 'antd';
import {
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  HistoryOutlined,
  SearchOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import { formatReportMetricValue as formatMetricValue } from '../../supabase/functions/_shared/report-field-presentation';
import {
  compareReportSnapshots,
  REPORT_ARCHIVE_MODULE_ID,
  REPORT_COMPARE_MAX_ITEMS,
  type ReportSnapshotMetadata,
  type ReportSnapshotRecord,
  type ReportSnapshotSource,
  type ReportSnapshotSummaryPayload,
  type ReportSnapshotTag,
} from '../../utils/reportArchive';
import {
  deleteReportSnapshot,
  fetchReportSnapshotPayloads,
  listReportSnapshots,
  updateReportSnapshotMeta,
} from '../../utils/reportArchiveService';
import { syncRecordTags } from '../../utils/recordTags';
import TagInput from '../TagInput';
import SimpleBarChart from './SimpleBarChart';
import SimpleLineChart from './SimpleLineChart';
import SimplePieChart from './SimplePieChart';
import ReportSystemMetaFooter from './ReportSystemMetaFooter';
import { scheduleOverlayLockRelease } from '../../utils/overlayLocks';

const LIVE_SNAPSHOT_ID = '__live_report__';

type Props = {
  open: boolean;
  onClose: () => void;
  reportId: string;
  reportName: string;
  currencyLabel: string;
  livePayload: ReportSnapshotSummaryPayload | null;
  liveConfigFingerprint: string;
  canDeleteSnapshots: boolean;
  canSaveSnapshots: boolean;
  refreshToken?: number;
  onOpenSaveModal?: () => void;
};

const formatDateTimeFa = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return toPersianNumber(
      new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date),
    );
  } catch {
    return '—';
  }
};

const ReportArchiveDrawer: React.FC<Props> = ({
  open,
  onClose,
  reportId,
  reportName,
  currencyLabel,
  livePayload,
  liveConfigFingerprint,
  canDeleteSnapshots,
  canSaveSnapshots,
  refreshToken = 0,
  onOpenSaveModal,
}) => {
  const { message } = App.useApp();
  const [items, setItems] = useState<ReportSnapshotMetadata[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<{ captured_at: string; id: string } | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | ReportSnapshotSource>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [allTags, setAllTags] = useState<ReportSnapshotTag[]>([]);
  const drawerBodyRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const [compareMode, setCompareMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareEntries, setCompareEntries] = useState<
    Array<{
      id: string;
      label: string;
      captured_at: string;
      source: ReportSnapshotSource | 'live';
      config_fingerprint: string;
      payload: ReportSnapshotSummaryPayload;
    }>
  >([]);

  const [viewingSnapshot, setViewingSnapshot] = useState<ReportSnapshotRecord | null>(null);
  const [viewingLoading, setViewingLoading] = useState(false);
  const [editingMeta, setEditingMeta] = useState<ReportSnapshotMetadata | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTags, setEditTags] = useState<ReportSnapshotTag[]>([]);
  const [savingMeta, setSavingMeta] = useState(false);

  const loadTags = useCallback(async () => {
    try {
      const { data } = await supabase.from('tags').select('id,title,color').order('title', { ascending: true });
      setAllTags((data || []) as ReportSnapshotTag[]);
    } catch {
      setAllTags([]);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadList = useCallback(
    async (append: boolean, cursorArg?: { captured_at: string; id: string } | null) => {
      if (!reportId) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await listReportSnapshots({
          reportId,
          limit: 15,
          cursor: append ? cursorArg : null,
          search: debouncedSearch,
          source: sourceFilter,
          tagId: tagFilter,
        });
        setItems((current) => {
          if (!append) return res.items;
          const seen = new Set(current.map((item) => item.id));
          return [...current, ...res.items.filter((item) => !seen.has(item.id))];
        });
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
      } catch {
        message.error('خواندن آرشیو گزارش ناموفق بود.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedSearch, message, reportId, sourceFilter, tagFilter],
  );

  useEffect(() => {
    if (!open) return;
    void loadTags();
    void loadList(false, null);
  }, [loadList, loadTags, open, refreshToken]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return undefined;
    }
    if (!wasOpenRef.current) return undefined;
    wasOpenRef.current = false;
    setViewingSnapshot(null);
    setEditingMeta(null);
    setCompareModalOpen(false);
    setCompareMode(false);
    setSelectedIds([]);
    return scheduleOverlayLockRelease(120);
  }, [open]);

  useEffect(() => () => {
    scheduleOverlayLockRelease(80);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setViewingSnapshot(null);
    setEditingMeta(null);
    setCompareModalOpen(false);
    setCompareMode(false);
    setSelectedIds([]);
    onClose();
    scheduleOverlayLockRelease(160);
  }, [onClose]);

  const toggleSelect = (id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= REPORT_COMPARE_MAX_ITEMS) {
        message.warning(`در حالت مقایسه حداکثر ${toPersianNumber(REPORT_COMPARE_MAX_ITEMS)} نسخه قابل انتخاب است.`);
        return current;
      }
      return [...current, id];
    });
  };

  const handleOpenSnapshot = async (meta: ReportSnapshotMetadata) => {
    setViewingLoading(true);
    try {
      const records = await fetchReportSnapshotPayloads([meta.id]);
      if (!records[0]) {
        message.error('نسخهٔ انتخاب‌شده پیدا نشد یا دسترسی ندارید.');
        return;
      }
      setViewingSnapshot(records[0]);
    } catch {
      message.error('خواندن جزئیات نسخهٔ گزارش ناموفق بود.');
    } finally {
      setViewingLoading(false);
    }
  };

  const handleRunCompare = async () => {
    if (selectedIds.length < 2) {
      message.warning('حداقل ۲ نسخه را برای مقایسه انتخاب کنید.');
      return;
    }
    setCompareLoading(true);
    try {
      const snapshotIds = selectedIds.filter((id) => id !== LIVE_SNAPSHOT_ID);
      const loaded = snapshotIds.length > 0 ? await fetchReportSnapshotPayloads(snapshotIds) : [];
      const loadedMap = new Map(loaded.map((row) => [row.id, row]));
      const entries: typeof compareEntries = [];
      selectedIds.forEach((id) => {
        if (id === LIVE_SNAPSHOT_ID && livePayload) {
          entries.push({
            id: LIVE_SNAPSHOT_ID,
            label: 'گزارش لحظه‌ای (فعلی)',
            captured_at: livePayload.captured_at,
            source: 'live',
            config_fingerprint: liveConfigFingerprint,
            payload: livePayload,
          });
        } else {
          const rec = loadedMap.get(id);
          if (rec) {
            entries.push({
              id: rec.id,
              label: rec.name,
              captured_at: rec.captured_at,
              source: rec.source,
              config_fingerprint: rec.config_fingerprint,
              payload: rec.summary_payload,
            });
          }
        }
      });
      if (entries.length < 2) {
        message.error('دادهٔ کافی برای مقایسه دریافت نشد.');
        return;
      }
      setCompareEntries(entries);
      setCompareModalOpen(true);
    } catch {
      message.error('آماده‌سازی مقایسه ناموفق بود.');
    } finally {
      setCompareLoading(false);
    }
  };

  const comparison = useMemo(
    () => (compareEntries.length >= 2 ? compareReportSnapshots(compareEntries) : null),
    [compareEntries],
  );

  const handleDelete = async (snapshotId: string) => {
    try {
      await deleteReportSnapshot(snapshotId);
      setItems((current) => current.filter((item) => item.id !== snapshotId));
      setSelectedIds((current) => current.filter((id) => id !== snapshotId));
      message.success('نسخهٔ گزارش حذف شد.');
    } catch {
      message.error('حذف نسخهٔ گزارش ناموفق بود یا دسترسی ندارید.');
    }
  };

  const handleSaveMeta = async () => {
    if (!editingMeta || !editName.trim()) {
      message.error('نام نسخهٔ گزارش الزامی است.');
      return;
    }
    setSavingMeta(true);
    try {
      await updateReportSnapshotMeta({
        snapshotId: editingMeta.id,
        name: editName.trim(),
        description: editDescription.trim(),
      });
      await syncRecordTags(supabase, REPORT_ARCHIVE_MODULE_ID, editingMeta.id, editTags).catch(() => {});
      setItems((current) =>
        current.map((item) =>
          item.id === editingMeta.id
            ? { ...item, name: editName.trim(), description: editDescription.trim() || null, tags: editTags }
            : item,
        ),
      );
      setEditingMeta(null);
      message.success('اطلاعات نسخهٔ گزارش به‌روزرسانی شد.');
    } catch {
      message.error('ویرایش اطلاعات نسخه ناموفق بود.');
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={handleCloseDrawer}
        width={680}
        styles={{ wrapper: { maxWidth: '100vw' } }}
        zIndex={1050}
        destroyOnHidden
        afterOpenChange={(nextOpen) => {
          if (!nextOpen) {
            scheduleOverlayLockRelease(80);
          }
        }}
        title={
          <div className="flex items-center gap-2">
            <HistoryOutlined />
            <span>آرشیو گزارش — {reportName}</span>
          </div>
        }
        extra={
          <div className="flex flex-wrap items-center gap-2">
            {canSaveSnapshots && onOpenSaveModal && (
              <Button size="small" onClick={onOpenSaveModal}>
                ذخیرهٔ نتایج
              </Button>
            )}
            <Button
              size="small"
              type={compareMode ? 'primary' : 'default'}
              icon={<SwapOutlined />}
              onClick={() => {
                setCompareMode((prev) => !prev);
                setSelectedIds([]);
              }}
            >
              {compareMode ? 'خروج از مقایسه' : 'مقایسه'}
            </Button>
          </div>
        }
      >
        <div ref={drawerBodyRef} className="space-y-4">
          <div className="space-y-2 rounded-2xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-white/5">
            <Input
              allowClear
              prefix={<SearchOutlined className="text-gray-400" />}
              placeholder="جستجو در نام و توضیحات نسخه‌ها"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                size="small"
                value={sourceFilter}
                onChange={(val) => setSourceFilter(val as 'all' | ReportSnapshotSource)}
                options={[
                  { label: 'همه', value: 'all' },
                  { label: 'دستی', value: 'manual' },
                  { label: 'دوره‌ای', value: 'scheduled' },
                ]}
              />
              <Select
                allowClear
                size="small"
                className="min-w-[160px] flex-1"
                placeholder="فیلتر برچسب"
                value={tagFilter || undefined}
                onChange={(val) => setTagFilter(val || null)}
                getPopupContainer={() => drawerBodyRef.current || document.body}
                options={allTags.map((tag) => ({ label: tag.title, value: tag.id }))}
              />
            </div>
          </div>

          {compareMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/20">
              <div className="text-xs font-bold text-amber-800 dark:text-amber-200">
                حداکثر {toPersianNumber(REPORT_COMPARE_MAX_ITEMS)} نسخه انتخاب کنید (انتخاب‌شده: {toPersianNumber(selectedIds.length)})
              </div>
              <Button
                type="primary"
                size="small"
                loading={compareLoading}
                disabled={selectedIds.length < 2}
                icon={<SwapOutlined />}
                onClick={() => void handleRunCompare()}
              >
                مقایسهٔ نسخه‌های انتخاب‌شده
              </Button>
            </div>
          )}

          {/* Live current report card always first */}
          {livePayload && (
            <div className="rounded-2xl border-2 border-leather-400/70 bg-leather-50/40 p-4 dark:border-leather-700 dark:bg-leather-950/20">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {compareMode && (
                    <Checkbox
                      checked={selectedIds.includes(LIVE_SNAPSHOT_ID)}
                      onChange={() => toggleSelect(LIVE_SNAPSHOT_ID)}
                    />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge status="processing" />
                      <span className="font-black text-gray-800 dark:text-white">گزارش لحظه‌ای (فعلی)</span>
                      <Tag color="gold" className="!m-0">زنده</Tag>
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      تعداد نتیجه: <span className="font-bold persian-number">{toPersianNumber(livePayload.total_row_count)}</span>
                      {' · '}
                      گروه‌ها: <span className="font-bold persian-number">{toPersianNumber(livePayload.group_count)}</span>
                      {' · '}
                      {formatDateTimeFa(livePayload.captured_at)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10"><Spin /></div>
          ) : items.length === 0 ? (
            <Empty
              description="هنوز نتیجهٔ ذخیره‌شده‌ای در آرشیو این گزارش وجود ندارد"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition-colors dark:border-gray-700 dark:bg-white/5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {compareMode && (
                        <Checkbox
                          checked={selectedIds.includes(item.id)}
                          onChange={() => toggleSelect(item.id)}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-black text-gray-800 dark:text-white">{item.name}</span>
                          <Tag color={item.source === 'scheduled' ? 'cyan' : 'blue'} className="!m-0">
                            {item.source === 'scheduled' ? 'دوره‌ای' : 'دستی'}
                          </Tag>
                        </div>
                        {item.description && (
                          <div className="mt-1 text-xs text-gray-500">{item.description}</div>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                          <span className="inline-flex items-center gap-1">
                            <ClockCircleOutlined /> {formatDateTimeFa(item.captured_at)}
                          </span>
                          <span>تعداد: <span className="font-bold persian-number">{toPersianNumber(item.row_count)}</span></span>
                          {item.source === 'scheduled' && item.expires_at && (
                            <Tag className="!m-0">حذف خودکار: {formatDateTimeFa(item.expires_at)}</Tag>
                          )}
                        </div>
                        {item.tags && item.tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {item.tags.map((tag) => (
                              <Tag key={tag.id} color={tag.color || 'default'} className="!m-0">
                                {tag.title}
                              </Tag>
                            ))}
                          </div>
                        )}
                        <div className="mt-2">
                          <ReportSystemMetaFooter
                            compact
                            createdBy={item.created_by}
                            updatedBy={item.updated_by}
                            createdAt={item.created_at}
                            updatedAt={item.updated_at}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-2 dark:border-gray-700/70">
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      loading={viewingLoading}
                      onClick={() => void handleOpenSnapshot(item)}
                    >
                      مشاهده
                    </Button>
                    <Button
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => {
                        setEditingMeta(item);
                        setEditName(item.name);
                        setEditDescription(item.description || '');
                        setEditTags(item.tags || []);
                      }}
                    >
                      ویرایش مشخصات
                    </Button>
                    {canDeleteSnapshots && (
                      <Popconfirm
                        title="حذف نسخهٔ گزارش"
                        description="آیا از حذف این نتیجهٔ ذخیره‌شده مطمئن هستید؟"
                        okText="حذف"
                        cancelText="انصراف"
                        onConfirm={() => void handleDelete(item.id)}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />}>
                          حذف
                        </Button>
                      </Popconfirm>
                    )}
                  </div>
                </div>
              ))}

              {hasMore && (
                <div className="pt-2 text-center">
                  <Button
                    loading={loadingMore}
                    onClick={() => void loadList(true, nextCursor)}
                  >
                    بارگذاری نسخه‌های قدیمی‌تر
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Drawer>

      {/* Single snapshot viewer modal */}
      <Modal
        open={Boolean(viewingSnapshot)}
        onCancel={() => {
          setViewingSnapshot(null);
          scheduleOverlayLockRelease(120);
        }}
        footer={null}
        width="min(1080px, 96vw)"
        zIndex={1100}
        title={viewingSnapshot ? `نسخهٔ گزارش: ${viewingSnapshot.name}` : 'نسخهٔ گزارش'}
        destroyOnHidden
      >
        {viewingSnapshot && (
          <div ref={drawerBodyRef} className="space-y-4">
            <Alert
              type="info"
              showIcon
              message={`این نما تصویر ثابت مربوط به ${formatDateTimeFa(viewingSnapshot.captured_at)} است (دادهٔ لحظه‌ای نیست).`}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-gray-200 p-3 dark:border-gray-700">
                <Statistic
                  title="تعداد ردیف"
                  value={viewingSnapshot.summary_payload.total_row_count}
                  formatter={(v) => toPersianNumber(v)}
                />
              </div>
              <div className="rounded-2xl border border-gray-200 p-3 dark:border-gray-700">
                <Statistic
                  title="تعداد گروه‌ها"
                  value={viewingSnapshot.summary_payload.group_count}
                  formatter={(v) => toPersianNumber(v)}
                />
              </div>
              <div className="rounded-2xl border border-gray-200 p-3 dark:border-gray-700">
                <Statistic
                  title={viewingSnapshot.summary_payload.active_metric_label || 'معیار'}
                  value={viewingSnapshot.summary_payload.total_metric_value}
                  formatter={(v) =>
                    formatMetricValue(
                      Number(v || 0),
                      String(viewingSnapshot.summary_payload.active_metric_field_type || 'number'),
                      currencyLabel,
                    )
                  }
                />
              </div>
            </div>

            {viewingSnapshot.summary_payload.groups.length > 0 && (
              <>
                {viewingSnapshot.summary_payload.output_modes.includes('bar') && (
                  <SimpleBarChart
                    items={viewingSnapshot.summary_payload.groups.map((g) => ({
                      label: g.label,
                      value: g.value,
                      count: g.row_count,
                      tone: g.tone,
                    }))}
                    valueLabel={viewingSnapshot.summary_payload.active_metric_label}
                  />
                )}
                {viewingSnapshot.summary_payload.output_modes.includes('pie') && (
                  <SimplePieChart
                    items={viewingSnapshot.summary_payload.groups.map((g) => ({
                      label: g.label,
                      value: g.value,
                      count: g.row_count,
                      tone: g.tone,
                    }))}
                    valueLabel={viewingSnapshot.summary_payload.active_metric_label}
                  />
                )}
                {viewingSnapshot.summary_payload.output_modes.includes('line') && (
                  <SimpleLineChart
                    items={viewingSnapshot.summary_payload.groups.map((g) => ({
                      label: g.label,
                      value: g.value,
                      count: g.row_count,
                      tone: g.tone,
                    }))}
                  />
                )}
                <Table
                  size="small"
                  rowKey="key"
                  pagination={{ pageSize: 15 }}
                  dataSource={viewingSnapshot.summary_payload.groups}
                  columns={[
                    { title: 'گروه', dataIndex: 'label', key: 'label' },
                    {
                      title: viewingSnapshot.summary_payload.active_metric_label || 'مقدار',
                      dataIndex: 'value',
                      key: 'value',
                      render: (v) =>
                        formatMetricValue(
                          Number(v || 0),
                          String(viewingSnapshot.summary_payload.active_metric_field_type || 'number'),
                          currencyLabel,
                        ),
                    },
                    {
                      title: 'تعداد',
                      dataIndex: 'row_count',
                      key: 'row_count',
                      render: (v) => toPersianNumber(v),
                    },
                  ]}
                />
              </>
            )}

            {viewingSnapshot.summary_payload.groups_truncated && (
              <div className="text-xs text-amber-600">
                برای سبک ماندن آرشیو، فقط بخش خلاصهٔ گروه‌های اصلی این نسخه ذخیره شده است.
              </div>
            )}

            <ReportSystemMetaFooter
              createdBy={viewingSnapshot.created_by}
              updatedBy={viewingSnapshot.updated_by}
              createdAt={viewingSnapshot.created_at}
              updatedAt={viewingSnapshot.updated_at}
            />
          </div>
        )}
      </Modal>

      {/* Edit snapshot metadata modal */}
      <Modal
        open={Boolean(editingMeta)}
        title="ویرایش مشخصات نسخهٔ گزارش"
        okText="ذخیره تغییرات"
        cancelText="انصراف"
        confirmLoading={savingMeta}
        onOk={() => void handleSaveMeta()}
        onCancel={() => {
          setEditingMeta(null);
          scheduleOverlayLockRelease(120);
        }}
        zIndex={1100}
        destroyOnHidden
      >
        <div className="space-y-4 pt-2">
          <div>
            <div className="mb-1 text-sm font-bold">نام</div>
            <Input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={140} />
          </div>
          <div>
            <div className="mb-1 text-sm font-bold">توضیحات</div>
            <Input.TextArea rows={3} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} maxLength={600} />
          </div>
          <div>
            <div className="mb-1 text-sm font-bold">برچسب‌ها</div>
            <TagInput
              recordId={editingMeta?.id}
              moduleId={REPORT_ARCHIVE_MODULE_ID}
              initialTags={editTags}
              onChange={(next) => setEditTags(Array.isArray(next) ? next : [])}
            />
          </div>
        </div>
      </Modal>

      {/* Side-by-side comparison modal */}
      <Modal
        open={compareModalOpen}
        onCancel={() => {
          setCompareModalOpen(false);
          scheduleOverlayLockRelease(120);
        }}
        footer={null}
        width="min(1360px, 98vw)"
        zIndex={1100}
        title="مقایسهٔ کنار هم نسخه‌های گزارش"
        destroyOnHidden
      >
        {comparison && (
          <div className="space-y-5">
            {comparison.structure_mismatch && (
              <Alert
                type="warning"
                showIcon
                message="ساختار یا فیلترهای گزارش در بین نسخه‌های انتخاب‌شده یکسان نیست؛ مقایسه روی کلیدهای مشترک انجام شده است."
              />
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {comparison.items.map((item) => (
                <div key={item.id} className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-700 dark:bg-white/5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="truncate font-black text-gray-800 dark:text-white">{item.label}</span>
                    <Tag color={item.source === 'live' ? 'gold' : item.source === 'scheduled' ? 'cyan' : 'blue'} className="!m-0">
                      {item.source === 'live' ? 'زنده' : item.source === 'scheduled' ? 'دوره‌ای' : 'دستی'}
                    </Tag>
                  </div>
                  <div className="mb-2 text-[11px] text-gray-500">{formatDateTimeFa(item.captured_at)}</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-gray-400">تعداد</div>
                      <div className="font-bold persian-number">{toPersianNumber(item.row_count)}</div>
                    </div>
                    <div>
                      <div className="text-gray-400">{item.metric_label}</div>
                      <div className="font-bold persian-number">
                        {formatMetricValue(item.total_metric_value, item.metric_field_type, currencyLabel)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {comparison.total_delta !== null && (
              <div className="rounded-2xl border border-gray-200 px-4 py-3 text-sm dark:border-gray-700">
                تغییر کل از اولین تا آخرین نسخهٔ انتخاب‌شده:{' '}
                <span className={`font-black persian-number ${comparison.total_delta < 0 ? 'text-red-600' : 'text-green-600'}`}>
                  {comparison.total_delta > 0 ? '+' : ''}
                  {formatMetricValue(comparison.total_delta, comparison.items[0]?.metric_field_type || 'number', currencyLabel)}
                  {comparison.total_delta_percent !== null ? ` (${comparison.total_delta_percent > 0 ? '+' : ''}${toPersianNumber(comparison.total_delta_percent)}٪)` : ''}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {compareEntries.map((entry) => (
                <div key={entry.id} className="rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <div className="mb-3 font-bold text-gray-800 dark:text-white">{entry.label}</div>
                  <SimpleBarChart
                    items={(entry.payload.groups || []).slice(0, 12).map((g) => ({
                      label: g.label,
                      value: g.value,
                      count: g.row_count,
                      tone: g.tone,
                    }))}
                    valueLabel={entry.payload.active_metric_label}
                  />
                </div>
              ))}
            </div>

            <Table
              size="small"
              rowKey="key"
              scroll={{ x: true }}
              pagination={{ pageSize: 20 }}
              dataSource={comparison.rows}
              columns={[
                { title: 'گروه', dataIndex: 'label', key: 'label', fixed: 'left' },
                ...comparison.items.map((item) => ({
                  title: item.label,
                  key: item.id,
                  render: (_: any, row: any) =>
                    row.values[item.id] === null
                      ? '—'
                      : formatMetricValue(Number(row.values[item.id] || 0), item.metric_field_type, currencyLabel),
                })),
                {
                  title: 'تغییر',
                  key: 'delta',
                  render: (_: any, row: any) =>
                    row.delta_from_first === null ? (
                      '—'
                    ) : (
                      <span className={row.delta_from_first < 0 ? 'font-bold text-red-600' : 'font-bold text-green-600'}>
                        {row.delta_from_first > 0 ? '+' : ''}
                        {toPersianNumber(row.delta_from_first)}
                        {row.delta_percent !== null ? ` (${toPersianNumber(row.delta_percent)}٪)` : ''}
                      </span>
                    ),
                },
              ]}
            />
          </div>
        )}
      </Modal>
    </>
  );
};

export default ReportArchiveDrawer;
