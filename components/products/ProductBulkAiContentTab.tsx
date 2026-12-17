import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import { BulbOutlined, CloudUploadOutlined, EditOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { normalizeProductSiteSlug } from '../../supabase/functions/external-connectors/product-site-slug';

type CandidateContent = {
  title: string;
  short_description: string;
  description: string;
  seo_title: string;
  seo_description: string;
  slug: string;
  focus_keyword: string;
  site_image_url: string;
  site_image_alt: string;
  updated_at?: string | null;
};

type CandidateRow = {
  id: string;
  name: string;
  sku: string;
  category: string;
  categoryLabel: string;
  subgroup: string;
  subgroupLabel: string;
  mainUnit: string;
  deliveryTime: string;
  externalId: string | null;
  hasContent: boolean;
  isComplete: boolean;
  contentStatus: 'draft' | 'review' | 'none';
  content: CandidateContent | null;
};

type BulkMode = 'fill_missing' | 'rewrite_all' | 'edit_with_instruction';

type Props = {
  connectionId: string;
  orgId?: string;
  callWoo: (body: Record<string, unknown>) => Promise<any>;
};

const displaySlug = (slug: string) => {
  try { return decodeURIComponent(slug || ''); } catch { return slug || ''; }
};

const ProductBulkAiContentTab: React.FC<Props> = ({ connectionId, callWoo }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [categories, setCategories] = useState<Array<{ value: string; label: string }>>([]);
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [mode, setMode] = useState<BulkMode>('fill_missing');
  const [instruction, setInstruction] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [running, setRunning] = useState<'generate' | 'publish' | null>(null);
  const stopRef = useRef(false);
  const [progress, setProgress] = useState<{
    visible: boolean;
    percent: number;
    status: 'active' | 'success' | 'exception' | 'normal';
    text: string;
    succeeded: number;
    skipped: number;
    failed: number;
  }>({ visible: false, percent: 0, status: 'normal', text: '', succeeded: 0, skipped: 0, failed: 0 });

  const [editingRow, setEditingRow] = useState<CandidateRow | null>(null);
  const [editDraft, setEditDraft] = useState<CandidateContent>({
    title: '', short_description: '', description: '', seo_title: '', seo_description: '',
    slug: '', focus_keyword: '', site_image_url: '', site_image_alt: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: { action: 'list_product_site_content_candidates', connectionId },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.message || 'دریافت فهرست محصولات ناموفق بود.');
      setRows(Array.isArray(data.products) ? data.products : []);
      setCategories(Array.isArray(data.categories) ? data.categories : []);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'بارگذاری فهرست محتوای محصولات ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [connectionId, message]);

  useEffect(() => { void loadCandidates(); }, [loadCandidates]);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rows.filter((row) => {
      if (onlyMissing && row.isComplete) return false;
      if (categoryFilter && row.category !== categoryFilter) return false;
      if (q) {
        const hay = `${row.name} ${row.sku} ${row.categoryLabel} ${row.subgroupLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, onlyMissing, categoryFilter, searchText]);

  const runBulkGenerate = async () => {
    if (!selectedIds.length) {
      message.warning('ابتدا حداقل یک محصول را انتخاب کنید.');
      return;
    }
    stopRef.current = false;
    setRunning('generate');
    const batchSize = 5;
    const total = selectedIds.length;
    let processed = 0;
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;
    setProgress({
      visible: true, percent: 2, status: 'active',
      text: `در حال ارسال به «ایجنت محتوا» (${total} محصول)...`, succeeded: 0, skipped: 0, failed: 0,
    });
    try {
      for (let i = 0; i < total; i += batchSize) {
        if (stopRef.current) break;
        const chunk = selectedIds.slice(i, i + batchSize);
        const { data, error } = await supabase.functions.invoke('ai-assistant', {
          body: {
            action: 'bulk_generate_product_site_content',
            productIds: chunk,
            mode,
            instruction: instruction.trim() || undefined,
          },
        });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.message || 'خطا در تولید محتوای دسته‌ای');
        succeeded += Array.isArray(data.items) ? data.items.length : 0;
        skipped += Array.isArray(data.skipped) ? data.skipped.length : 0;
        failed += Array.isArray(data.failed) ? data.failed.length : 0;
        processed += chunk.length;
        const pct = Math.min(100, Math.round((processed / total) * 100));
        setProgress({
          visible: true,
          percent: pct,
          status: stopRef.current ? 'normal' : processed < total ? 'active' : failed > 0 ? 'exception' : 'success',
          text: processed < total
            ? `پیش‌نویس ${processed} از ${total} محصول توسط «ایجنت محتوا» در حال تولید است...`
            : `تولید پیش‌نویس پایان یافت؛ برای بررسی و انتشار روی دکمه‌های پایین اقدام کنید.`,
          succeeded, skipped, failed,
        });
      }
      await loadCandidates();
      message.success(`تولید پیش‌نویس با «ایجنت محتوا» انجام شد (${succeeded} مورد آمادهٔ بازبینی).`);
    } catch (err) {
      const msg = toFaErrorMessage(err, 'تولید محتوای گروهی ناموفق بود.');
      setProgress((prev) => ({ ...prev, status: 'exception', text: msg }));
      message.error(msg);
    } finally {
      setRunning(null);
    }
  };

  const runBulkPublish = async () => {
    const publishable = rows.filter((r) => selectedIds.includes(r.id) && r.hasContent);
    if (!publishable.length) {
      message.warning('هیچ محصول انتخاب‌شده‌ای محتوای ذخیره‌شده برای انتشار ندارد.');
      return;
    }
    stopRef.current = false;
    setRunning('publish');
    const total = publishable.length;
    let succeeded = 0;
    let failed = 0;
    setProgress({
      visible: true, percent: 2, status: 'active',
      text: `در حال انتشار ${total} محصول روی فروشگاه ووکامرس...`, succeeded: 0, skipped: 0, failed: 0,
    });
    try {
      for (let i = 0; i < total; i++) {
        if (stopRef.current) break;
        const row = publishable[i];
        try {
          await callWoo({
            action: 'sync_record',
            id: connectionId,
            module: 'products',
            direction: 'to_site',
            localId: row.id,
            externalId: row.externalId,
          });
          succeeded += 1;
        } catch {
          failed += 1;
        }
        const processed = i + 1;
        setProgress({
          visible: true,
          percent: Math.min(100, Math.round((processed / total) * 100)),
          status: processed < total ? 'active' : failed > 0 ? 'exception' : 'success',
          text: processed < total
            ? `در حال انتشار محصول ${processed} از ${total} روی فروشگاه...`
            : `انتشار گروهی تکمیل شد.`,
          succeeded, skipped: 0, failed,
        });
      }
      await loadCandidates();
      message.success(`${succeeded} محصول روی فروشگاه منتشر/به‌روزرسانی شد.`);
    } catch (err) {
      message.error(toFaErrorMessage(err, 'انتشار گروهی ناموفق بود.'));
    } finally {
      setRunning(null);
    }
  };

  const openEditor = (row: CandidateRow) => {
    setEditingRow(row);
    const c = row.content;
    setEditDraft({
      title: c?.title || row.name,
      short_description: c?.short_description || '',
      description: c?.description || '',
      seo_title: c?.seo_title || '',
      seo_description: c?.seo_description || '',
      slug: displaySlug(c?.slug || ''),
      focus_keyword: c?.focus_keyword || '',
      site_image_url: c?.site_image_url || '',
      site_image_alt: c?.site_image_alt || '',
    });
  };

  const saveEditDraft = async () => {
    if (!editingRow) return;
    let encodedSlug = '';
    try {
      encodedSlug = normalizeProductSiteSlug(editDraft.slug);
    } catch {
      message.error('نشانی کوتاه باید شامل حروف، عدد و خط تیره باشد.');
      return;
    }
    setSavingEdit(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const { data: existingRow } = await supabase
        .from('product_site_content')
        .select('org_id,product_id')
        .eq('product_id', editingRow.id)
        .maybeSingle();

      const { data: prodRow } = await supabase
        .from('products')
        .select('org_id')
        .eq('id', editingRow.id)
        .single();

      const productOrgId = prodRow?.org_id || null;
      if (!productOrgId && !existingRow?.org_id) throw new Error('سازمان محصول پیدا نشد.');
      const payload = {
        org_id: existingRow?.org_id || productOrgId,
        product_id: editingRow.id,
        title: editDraft.title.trim(),
        short_description: editDraft.short_description,
        description: editDraft.description,
        seo_title: editDraft.seo_title.trim(),
        seo_description: editDraft.seo_description.trim(),
        focus_keyword: editDraft.focus_keyword.trim(),
        site_image_alt: editDraft.site_image_alt.trim(),
        slug: encodedSlug,
        status: 'draft' as const,
        updated_by: userData.user?.id || null,
        updated_at: new Date().toISOString(),
      };

      const op = existingRow
        ? supabase.from('product_site_content').update(payload).eq('product_id', editingRow.id).eq('org_id', payload.org_id)
        : supabase.from('product_site_content').insert({ ...payload, created_by: userData.user?.id || null });
      const { error } = await op;
      if (error) throw error;
      message.success('ویرایش پیش‌نویس ذخیره شد.');
      setEditingRow(null);
      await loadCandidates();
    } catch (err) {
      message.error(toFaErrorMessage(err, 'ذخیره ویرایش ناموفق بود.'));
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) return <div className="py-10 text-center"><Spin /></div>;

  return (
    <div className="space-y-3" dir="rtl">
      <Alert
        type="info"
        showIcon
        message="کارگاه تولید و ویرایش گروهی محتوای فروشگاه با «ایجنت محتوا»"
        description="پیشنهادها ابتدا در دسته‌های ۵تایی کم‌مصرف و فقط به‌صورت «پیش‌نویس» ذخیره می‌شوند؛ هیچ متنی بدون بازبینی و کلیک صریح شما روی سایت منتشر نمی‌شود."
      />

      <Card size="small">
        <Row gutter={[10, 10]} align="middle">
          <Col xs={24} sm={8}>
            <Input
              allowClear
              placeholder="جستجوی نام، کد یا دسته..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </Col>
          <Col xs={24} sm={6}>
            <Select
              allowClear
              className="w-full"
              placeholder="همه دسته‌بندی‌ها"
              value={categoryFilter || undefined}
              options={categories}
              onChange={(v) => setCategoryFilter(v || '')}
            />
          </Col>
          <Col xs={24} sm={6}>
            <Select
              className="w-full"
              value={mode}
              options={[
                { value: 'fill_missing', label: 'تکمیل فیلدهای خالی' },
                { value: 'edit_with_instruction', label: 'ویرایش گروهی با دستور' },
                { value: 'rewrite_all', label: 'بازنویسی کامل سئو' },
              ]}
              onChange={(v) => setMode(v)}
            />
          </Col>
          <Col xs={24} sm={4}>
            <Space>
              <Switch size="small" checked={onlyMissing} onChange={setOnlyMissing} />
              <Typography.Text className="text-xs">فقط بدون محتوا</Typography.Text>
            </Space>
          </Col>
          <Col xs={24} md={18}>
            <Input
              value={instruction}
              maxLength={500}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="دستور یا تأکید گروهی برای «ایجنت محتوا» (اختیاری) — مثلاً: روی چاپ فوری، امکان ارسال فایل و تضمین کیفیت تأکید کن"
            />
          </Col>
          <Col xs={24} md={6} className="text-left">
            <Space>
              <Button size="small" onClick={() => setSelectedIds(filteredRows.map((r) => r.id))}>
                انتخاب همه ({filteredRows.length})
              </Button>
              <Button size="small" icon={<ReloadOutlined />} onClick={() => void loadCandidates()} />
            </Space>
          </Col>
        </Row>
      </Card>

      {progress.visible && (
        <Card size="small">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Typography.Text strong>{progress.text}</Typography.Text>
              {running && (
                <Button size="small" danger icon={<StopOutlined />} onClick={() => { stopRef.current = true; }}>
                  توقف
                </Button>
              )}
            </div>
            <Progress percent={progress.percent} status={progress.status} />
            <Space size="small" wrap>
              <Tag color="green">موفق: {progress.succeeded}</Tag>
              {progress.skipped > 0 && <Tag>ردشده: {progress.skipped}</Tag>}
              {progress.failed > 0 && <Tag color="red">خطا: {progress.failed}</Tag>}
            </Space>
          </div>
        </Card>
      )}

      <Table<CandidateRow>
        size="small"
        rowKey="id"
        dataSource={filteredRows}
        scroll={{ x: 760 }}
        pagination={{ pageSize: 12, showSizeChanger: false }}
        rowSelection={{
          selectedRowKeys: selectedIds,
          onChange: (keys) => setSelectedIds(keys.map(String)),
        }}
        columns={[
          {
            title: 'محصول',
            render: (_, r) => (
              <div>
                <div className="font-medium">{r.name}</div>
                <Typography.Text type="secondary" className="text-xs">
                  {r.categoryLabel}{r.subgroupLabel ? ` ↳ ${r.subgroupLabel}` : ''}{r.sku ? ` • کد: ${r.sku}` : ''}
                </Typography.Text>
              </div>
            ),
          },
          {
            title: 'وضعیت محتوا',
            width: 130,
            render: (_, r) => r.isComplete
              ? <Tag color="green">کامل (پیش‌نویس)</Tag>
              : r.hasContent
                ? <Tag color="blue">ناقص (پیش‌نویس)</Tag>
                : <Tag color="default">بدون محتوا</Tag>,
          },
          {
            title: 'عنوان سئو / کلمه کلیدی',
            render: (_, r) => r.content?.seo_title
              ? (
                <div className="text-xs">
                  <div>{r.content.seo_title}</div>
                  {r.content.focus_keyword && <Tag className="mt-1">{r.content.focus_keyword}</Tag>}
                </div>
              )
              : <Typography.Text type="secondary">—</Typography.Text>,
          },
          {
            title: 'سایت',
            width: 100,
            render: (_, r) => r.externalId
              ? <Tag color="cyan">متصل</Tag>
              : <Tag>جدید</Tag>,
          },
          {
            title: 'بازبینی',
            width: 110,
            render: (_, r) => (
              <Button size="small" icon={<EditOutlined />} onClick={() => openEditor(r)}>
                بازبینی
              </Button>
            ),
          },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <Typography.Text type="secondary" className="text-xs">
          انتخاب‌شده: {selectedIds.length} محصول
        </Typography.Text>
        <Space wrap>
          <Button
            type="primary"
            icon={<BulbOutlined />}
            loading={running === 'generate'}
            disabled={!selectedIds.length || running === 'publish'}
            onClick={() => void runBulkGenerate()}
          >
            تولید پیش‌نویس گروهی با ایجنت محتوا
          </Button>
          <Popconfirm
            title="انتشار محصولات انتخاب‌شده روی فروشگاه ووکامرس"
            description="فقط محصولاتی که محتوای بازبینی‌شده دارند به فروشگاه ارسال می‌شوند. مطمئن هستید؟"
            okText="بله، منتشر شود"
            cancelText="انصراف"
            disabled={!selectedIds.length || Boolean(running)}
            onConfirm={() => void runBulkPublish()}
          >
            <Button
              icon={<CloudUploadOutlined />}
              loading={running === 'publish'}
              disabled={!selectedIds.length || running === 'generate'}
            >
              تأیید و انتشار گروهی روی فروشگاه
            </Button>
          </Popconfirm>
        </Space>
      </div>

      <Modal
        open={!!editingRow}
        onCancel={() => !savingEdit && setEditingRow(null)}
        onOk={() => void saveEditDraft()}
        confirmLoading={savingEdit}
        okText="ذخیره پیش‌نویس"
        cancelText="بستن"
        title={`بازبینی و ویرایش محتوای «${editingRow?.name || ''}»`}
        width={680}
      >
        <div dir="rtl" className="space-y-3">
          <div>
            <Typography.Text strong className="block mb-1 text-xs">عنوان سایت</Typography.Text>
            <Input value={editDraft.title} onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))} />
          </div>
          <div>
            <Typography.Text strong className="block mb-1 text-xs">توضیح کوتاه</Typography.Text>
            <Input.TextArea rows={2} value={editDraft.short_description} onChange={(e) => setEditDraft((d) => ({ ...d, short_description: e.target.value }))} />
          </div>
          <div>
            <Typography.Text strong className="block mb-1 text-xs">توضیحات کامل</Typography.Text>
            <Input.TextArea rows={6} value={editDraft.description} onChange={(e) => setEditDraft((d) => ({ ...d, description: e.target.value }))} />
          </div>
          <Row gutter={[8, 8]}>
            <Col xs={24} sm={12}>
              <Typography.Text strong className="block mb-1 text-xs">عنوان SEO</Typography.Text>
              <Input value={editDraft.seo_title} onChange={(e) => setEditDraft((d) => ({ ...d, seo_title: e.target.value }))} />
            </Col>
            <Col xs={24} sm={12}>
              <Typography.Text strong className="block mb-1 text-xs">کلمه کلیدی</Typography.Text>
              <Input value={editDraft.focus_keyword} onChange={(e) => setEditDraft((d) => ({ ...d, focus_keyword: e.target.value }))} />
            </Col>
          </Row>
          <div>
            <Typography.Text strong className="block mb-1 text-xs">توضیح متا</Typography.Text>
            <Input.TextArea rows={2} value={editDraft.seo_description} onChange={(e) => setEditDraft((d) => ({ ...d, seo_description: e.target.value }))} />
          </div>
          <div>
            <Typography.Text strong className="block mb-1 text-xs">نشانی کوتاه (Slug)</Typography.Text>
            <Input dir="ltr" value={editDraft.slug} onChange={(e) => setEditDraft((d) => ({ ...d, slug: e.target.value }))} />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ProductBulkAiContentTab;
