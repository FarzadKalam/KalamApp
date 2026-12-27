import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Alert, App, Button, Card, Select, Skeleton, Space, Tabs, Tag, Typography } from 'antd';
import {
  ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, GlobalOutlined, HolderOutlined, IdcardOutlined,
  MobileOutlined, PlusOutlined, QrcodeOutlined, SaveOutlined, SendOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { supabase } from '../supabaseClient';
import {
  buildBusinessCardUrl, CARD_WIDGETS, serializeCardWidgets, type CardBrand, type CardWidget, type CardWidgetType,
} from '../utils/digitalBusinessCard';
import { toFaErrorMessage } from '../utils/errorMessageFa';
import { getSelectedOrganizationId } from '../utils/organizationContext';
import { DigitalCardSurface, DigitalCardWidgetView, EmptyCardPreview } from '../components/businessCard/DigitalCardPreview';
import DigitalCardWidgetEditor from '../components/businessCard/DigitalCardWidgetEditor';
import DigitalCardShare from '../components/businessCard/DigitalCardShare';

const WebsiteBuilderWorkspace = lazy(() => import('../components/siteBuilder/WebsiteBuilderWorkspace'));

type EditorData = {
  brand: CardBrand;
  widgets: CardWidget[];
  has_legacy_pages: boolean;
  token: string | null;
  draft_id: string | null;
  published_id: string | null;
};

const widgetOptions = Object.entries(CARD_WIDGETS).map(([value, label]) => ({ value, label }));

function SortableCardWidget({ widget, selected, onSelect, disabled }: {
  widget: CardWidget; selected: boolean; onSelect: () => void; disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: widget.id, disabled });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? .72 : 1 };
  return (
    <div ref={setNodeRef} className="digital-card-sortable" style={style} data-selected={selected}>
      <Button {...attributes} {...listeners} size="large" type="text" icon={<HolderOutlined />}
        className="digital-card-grip !min-h-11 !min-w-11" disabled={disabled}
        aria-label={`جابه‌جایی ${CARD_WIDGETS[widget.type]} ${widget.text.slice(0, 50)}`} />
      <div className="relative min-w-0">
        <DigitalCardWidgetView widget={widget} />
        <button type="button" className="absolute inset-0 w-full rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          onClick={onSelect} disabled={disabled} aria-pressed={selected}
          aria-label={`ویرایش ${CARD_WIDGETS[widget.type]} ${widget.text.slice(0, 50)}`} />
      </div>
    </div>
  );
}

