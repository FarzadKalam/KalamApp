import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, App, Button, Card, Drawer, Input, List, Modal, Segmented, Select,
  Skeleton, Space, Switch, Tabs, Tag, Typography,
} from 'antd';
import {
  BgColorsOutlined, DesktopOutlined, DeleteOutlined, HolderOutlined,
  LayoutOutlined, MobileOutlined, PlusOutlined, QrcodeOutlined,
  RocketOutlined, SaveOutlined, SettingOutlined, TabletOutlined,
  HistoryOutlined, FileAddOutlined,
} from '@ant-design/icons';
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { createEmptySectionBlock, getSiteTemplate } from '../../utils/siteBuilderTemplates';
import { normalizeSiteTheme } from '../../utils/siteBuilderDesignDna';
import { buildTenantSiteUrl, isSectionBlock, validateSiteBlocks } from '../../utils/tenantSiteBuilder';
import TenantSiteView from './TenantSiteView';
import SectionEditorPanel from './SectionEditorPanel';
import DesignDnaPanel from './DesignDnaPanel';
import TemplateGalleryPanel from './TemplateGalleryPanel';
import SiteSettingsPanel from './SiteSettingsPanel';
import SiteShareModal from './SiteShareModal';
import {
  SITE_PAGE_TYPE_LABELS,
  SITE_SECTION_LABELS,
  type SitePageDraft,
  type SitePageType,
  type SiteSectionBlock,
  type SiteSectionBlockType,
  type SiteTemplateDefinition,
  type TenantSiteBlock,
  type TenantSiteConfig,
  type TenantSiteStudioPayload,
} from '../../utils/siteBuilderTypes';

function SortableSectionRow({
  block,
  selected,
  onSelect,
  onDelete,
  disabled,
}: {
  block: SiteSectionBlock;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id, disabled });
  const title = typeof (block.data as { title?: unknown }).title === 'string'
    ? (block.data as { title?: string }).title
    : '';
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.72 : 1,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 8px',
        borderRadius: 10,
        border: selected ? '1.5px solid #be185d' : '1px solid rgba(128,128,128,0.24)',
        background: selected ? 'rgba(190,24,93,0.06)' : 'transparent',
      }}
    >
      <Button {...attributes} {...listeners} type="text" size="small" icon={<HolderOutlined />} disabled={disabled} aria-label="جابه‌جایی بخش" />
      <button
        type="button"
        onClick={onSelect}
        style={{ flex: 1, minWidth: 0, textAlign: 'start', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
      >
        <div style={{ fontWeight: 700, fontSize: 12 }}>{SITE_SECTION_LABELS[block.type]}</div>
        {title && <div className="truncate" style={{ fontSize: 11, opacity: 0.7 }}>{title}</div>}
      </button>
      <Button type="text" size="small" danger icon={<DeleteOutlined />} disabled={disabled} onClick={onDelete} aria-label="حذف بخش" />
    </div>
  );
}

const buildDefaultSiteConfig = (studio: TenantSiteStudioPayload): TenantSiteConfig => {
  const tpl = getSiteTemplate('service_studio');
  return {
    site_slug: null,
    template_key: tpl.key,
    site_title: studio.brand.name || 'وب‌سایت سازمان',
    tagline: tpl.tagline,
    is_published: false,
    home_page_slug: 'home',
    theme_config: { ...tpl.defaultTheme },
    header_config: { ...tpl.defaultHeader },
    footer_config: { ...tpl.defaultFooter },
    seo_defaults: { ...tpl.defaultSeo },
    store_config: { ...tpl.defaultStoreConfig },
  };
};

const SECTION_PICKER_LIST = Object.entries(SITE_SECTION_LABELS) as Array<[SiteSectionBlockType, string]>;