function DigitalCardEditor({ publishedSiteUrl = '' }: { publishedSiteUrl?: string }) {
  const { modal, message } = App.useApp();
  const [data, setData] = useState<EditorData | null>(null);
  const [widgets, setWidgets] = useState<CardWidget[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newType, setNewType] = useState<CardWidgetType>('title');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<'draft' | 'publish' | null>(null);
  const savingRef = useRef(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [showMobileEditor, setShowMobileEditor] = useState(true);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    let alive = true;
    setLoadError('');
    void (async () => {
      try {
        const { data: editor, error } = await supabase.rpc('get_digital_card_editor');
        if (error || !editor?.brand || !Array.isArray(editor.widgets)) throw error || new Error();
        if (!alive) return;
        setData(editor);
        setWidgets(editor.widgets);
        setSelectedId(editor.widgets[0]?.id || null);
      } catch (error) {
        if (alive) setLoadError(toFaErrorMessage(error, 'بارگذاری کارت ویزیت ناموفق بود.'));
      }
    })();
    return () => { alive = false; };
  }, [attempt]);

  const dirty = Boolean(data && JSON.stringify(data.widgets) !== JSON.stringify(widgets));
  useEffect(() => {
    if (!dirty) return;
    const warnBeforeLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [dirty]);

  if (loadError) {
    return <main className="digital-card-studio"><Alert type="error" showIcon message={loadError}
      action={<Button onClick={() => setAttempt((current) => current + 1)}>تلاش دوباره</Button>} /></main>;
  }
  if (!data) return <main className="digital-card-studio"><Skeleton active paragraph={{ rows: 7 }} /></main>;

  const selectedIndex = widgets.findIndex((widget) => widget.id === selectedId);
  const selected = widgets[selectedIndex];
  const shareUrl = data.published_id && data.token ? buildBusinessCardUrl(data.token) : '';
  const disabled = Boolean(saving);
  const hasUnpublishedDraft = data.published_id !== data.draft_id;

  const selectWidget = (id: string) => {
    setSelectedId(id);
    setShowMobileEditor(true);
    if (window.matchMedia('(max-width: 879px)').matches) {
      window.requestAnimationFrame(() => editorRef.current?.scrollIntoView({ block: 'nearest' }));
    }
  };

  const addWidget = () => {
    const id = crypto.randomUUID();
    const widget: CardWidget = { id, type: newType, text: '' };
    if (newType === 'social') widget.network = 'instagram';
    setWidgets((current) => [...current, widget]);
    selectWidget(id);
  };

  const moveWidget = (from: number, to: number) => {
    if (disabled || from < 0 || to < 0 || to >= widgets.length || from === to) return;
    setWidgets((current) => arrayMove(current, from, to));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) moveWidget(widgets.findIndex(({ id }) => id === active.id), widgets.findIndex(({ id }) => id === over.id));
  };

  const removeWidget = () => {
    if (!selected) return;
    setWidgets((current) => current.filter(({ id }) => id !== selected.id));
    setSelectedId((widgets[selectedIndex + 1] || widgets[selectedIndex - 1])?.id || null);
  };

  const save = async (publish: boolean, content: CardWidget[]) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(publish ? 'publish' : 'draft');
    try {
      const { data: savedCard, error } = await supabase.rpc('save_digital_card', {
        p_widgets: content, p_expected_draft: data.draft_id, p_publish: publish,
      });
      if (error || !savedCard?.token || !savedCard?.draft_id) throw error || new Error();
      setData(savedCard);
      setWidgets(savedCard.widgets);
      message.success(publish ? 'کارت ویزیت منتشر شد.' : 'پیش‌نویس کارت ذخیره شد.');
      if (publish && !data.published_id) setShareOpen(true);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ کارت ناموفق بود.'));
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  };

  const publish = () => {
    let content: CardWidget[];
    try {
      content = serializeCardWidgets(widgets, true);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ویجت‌های کارت را بررسی کنید.'));
      return;
    }
    modal.confirm({
      title: 'کارت ویزیت عمومی شود؟',
      content: 'اطلاعات پیش‌نمایش برای هر کسی که پیوند کارت را دارد قابل مشاهده خواهد بود.',
      okText: 'انتشار', cancelText: 'انصراف',
      onOk: () => save(true, content),
    });
  };

  return (
    <main dir="rtl" className="digital-card-studio">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <Typography.Title level={2} className="!m-0"><IdcardOutlined aria-hidden="true" /> کارت ویزیت دیجیتال</Typography.Title>
          <div className="mt-2">
            <Tag color={dirty || hasUnpublishedDraft || !data.published_id ? 'default' : 'green'}>
              {dirty ? 'تغییرات ذخیره‌نشده' : hasUnpublishedDraft || !data.published_id ? 'پیش‌نویس' : 'منتشرشده'}
            </Tag>
            {data.has_legacy_pages && <Link className="inline-flex min-h-11 items-center" to="/site-builder/pages">صفحه‌های قبلی</Link>}
          </div>
        </div>
        <Space wrap>
          {shareUrl && <Button size="large" icon={<QrcodeOutlined aria-hidden="true" />} onClick={() => setShareOpen(true)}>لینک و QR</Button>}
          <Button size="large" icon={<SaveOutlined aria-hidden="true" />} disabled={disabled || !dirty} loading={saving === 'draft'}
            onClick={() => void save(false, serializeCardWidgets(widgets, false))}>ذخیرهٔ پیش‌نویس</Button>
          <Button size="large" type="primary" icon={<SendOutlined aria-hidden="true" />} disabled={disabled || !widgets.length || (!dirty && !hasUnpublishedDraft)}
            loading={saving === 'publish'} onClick={publish}>{data.published_id ? 'انتشار تغییرات' : 'انتشار کارت'}</Button>
        </Space>
      </header>
      <div className="mb-4 flex gap-2 min-[880px]:hidden">
        <Button size="large" type={showMobileEditor ? 'primary' : 'default'} onClick={() => setShowMobileEditor(true)}>ویرایش ویجت‌ها</Button>
        <Button size="large" type={showMobileEditor ? 'default' : 'primary'} onClick={() => setShowMobileEditor(false)}>پیش‌نمایش گوشی</Button>
      </div>
      <div className="digital-card-workspace">
        <div ref={editorRef} className={showMobileEditor ? 'grid gap-4' : 'hidden min-[880px]:grid min-[880px]:gap-4'}>
          <Card size="small" title="افزودن ویجت">
            <Space direction="vertical" style={{ width: '100%' }} size={8}>
              <Space.Compact block>
                <Select size="large" className="!flex-1" aria-label="نوع ویجت" options={widgetOptions}
                  value={newType} disabled={disabled} onChange={setNewType} />
                <Button size="large" type="primary" icon={<PlusOutlined aria-hidden="true" />} disabled={disabled} onClick={addWidget}>افزودن</Button>
              </Space.Compact>
              {publishedSiteUrl && !widgets.some((w) => w.type === 'link' && w.value === publishedSiteUrl) && (
                <Button
                  block
                  icon={<GlobalOutlined aria-hidden="true" />}
                  disabled={disabled}
                  onClick={() => {
                    const id = crypto.randomUUID();
                    setWidgets((current) => [
                      ...current,
                      { id, type: 'link', text: 'مشاهده وب‌سایت سازمان', value: publishedSiteUrl },
                    ]);
                    selectWidget(id);
                    message.info('پیوند وب‌سایت سازمان به کارت اضافه شد.');
                  }}
                >
                  افزودن لینک وب‌سایت سازمان به کارت
                </Button>
              )}
            </Space>
          </Card>
          {widgets.length > 0 && <Card size="small" title="ویجت‌های کارت">
            <Select className="w-full" size="large" aria-label="ویجت برای ویرایش" value={selectedId || undefined}
              options={widgets.map((widget, index) => ({
                value: widget.id, label: `${(index + 1).toLocaleString('fa-IR')}. ${CARD_WIDGETS[widget.type]}${widget.text ? ` — ${widget.text.slice(0, 45)}` : ''}`,
              }))}
              disabled={disabled} onChange={setSelectedId} />
            {selected && <fieldset disabled={disabled} className="m-0 mt-4 grid min-w-0 gap-4 border-0 p-0">
              <DigitalCardWidgetEditor key={selected.id} widget={selected}
                onChange={(edited) => setWidgets((current) => current.map((widget) => widget.id === edited.id ? edited : widget))} />
              <Space wrap>
                <Button size="large" icon={<ArrowUpOutlined aria-hidden="true" />} disabled={disabled || selectedIndex === 0}
                  onClick={() => moveWidget(selectedIndex, selectedIndex - 1)}>بالاتر</Button>
                <Button size="large" icon={<ArrowDownOutlined aria-hidden="true" />} disabled={disabled || selectedIndex === widgets.length - 1}
                  onClick={() => moveWidget(selectedIndex, selectedIndex + 1)}>پایین‌تر</Button>
                <Button size="large" icon={<DeleteOutlined aria-hidden="true" />} danger disabled={disabled} onClick={removeWidget}>حذف</Button>
              </Space>
            </fieldset>}
          </Card>}
        </div>
        <section aria-label="پیش‌نمایش گوشی" className={showMobileEditor ? 'digital-card-preview-pane max-[879px]:!hidden' : 'digital-card-preview-pane'}>
          <Typography.Text strong><MobileOutlined aria-hidden="true" /> پیش‌نمایش گوشی</Typography.Text>
          <div className="digital-card-phone-frame">
            <div className="digital-card-phone-screen">
              <DigitalCardSurface brand={data.brand}>
                {widgets.length ? (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}
                    accessibility={{
                      screenReaderInstructions: { draggable: 'با فاصله ویجت را بردارید، با کلیدهای بالا و پایین جابه‌جا کنید و دوباره فاصله بزنید.' },
                      announcements: {
                        onDragStart: () => 'جابه‌جایی ویجت شروع شد.',
                        onDragOver: () => undefined,
                        onDragEnd: ({ over }) => over ? 'جای ویجت تغییر کرد.' : 'جای ویجت تغییر نکرد.',
                        onDragCancel: () => 'جابه‌جایی لغو شد.',
                      },
                    }}>
                    <SortableContext items={widgets.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
                      {widgets.map((widget) => <SortableCardWidget key={widget.id} widget={widget} selected={widget.id === selectedId}
                        onSelect={() => selectWidget(widget.id)} disabled={disabled} />)}
                    </SortableContext>
                  </DndContext>
                ) : <EmptyCardPreview />}
              </DigitalCardSurface>
            </div>
          </div>
        </section>
      </div>
      {shareUrl && <DigitalCardShare url={shareUrl} name={data.brand.name} open={shareOpen} onClose={() => setShareOpen(false)} />}
    </main>
  );
}