export default function WebsiteBuilderWorkspace({
  onPublishedSiteChange,
}: {
  onPublishedSiteChange?: (publishedUrl: string) => void;
}) {
  const { modal, message } = App.useApp();
  const [studio, setStudio] = useState<TenantSiteStudioPayload | null>(null);
  const [site, setSite] = useState<TenantSiteConfig | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState<SitePageDraft | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'pages' | 'templates' | 'design' | 'settings'>('pages');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [addSectionOpen, setAddSectionOpen] = useState(false);
  const [newPageOpen, setNewPageOpen] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [newPageType, setNewPageType] = useState<SitePageType>('custom');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<Array<{ id: string; version_number: number; title: string; created_at: string; blocks: TenantSiteBlock[]; seo_meta?: Record<string, any> }>>([]);
  const [dirtySite, setDirtySite] = useState(false);
  const [dirtyPage, setDirtyPage] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const applyStudioPayload = useCallback((payload: TenantSiteStudioPayload, preferredPageId?: string | null) => {
    setStudio(payload);
    const nextSite = payload.site
      ? {
        ...payload.site,
        theme_config: normalizeSiteTheme(payload.site.theme_config),
      }
      : buildDefaultSiteConfig(payload);
    setSite(nextSite);
    setDirtySite(false);
    const target = (preferredPageId && payload.pages.find((p) => p.id === preferredPageId))
      || payload.pages.find((p) => p.slug === nextSite.home_page_slug)
      || payload.pages[0]
      || null;
    setActivePageId(target?.id || null);
    setPageDraft(target ? JSON.parse(JSON.stringify(target)) : null);
    setDirtyPage(false);
    const firstSec = target?.blocks?.find(isSectionBlock);
    setSelectedSectionId(firstSec ? firstSec.id : null);
    if (payload.site?.is_published && payload.effective_slug && onPublishedSiteChange) {
      onPublishedSiteChange(buildTenantSiteUrl(payload.effective_slug));
    } else if (onPublishedSiteChange) {
      onPublishedSiteChange('');
    }
  }, [onPublishedSiteChange]);

  const loadStudio = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data, error } = await supabase.rpc('get_tenant_site_studio');
      if (error || !data) throw error || new Error();
      applyStudioPayload(data as TenantSiteStudioPayload);
    } catch (error) {
      setLoadError(toFaErrorMessage(error, 'بارگذاری استودیوی سایت‌ساز ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [applyStudioPayload]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const sectionBlocks = useMemo(
    () => (pageDraft?.blocks || []).filter(isSectionBlock),
    [pageDraft?.blocks],
  );

  const selectedSection = useMemo(
    () => sectionBlocks.find((b) => b.id === selectedSectionId) || null,
    [sectionBlocks, selectedSectionId],
  );

  const effectiveSlug = site?.site_slug || studio?.effective_slug || studio?.org_slug || '';
  const publicUrl = site?.is_published && effectiveSlug ? buildTenantSiteUrl(effectiveSlug) : '';

  const selectPage = (page: SitePageDraft) => {
    setActivePageId(page.id);
    setPageDraft(JSON.parse(JSON.stringify(page)));
    setDirtyPage(false);
    const first = page.blocks.find(isSectionBlock);
    setSelectedSectionId(first ? first.id : null);
  };

  const updateSite = (next: TenantSiteConfig) => {
    setSite(next);
    setDirtySite(true);
  };

  const updatePageBlocks = (nextBlocks: TenantSiteBlock[]) => {
    if (!pageDraft) return;
    setPageDraft({ ...pageDraft, blocks: nextBlocks });
    setDirtyPage(true);
  };

  const handleSave = async (publish: boolean) => {
    if (!site || !studio) return;
    if (pageDraft) {
      const err = validateSiteBlocks(pageDraft.blocks);
      if (err) {
        message.error(err);
        return;
      }
    }
    setBusy(true);
    try {
      let nextPageId = activePageId;
      if (pageDraft) {
        const { data: savedPage, error: pageError } = await supabase.rpc('save_tenant_site_page_v2', {
          p_page_id: pageDraft.id || null,
          p_slug: pageDraft.slug,
          p_title: pageDraft.title,
          p_page_type: pageDraft.page_type,
          p_is_in_nav: pageDraft.is_in_nav,
          p_sort_order: pageDraft.sort_order,
          p_seo_meta: pageDraft.seo_meta || {},
          p_blocks: pageDraft.blocks,
          p_publish: publish,
        });
        if (pageError) throw pageError;
        if (Array.isArray(savedPage) && savedPage[0]?.page_id) {
          nextPageId = savedPage[0].page_id;
        }
      }

      const { data: refreshed, error: siteError } = await supabase.rpc('save_tenant_site_config', {
        p_site_slug: site.site_slug,
        p_template_key: site.template_key,
        p_site_title: site.site_title,
        p_tagline: site.tagline,
        p_home_page_slug: site.home_page_slug,
        p_theme_config: site.theme_config,
        p_header_config: site.header_config,
        p_footer_config: site.footer_config,
        p_seo_defaults: site.seo_defaults,
        p_store_config: site.store_config,
        p_publish: publish,
      });
      if (siteError) throw siteError;
      applyStudioPayload(refreshed as TenantSiteStudioPayload, nextPageId);
      message.success(publish ? 'سایت و صفحهٔ فعلی با موفقیت منتشر شدند.' : 'پیش‌نویس ذخیره شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ تنظیمات سایت ناموفق بود.'));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTemplateFull = (tpl: SiteTemplateDefinition) => {
    modal.confirm({
      title: `اعمال قالب «${tpl.name}» (${tpl.industry})؟`,
      content: 'صفحات پیش‌نویس این قالب ساخته یا به‌روزرسانی می‌شوند. نسخهٔ زندهٔ فعلی تا زمانی که دکمهٔ «انتشار سایت» را نزنید تغییر نمی‌کند.',
      okText: 'اعمال در پیش‌نویس',
      cancelText: 'انصراف',
      onOk: async () => {
        setBusy(true);
        try {
          const { data, error } = await supabase.rpc('apply_tenant_site_template', {
            p_template_key: tpl.key,
            p_site_config: {
              site_title: studio?.brand.name || tpl.name,
              tagline: tpl.tagline,
              home_page_slug: 'home',
              theme_config: tpl.defaultTheme,
              header_config: tpl.defaultHeader,
              footer_config: tpl.defaultFooter,
              seo_defaults: tpl.defaultSeo,
              store_config: tpl.defaultStoreConfig,
            },
            p_pages: tpl.pages,
            p_replace_existing: false,
          });
          if (error) throw error;
          applyStudioPayload(data as TenantSiteStudioPayload);
          setSidebarTab('pages');
          message.success(`قالب «${tpl.name}» در پیش‌نویس آماده شد.`);
        } catch (error) {
          message.error(toFaErrorMessage(error, 'اعمال قالب ناموفق بود.'));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleApplyTemplateLookOnly = (tpl: SiteTemplateDefinition) => {
    if (!site) return;
    updateSite({
      ...site,
      template_key: tpl.key,
      theme_config: { ...tpl.defaultTheme },
    });
    message.success(`هویت بصری قالب «${tpl.name}» اعمال شد. برای ثبت تغییرات ذخیره کنید.`);
  };

  const handleCreatePage = async () => {
    const cleanSlug = newPageSlug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (!newPageTitle.trim() || !/^[a-z0-9][a-z0-9-]{0,119}$/.test(cleanSlug)) {
      message.error('عنوان صفحه و نامک انگلیسی معتبر الزامی است.');
      return;
    }
    setBusy(true);
    try {
      const initialBlocks = [createEmptySectionBlock(newPageType === 'contact' ? 'contact_map' : newPageType === 'shop' ? 'product_grid' : 'rich_text')];
      const { data: saved, error } = await supabase.rpc('save_tenant_site_page_v2', {
        p_page_id: null,
        p_slug: cleanSlug,
        p_title: newPageTitle.trim(),
        p_page_type: newPageType,
        p_is_in_nav: newPageType !== 'policy',
        p_sort_order: ((studio?.pages.length || 0) + 1) * 10,
        p_seo_meta: { title: newPageTitle.trim() },
        p_blocks: initialBlocks,
        p_publish: false,
      });
      if (error) throw error;
      const newId = Array.isArray(saved) ? saved[0]?.page_id : null;
      const { data: fresh } = await supabase.rpc('get_tenant_site_studio');
      if (fresh) applyStudioPayload(fresh as TenantSiteStudioPayload, newId);
      setNewPageOpen(false);
      setNewPageTitle('');
      setNewPageSlug('');
      message.success('صفحهٔ جدید ایجاد شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ایجاد صفحه ناموفق بود.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePage = (page: SitePageDraft) => {
    modal.confirm({
      title: `حذف صفحهٔ «${page.title}»؟`,
      okText: 'حذف',
      okButtonProps: { danger: true },
      cancelText: 'انصراف',
      onOk: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.rpc('delete_tenant_site_page', { p_page_id: page.id });
          if (error) throw error;
          const { data: fresh } = await supabase.rpc('get_tenant_site_studio');
          if (fresh) applyStudioPayload(fresh as TenantSiteStudioPayload);
          message.success('صفحه حذف شد.');
        } catch (error) {
          message.error(toFaErrorMessage(error, 'حذف صفحه ناموفق بود.'));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleUnpublish = () => {
    modal.confirm({
      title: 'توقف انتشار عمومی سایت؟',
      content: 'پس از توقف انتشار، آدرس عمومی سایت موقتاً غیرقابل دسترس می‌شود اما تمام صفحات و پیش‌نویس‌های شما محفوظ می‌مانند.',
      okText: 'توقف انتشار',
      okButtonProps: { danger: true },
      cancelText: 'انصراف',
      onOk: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.rpc('unpublish_tenant_site');
          if (error) throw error;
          await loadStudio();
          message.success('انتشار عمومی سایت متوقف شد.');
        } catch (error) {
          message.error(toFaErrorMessage(error, 'تغییر وضعیت انتشار ناموفق بود.'));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const openHistory = async () => {
    if (!pageDraft?.id) return;
    setHistoryOpen(true);
    const { data, error } = await supabase
      .from('site_page_versions')
      .select('id, version_number, title, created_at, blocks, seo_meta')
      .eq('page_id', pageDraft.id)
      .order('version_number', { ascending: false })
      .limit(20);
    if (!error && Array.isArray(data)) setVersions(data as typeof versions);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !pageDraft) return;
    const oldIdx = pageDraft.blocks.findIndex((b) => isSectionBlock(b) && b.id === active.id);
    const newIdx = pageDraft.blocks.findIndex((b) => isSectionBlock(b) && b.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;
    updatePageBlocks(arrayMove(pageDraft.blocks, oldIdx, newIdx));
  };

  if (loading) {
    return <Skeleton active paragraph={{ rows: 10 }} />;
  }

  if (loadError) {
    return (
      <Alert
        type="error"
        showIcon
        message={loadError}
        action={<Button onClick={() => void loadStudio()}>تلاش دوباره</Button>}
      />
    );
  }

  if (!studio || !site) return null;

  if (!studio.entitlements.site_builder) {
    return (
      <Card>
        <Space direction="vertical" size={12}>
          <Typography.Title level={4} style={{ margin: 0 }}>سایت‌ساز اختصاصی سازمان</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
            ساخت وب‌سایت چندصفحه‌ای با ۶ قالب حرفه‌ای، هویت بصری یکتا و نمایش خودکار محصولات در پلن فعلی سازمان شما فعال نیست. می‌توانید همچنان از تب «کارت ویزیت دیجیتال» استفاده کنید یا پلن خود را به «پایه»، «رشد» یا «سازمانی» ارتقا دهید.
          </Typography.Paragraph>
        </Space>
      </Card>
    );
  }

  const navPages = studio.pages
    .filter((p) => p.is_in_nav)
    .map((p) => ({
      slug: p.slug,
      title: pageDraft && p.id === pageDraft.id ? pageDraft.title : p.title,
      page_type: p.page_type,
      sort_order: p.sort_order,
    }));

  const previewWidth = viewport === 'mobile' ? 390 : viewport === 'tablet' ? 768 : '100%';
  const previewBlocks: TenantSiteBlock[] = pageDraft?.blocks || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Studio Bar */}
      <Card size="small" bodyStyle={{ padding: '10px 14px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Space wrap size={8}>
            <Tag color={site.is_published ? 'green' : 'default'}>
              {site.is_published ? 'منتشرشده' : 'پیش‌نویس'}
            </Tag>
            {(dirtySite || dirtyPage) && <Tag color="orange">تغییرات ذخیره‌نشده</Tag>}
            {studio.entitlements.site_store ? (
              <Tag color="blue">فروشگاه: فعال</Tag>
            ) : (
              <Tag>فروشگاه: پلن رشد+</Tag>
            )}
            {studio.entitlements.site_booking ? (
              <Tag color="cyan">رزرو آنلاین: فعال</Tag>
            ) : (
              <Tag>رزرو آنلاین: پلن رشد+</Tag>
            )}
          </Space>

          <Space wrap size={8}>
            <Segmented
              value={viewport}
              onChange={(v) => setViewport(v as typeof viewport)}
              options={[
                { value: 'desktop', icon: <DesktopOutlined aria-hidden="true" />, label: 'دسکتاپ' },
                { value: 'tablet', icon: <TabletOutlined aria-hidden="true" />, label: 'تبلت' },
                { value: 'mobile', icon: <MobileOutlined aria-hidden="true" />, label: 'موبایل' },
              ]}
            />
            <Button icon={<SaveOutlined aria-hidden="true" />} loading={busy} onClick={() => void handleSave(false)}>
              ذخیره پیش‌نویس
            </Button>
            {studio.can_publish && (
              <Button type="primary" icon={<RocketOutlined aria-hidden="true" />} loading={busy} onClick={() => void handleSave(true)}>
                انتشار سایت
              </Button>
            )}
            {publicUrl && (
              <Button icon={<QrcodeOutlined aria-hidden="true" />} onClick={() => setShareOpen(true)}>
                لینک و QR
              </Button>
            )}
          </Space>
        </div>
      </Card>

      {/* Main Split-Screen Studio */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[370px_minmax(0,1fr)] items-start">
        <Card size="small" bodyStyle={{ padding: '10px 12px', maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto' }}>
          <Tabs
            activeKey={sidebarTab}
            onChange={(k) => setSidebarTab(k as typeof sidebarTab)}
            size="small"
            items={[
              {
                key: 'pages',
                label: <span><LayoutOutlined /> بخش‌ها</span>,
                children: (
                  <Space direction="vertical" style={{ width: '100%' }} size={12}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Select
                        style={{ flex: 1 }}
                        placeholder={studio.pages.length ? 'انتخاب صفحه' : 'هنوز صفحه‌ای ساخته نشده'}
                        value={activePageId || undefined}
                        onChange={(id) => {
                          const found = studio.pages.find((p) => p.id === id);
                          if (found) selectPage(found);
                        }}
                        options={studio.pages.map((p) => ({ value: p.id, label: `${p.title} (${p.slug})` }))}
                      />
                      <Button icon={<FileAddOutlined />} onClick={() => setNewPageOpen(true)} aria-label="صفحه جدید" />
                    </div>

                    {studio.pages.length === 0 ? (
                      <Alert
                        type="info"
                        showIcon
                        message="با یک قالب آماده شروع کنید"
                        description="برای ساخت سریع صفحات اصلی، فروشگاه، درباره ما و تماس، تب «قالب‌ها» را باز کنید."
                        action={<Button size="small" type="primary" onClick={() => setSidebarTab('templates')}>دیدن ۶ قالب</Button>}
                      />
                    ) : pageDraft && (
                      <>
                        <Card size="small" title="تنظیمات این صفحه" extra={
                          <Space size={4}>
                            <Button size="small" type="text" icon={<HistoryOutlined />} onClick={() => void openHistory()} aria-label="تاریخچه نسخه‌ها" />
                            {pageDraft.slug !== site.home_page_slug && (
                              <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => handleDeletePage(pageDraft)} aria-label="حذف صفحه" />
                            )}
                          </Space>
                        }>
                          <Space direction="vertical" style={{ width: '100%' }} size={8}>
                            <Input size="small" addonBefore="عنوان" value={pageDraft.title} onChange={(e) => { setPageDraft({ ...pageDraft, title: e.target.value }); setDirtyPage(true); }} />
                            <Space wrap>
                              <Switch size="small" checked={pageDraft.is_in_nav} onChange={(is_in_nav) => { setPageDraft({ ...pageDraft, is_in_nav }); setDirtyPage(true); }} />
                              <span style={{ fontSize: 12 }}>نمایش در منوی بالا</span>
                            </Space>
                            <Input size="small" addonBefore="عنوان سئو" value={pageDraft.seo_meta?.title || ''} onChange={(e) => { setPageDraft({ ...pageDraft, seo_meta: { ...pageDraft.seo_meta, title: e.target.value } }); setDirtyPage(true); }} />
                          </Space>
                        </Card>

                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Typography.Text strong style={{ fontSize: 13 }}>بخش‌های صفحه ({sectionBlocks.length})</Typography.Text>
                          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setAddSectionOpen(true)}>
                            افزودن بخش
                          </Button>
                        </div>

                        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                          <SortableContext items={sectionBlocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {sectionBlocks.map((sec) => (
                                <SortableSectionRow
                                  key={sec.id}
                                  block={sec}
                                  selected={sec.id === selectedSectionId}
                                  disabled={busy}
                                  onSelect={() => setSelectedSectionId(sec.id)}
                                  onDelete={() => {
                                    updatePageBlocks(pageDraft.blocks.filter((b) => !(isSectionBlock(b) && b.id === sec.id)));
                                    if (selectedSectionId === sec.id) setSelectedSectionId(null);
                                  }}
                                />
                              ))}
                            </div>
                          </SortableContext>
                        </DndContext>

                        {selectedSection && (
                          <SectionEditorPanel
                            block={selectedSection}
                            categories={studio.product_categories}
                            disabled={busy}
                            onChange={(updated) => {
                              updatePageBlocks(pageDraft.blocks.map((b) => (isSectionBlock(b) && b.id === updated.id ? updated : b)));
                            }}
                            onDelete={() => {
                              updatePageBlocks(pageDraft.blocks.filter((b) => !(isSectionBlock(b) && b.id === selectedSection.id)));
                              setSelectedSectionId(null);
                            }}
                          />
                        )}
                      </>
                    )}
                  </Space>
                ),
              },
              {
                key: 'templates',
                label: <span>قالب‌ها</span>,
                children: (
                  <TemplateGalleryPanel
                    activeTemplateKey={site.template_key}
                    busy={busy}
                    onApplyFull={handleApplyTemplateFull}
                    onApplyLookOnly={handleApplyTemplateLookOnly}
                  />
                ),
              },
              {
                key: 'design',
                label: <span><BgColorsOutlined /> هویت بصری</span>,
                children: (
                  <DesignDnaPanel
                    theme={site.theme_config}
                    templateKey={site.template_key}
                    disabled={busy}
                    onChange={(theme_config) => updateSite({ ...site, theme_config })}
                  />
                ),
              },
              {
                key: 'settings',
                label: <span><SettingOutlined /> تنظیمات</span>,
                children: (
                  <SiteSettingsPanel
                    site={site}
                    effectiveSlug={effectiveSlug}
                    entitlements={studio.entitlements}
                    canPublish={studio.can_publish}
                    disabled={busy}
                    onChange={updateSite}
                    onUnpublish={handleUnpublish}
                  />
                ),
              },
            ]}
          />
        </Card>

        {/* Live Responsive Preview Canvas */}
        <div
          style={{
            borderRadius: 18,
            border: '1px solid rgba(128,128,128,0.22)',
            background: 'repeating-linear-gradient(45deg, rgba(128,128,128,0.04) 0, rgba(128,128,128,0.04) 10px, transparent 10px, transparent 20px)',
            padding: viewport === 'desktop' ? 0 : 16,
            display: 'flex',
            justifyContent: 'center',
            overflow: 'hidden',
            minHeight: '72dvh',
          }}
        >
          <div
            style={{
              width: previewWidth,
              maxWidth: '100%',
              borderRadius: viewport === 'desktop' ? 18 : 28,
              overflow: 'hidden',
              boxShadow: viewport === 'desktop' ? 'none' : '0 24px 60px -24px rgba(0,0,0,0.4)',
              border: viewport === 'desktop' ? 'none' : '8px solid #18181b',
              transition: 'width 240ms ease',
            }}
          >
            {studio.pages.length === 0 ? (
              <div style={{ padding: 48, textAlign: 'center', background: 'var(--ant-color-bg-container, #fff)', minHeight: '60dvh', display: 'grid', placeItems: 'center' }}>
                <Space direction="vertical" size={14}>
                  <Typography.Title level={3} style={{ margin: 0 }}>وب‌سایت خود را با ۶ قالب ترند شروع کنید</Typography.Title>
                  <Typography.Paragraph type="secondary" style={{ maxWidth: 460 }}>
                    پوشاک (نگار)، بدلیجات (زرین)، مشاوره املاک (بام)، آموزشگاه (دانا)، سالن زیبایی (آرامش) یا خدمات حرفه‌ای (پیشه). هر قالب با ترکیب هویت بصری یکتا کاملاً منحصربه‌فرد می‌شود.
                  </Typography.Paragraph>
                  <Button type="primary" size="large" onClick={() => setSidebarTab('templates')}>انتخاب قالب شروع</Button>
                </Space>
              </div>
            ) : (
              <TenantSiteView
                brand={studio.brand}
                orgSlug={effectiveSlug || 'preview'}
                site={site}
                navPages={navPages}
                currentPageSlug={pageDraft?.slug || site.home_page_slug}
                pageTitle={pageDraft?.title}
                blocks={previewBlocks}
                products={studio.products_preview}
                whiteLabel={studio.entitlements.white_label === true}
                previewMode
                includeSeoHead={false}
                selectedSectionId={selectedSectionId}
                onSelectSection={(id) => {
                  setSelectedSectionId(id);
                  setSidebarTab('pages');
                }}
                onNavigatePage={(slug) => {
                  const target = studio.pages.find((p) => p.slug === slug);
                  if (target) selectPage(target);
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Add Section Drawer */}
      <Drawer
        open={addSectionOpen}
        onClose={() => setAddSectionOpen(false)}
        title="افزودن بخش جدید به صفحه"
        placement="left"
        width={340}
      >
        <div style={{ display: 'grid', gap: 8 }}>
          {SECTION_PICKER_LIST.map(([type, label]) => (
            <Button
              key={type}
              block
              style={{ textAlign: 'start', justifyContent: 'flex-start', height: 42 }}
              icon={<PlusOutlined aria-hidden="true" />}
              onClick={() => {
                if (!pageDraft) return;
                const block = createEmptySectionBlock(type);
                updatePageBlocks([...pageDraft.blocks, block]);
                setSelectedSectionId(block.id);
                setAddSectionOpen(false);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </Drawer>

      {/* New Page Modal */}
      <Modal
        open={newPageOpen}
        onCancel={() => setNewPageOpen(false)}
        onOk={() => void handleCreatePage()}
        okText="ایجاد صفحه"
        cancelText="انصراف"
        confirmLoading={busy}
        title="ساخت صفحهٔ جدید"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Input addonBefore="عنوان فارسی" placeholder="مثلاً: خدمات ویژه" value={newPageTitle} onChange={(e) => setNewPageTitle(e.target.value)} />
          <Input dir="ltr" addonBefore="نامک انگلیسی" placeholder="services" value={newPageSlug} onChange={(e) => setNewPageSlug(e.target.value)} />
          <Select
            style={{ width: '100%' }}
            value={newPageType}
            onChange={(v) => setNewPageType(v)}
            options={Object.entries(SITE_PAGE_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          />
        </Space>
      </Modal>

      {/* Version History Modal */}
      <Modal
        open={historyOpen}
        onCancel={() => setHistoryOpen(false)}
        footer={<Button onClick={() => setHistoryOpen(false)}>بستن</Button>}
        title="تاریخچهٔ نسخه‌های صفحه"
      >
        <List
          dataSource={versions}
          locale={{ emptyText: 'نسخه‌ای ثبت نشده است.' }}
          renderItem={(v) => (
            <List.Item
              actions={[
                <Button
                  key="restore"
                  size="small"
                  onClick={() => {
                    if (!pageDraft) return;
                    setPageDraft({ ...pageDraft, blocks: v.blocks, seo_meta: v.seo_meta || pageDraft.seo_meta });
                    setDirtyPage(true);
                    setHistoryOpen(false);
                    message.info(`نسخهٔ ${v.version_number} در ویرایشگر بارگذاری شد. برای ثبت نهایی ذخیره کنید.`);
                  }}
                >
                  بارگذاری
                </Button>,
              ]}
            >
              <span>نسخهٔ {v.version_number} — {new Date(v.created_at).toLocaleString('fa-IR')}</span>
            </List.Item>
          )}
        />
      </Modal>

      {/* Share & QR Modal */}
      {publicUrl && (
        <SiteShareModal
          open={shareOpen}
          url={publicUrl}
          title={site.site_title || studio.brand.name}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