function SiteBuilderStudioShell() {
  const [activeTab, setActiveTab] = useState<'website' | 'card'>('website');
  const [publishedSiteUrl, setPublishedSiteUrl] = useState('');

  return (
    <div dir="rtl" className="mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Typography.Title level={3} className="!m-0">
            سایت‌ساز و کارت ویزیت دیجیتال
          </Typography.Title>
          <Typography.Text type="secondary" className="text-xs">
            طراحی وب‌سایت اختصاصی با هویت بصری یکتا، نمایش خودکار محصولات و کارت ویزیت دیجیتال دائمی
          </Typography.Text>
        </div>
      </div>
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as 'website' | 'card')}
        size="large"
        items={[
          {
            key: 'website',
            label: <span><GlobalOutlined aria-hidden="true" /> وب‌سایت سازمان</span>,
            children: (
              <Suspense fallback={<Skeleton active paragraph={{ rows: 8 }} />}>
                <WebsiteBuilderWorkspace onPublishedSiteChange={setPublishedSiteUrl} />
              </Suspense>
            ),
          },
          {
            key: 'card',
            label: <span><IdcardOutlined aria-hidden="true" /> کارت ویزیت دیجیتال</span>,
            children: <DigitalCardEditor publishedSiteUrl={publishedSiteUrl} />,
          },
        ]}
      />
    </div>
  );
}

export default function DigitalBusinessCardPage() {
  return <SiteBuilderStudioShell key={getSelectedOrganizationId() || 'current-organization'} />;
}
