import { useState } from 'react';
import { Button, Card, Divider, Input, InputNumber, Select, Space, Switch, Typography } from 'antd';
import { DeleteOutlined, PictureOutlined, PlusOutlined } from '@ant-design/icons';
import FileManagerPickerModal from '../files/FileManagerPickerModal';
import {
  SITE_CARD_STYLE_OPTIONS,
  SITE_HERO_STYLE_OPTIONS,
} from '../../utils/siteBuilderDesignDna';
import { TEMPLATE_ARTWORK_OPTIONS } from './TemplateArtwork';
import { CARD_NETWORKS, type SocialNetwork } from '../../utils/digitalBusinessCard';
import {
  SITE_SECTION_LABELS,
  type SiteSectionBlock,
  type SiteSocialLink,
} from '../../utils/siteBuilderTypes';

type Props = {
  block: SiteSectionBlock;
  categories: string[];
  onChange: (next: SiteSectionBlock) => void;
  onDelete: () => void;
  disabled?: boolean;
};

const networkOptions = Object.entries(CARD_NETWORKS).map(([value, def]) => ({
  value: value as SocialNetwork,
  label: def.label,
}));

function ImageField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value?: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Typography.Text strong style={{ fontSize: 12 }}>{label}</Typography.Text>
      <Space.Compact style={{ width: '100%' }}>
        <Input
          dir="ltr"
          disabled={disabled}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://... یا انتخاب از گالری"
        />
        <Button
          disabled={disabled}
          icon={<PictureOutlined aria-hidden="true" />}
          onClick={() => setPickerOpen(true)}
          aria-label="انتخاب تصویر از مدیریت فایل‌ها"
        >
          گالری
        </Button>
      </Space.Compact>
      <Select
        size="small"
        allowClear
        disabled={disabled}
        placeholder="یا انتخاب تصویر برداری آماده…"
        value={value && value.startsWith('artwork:') ? value : undefined}
        options={TEMPLATE_ARTWORK_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        onChange={(val) => onChange(val || '')}
      />
      <FileManagerPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="انتخاب تصویر برای سایت"
        multiple={false}
        fileTypes={['image']}
        onSelect={(attachments) => {
          const first = attachments[0];
          if (first?.url) onChange(first.url);
          setPickerOpen(false);
        }}
      />
    </div>
  );
}

export default function SectionEditorPanel({
  block,
  categories,
  onChange,
  onDelete,
  disabled = false,
}: Props) {
  const data = block.data as Record<string, any>;
  const patch = (next: Record<string, any>) => {
    onChange({ ...block, data: { ...data, ...next } } as SiteSectionBlock);
  };

  const renderFields = () => {
    switch (block.type) {
      case 'hero':
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Select
              allowClear
              disabled={disabled}
              placeholder="چیدمان هیرو (پیش‌فرض هویت بصری)"
              value={data.variant || undefined}
              options={SITE_HERO_STYLE_OPTIONS}
              onChange={(variant) => patch({ variant })}
              style={{ width: '100%' }}
            />
            <Input disabled={disabled} addonBefore="برچسب بالا" value={data.eyebrow || ''} onChange={(e) => patch({ eyebrow: e.target.value })} />
            <Input disabled={disabled} addonBefore="تیتر اصلی" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input.TextArea disabled={disabled} rows={3} placeholder="زیرعنوان" value={data.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} />
            <ImageField label="تصویر اصلی" value={data.imageUrl} onChange={(imageUrl) => patch({ imageUrl })} disabled={disabled} />
            {(data.variant === 'bento_showcase' || data.secondaryImageUrl) && (
              <ImageField label="تصویر دوم" value={data.secondaryImageUrl} onChange={(secondaryImageUrl) => patch({ secondaryImageUrl })} disabled={disabled} />
            )}
            <Input disabled={disabled} addonBefore="دکمه اصلی" value={data.ctaLabel || ''} onChange={(e) => patch({ ctaLabel: e.target.value })} />
            <Input dir="ltr" disabled={disabled} addonBefore="پیوند اصلی" value={data.ctaHref || ''} onChange={(e) => patch({ ctaHref: e.target.value })} placeholder="#products" />
            <Input disabled={disabled} addonBefore="دکمه دوم" value={data.secondaryCtaLabel || ''} onChange={(e) => patch({ secondaryCtaLabel: e.target.value })} />
            <Input dir="ltr" disabled={disabled} addonBefore="پیوند دوم" value={data.secondaryCtaHref || ''} onChange={(e) => patch({ secondaryCtaHref: e.target.value })} placeholder="#contact" />
          </Space>
        );

      case 'product_grid':
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input disabled={disabled} addonBefore="توضیح" value={data.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} />
            <Select
              disabled={disabled}
              value={data.source || 'hybrid'}
              onChange={(source) => patch({ source })}
              style={{ width: '100%' }}
              options={[
                { value: 'hybrid', label: 'خودکار (محصولات سازمان، در نبود آن نمونه)' },
                { value: 'live', label: 'فقط محصولات واقعی سازمان' },
                { value: 'demo', label: 'فقط کارت‌های نمونه دستی' },
              ]}
            />
            <Select
              allowClear
              disabled={disabled}
              placeholder="سبک کارت (پیش‌فرض هویت بصری)"
              value={data.cardStyle || undefined}
              options={SITE_CARD_STYLE_OPTIONS}
              onChange={(cardStyle) => patch({ cardStyle })}
              style={{ width: '100%' }}
            />
            <Select
              allowClear
              disabled={disabled}
              placeholder="فیلتر دسته (همه دسته‌ها)"
              value={data.categoryFilter || undefined}
              options={categories.map((c) => ({ value: c, label: c }))}
              onChange={(categoryFilter) => patch({ categoryFilter })}
              style={{ width: '100%' }}
            />
            <Space wrap>
              <span>تعداد ستون:</span>
              <Select
                size="small"
                disabled={disabled}
                value={data.columns || 3}
                onChange={(columns) => patch({ columns })}
                options={[{ value: 2, label: '۲' }, { value: 3, label: '۳' }, { value: 4, label: '۴' }]}
              />
              <span>سقف:</span>
              <InputNumber size="small" disabled={disabled} min={1} max={48} value={data.limit || 12} onChange={(limit) => patch({ limit: limit || 12 })} />
            </Space>
            <Space wrap>
              <Switch disabled={disabled} checked={Boolean(data.showSearch)} onChange={(showSearch) => patch({ showSearch })} /> <span>جست‌وجو</span>
              <Switch disabled={disabled} checked={Boolean(data.showCategoryTabs)} onChange={(showCategoryTabs) => patch({ showCategoryTabs })} /> <span>تب دسته‌ها</span>
            </Space>
            <Input disabled={disabled} addonBefore="متن دکمه" value={data.ctaLabel || ''} onChange={(e) => patch({ ctaLabel: e.target.value })} />
          </Space>
        );

      case 'categories': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={`دسته ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="عنوان" value={item.title || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, title: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="زیرعنوان" value={item.subtitle || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, subtitle: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="برچسب تعداد (مثلاً ۱۸ مدل)" value={item.countLabel || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, countLabel: e.target.value } : c) })} />
                  <ImageField label="تصویر" value={item.imageUrl} onChange={(imageUrl) => patch({ items: items.map((c, i) => i === idx ? { ...c, imageUrl } : c) })} disabled={disabled} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { title: 'دسته جدید', imageUrl: 'artwork:studio-hero' }] })}>افزودن دسته</Button>
          </Space>
        );
      }

      case 'services_menu': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input disabled={disabled} addonBefore="زیرعنوان" value={data.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} />
            <Input disabled={disabled} addonBefore="متن دکمه" value={data.ctaLabel || ''} onChange={(e) => patch({ ctaLabel: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={item.title || `خدمت ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="عنوان خدمت" value={item.title || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, title: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="گروه (مثلاً مراقبت پوست)" value={item.category || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, category: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="مدت زمان" value={item.duration || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, duration: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="قیمت یا تعرفه" value={item.priceText || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, priceText: e.target.value } : c) })} />
                  <Input.TextArea size="small" rows={2} disabled={disabled} placeholder="توضیح" value={item.description || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, description: e.target.value } : c) })} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { title: 'خدمت جدید', duration: '۶۰ دقیقه', priceText: 'توافقی' }] })}>افزودن خدمت</Button>
          </Space>
        );
      }

      case 'showcase_cards': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input disabled={disabled} addonBefore="زیرعنوان" value={data.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={item.title || `کارت ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="برچسب (مثلاً فروش ویژه)" value={item.badge || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, badge: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="عنوان" value={item.title || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, title: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="زیرعنوان / محله / سطح" value={item.subtitle || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, subtitle: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="قیمت" value={item.priceText || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, priceText: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="ویژگی‌ها (با ویرگول جدا کنید)" value={(item.specs || []).join('، ')} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, specs: e.target.value.split(/[،,]/).map((s) => s.trim()).filter(Boolean) } : c) })} />
                  <ImageField label="تصویر" value={item.imageUrl} onChange={(imageUrl) => patch({ items: items.map((c, i) => i === idx ? { ...c, imageUrl } : c) })} disabled={disabled} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { title: 'آیتم جدید', specs: [], imageUrl: 'artwork:studio-hero', ctaLabel: 'جزئیات', href: '#contact' }] })}>افزودن کارت</Button>
          </Space>
        );
      }

      case 'features': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={`ویژگی ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="عنوان" value={item.title || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, title: e.target.value } : c) })} />
                  <Input.TextArea size="small" rows={2} disabled={disabled} placeholder="توضیح" value={item.description || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, description: e.target.value } : c) })} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { icon: 'check', title: 'مزیت جدید', description: 'توضیح کوتاه' }] })}>افزودن ویژگی</Button>
          </Space>
        );
      }

      case 'gallery': {
        const images: Array<Record<string, any>> = Array.isArray(data.images) ? data.images : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {images.map((img, idx) => (
              <Card key={idx} size="small" title={`تصویر ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ images: images.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <ImageField label="نشانی تصویر" value={img.imageUrl} onChange={(imageUrl) => patch({ images: images.map((c, i) => i === idx ? { ...c, imageUrl } : c) })} disabled={disabled} />
                  <Input size="small" disabled={disabled} placeholder="توضیح کوتاه (کپشن)" value={img.caption || ''} onChange={(e) => patch({ images: images.map((c, i) => i === idx ? { ...c, caption: e.target.value } : c) })} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ images: [...images, { imageUrl: 'artwork:studio-hero', caption: 'تصویر جدید' }] })}>افزودن تصویر</Button>
          </Space>
        );
      }

      case 'stats': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان (اختیاری)" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {items.map((item, idx) => (
              <Space.Compact key={idx} style={{ width: '100%' }}>
                <Input style={{ width: '36%' }} disabled={disabled} placeholder="عدد" value={item.value || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, value: e.target.value } : c) })} />
                <Input style={{ width: '54%' }} disabled={disabled} placeholder="برچسب" value={item.label || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, label: e.target.value } : c) })} />
                <Button danger icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />
              </Space.Compact>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { value: '۱۰۰+', label: 'شاخص جدید' }] })}>افزودن آمار</Button>
          </Space>
        );
      }

      case 'testimonials': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={item.name || `نظر ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="نام مشتری" value={item.name || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, name: e.target.value } : c) })} />
                  <Input size="small" disabled={disabled} placeholder="شهر یا سمت" value={item.role || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, role: e.target.value } : c) })} />
                  <Input.TextArea size="small" rows={2} disabled={disabled} placeholder="متن نظر" value={item.quote || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, quote: e.target.value } : c) })} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { name: 'مشتری همراه', quote: 'بسیار راضی بودم.', rating: 5 }] })}>افزودن نظر</Button>
          </Space>
        );
      }

      case 'faq': {
        const items: Array<Record<string, any>> = Array.isArray(data.items) ? data.items : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            {items.map((item, idx) => (
              <Card key={idx} size="small" title={`سوال ${idx + 1}`} extra={<Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => patch({ items: items.filter((_, i) => i !== idx) })} />}>
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                  <Input size="small" disabled={disabled} placeholder="پرسش" value={item.question || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, question: e.target.value } : c) })} />
                  <Input.TextArea size="small" rows={3} disabled={disabled} placeholder="پاسخ" value={item.answer || ''} onChange={(e) => patch({ items: items.map((c, i) => i === idx ? { ...c, answer: e.target.value } : c) })} />
                </Space>
              </Card>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ items: [...items, { question: 'سوال جدید؟', answer: 'پاسخ را اینجا بنویسید.' }] })}>افزودن پرسش</Button>
          </Space>
        );
      }

      case 'cta_banner':
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="برچسب بالا" value={data.eyebrow || ''} onChange={(e) => patch({ eyebrow: e.target.value })} />
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input.TextArea disabled={disabled} rows={2} placeholder="زیرعنوان" value={data.subtitle || ''} onChange={(e) => patch({ subtitle: e.target.value })} />
            <Input disabled={disabled} addonBefore="متن دکمه" value={data.ctaLabel || ''} onChange={(e) => patch({ ctaLabel: e.target.value })} />
            <Input dir="ltr" disabled={disabled} addonBefore="پیوند" value={data.ctaHref || ''} onChange={(e) => patch({ ctaHref: e.target.value })} />
          </Space>
        );

      case 'contact_map': {
        const socials: SiteSocialLink[] = Array.isArray(data.socials) ? data.socials : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input dir="ltr" disabled={disabled} addonBefore="تلفن" value={data.phone || ''} onChange={(e) => patch({ phone: e.target.value })} />
            <Input dir="ltr" disabled={disabled} addonBefore="واتس‌اپ" value={data.whatsapp || ''} onChange={(e) => patch({ whatsapp: e.target.value })} placeholder="989120000000" />
            <Input disabled={disabled} addonBefore="ساعت کاری" value={data.hours || ''} onChange={(e) => patch({ hours: e.target.value })} />
            <Input.TextArea disabled={disabled} rows={2} placeholder="نشانی کامل" value={data.address || ''} onChange={(e) => patch({ address: e.target.value })} />
            <Divider style={{ margin: '4px 0' }}>شبکه‌های اجتماعی</Divider>
            {socials.map((soc, idx) => (
              <Space.Compact key={idx} style={{ width: '100%' }}>
                <Select
                  style={{ width: '38%' }}
                  disabled={disabled}
                  value={soc.network}
                  options={networkOptions}
                  onChange={(network) => patch({ socials: socials.map((s, i) => i === idx ? { ...s, network } : s) })}
                />
                <Input dir="ltr" style={{ width: '52%' }} disabled={disabled} placeholder="https://..." value={soc.url || ''} onChange={(e) => patch({ socials: socials.map((s, i) => i === idx ? { ...s, url: e.target.value } : s) })} />
                <Button danger icon={<DeleteOutlined />} onClick={() => patch({ socials: socials.filter((_, i) => i !== idx) })} />
              </Space.Compact>
            ))}
            <Button block icon={<PlusOutlined />} disabled={disabled} onClick={() => patch({ socials: [...socials, { network: 'instagram', url: 'https://www.instagram.com/' }] })}>افزودن شبکه اجتماعی</Button>
          </Space>
        );
      }

      case 'rich_text': {
        const paragraphs: string[] = Array.isArray(data.paragraphs) ? data.paragraphs : [];
        return (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input disabled={disabled} addonBefore="عنوان" value={data.title || ''} onChange={(e) => patch({ title: e.target.value })} />
            <Input.TextArea
              disabled={disabled}
              rows={7}
              placeholder="هر پاراگراف در یک خط جداگانه"
              value={paragraphs.join('\n\n')}
              onChange={(e) => patch({ paragraphs: e.target.value.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) })}
            />
            <Input disabled={disabled} addonBefore="یادداشت" value={data.note || ''} onChange={(e) => patch({ note: e.target.value })} />
          </Space>
        );
      }
    }
  };

  return (
    <Card
      size="small"
      title={`ویرایش: ${SITE_SECTION_LABELS[block.type]}`}
      extra={(
        <Button size="small" danger type="text" icon={<DeleteOutlined aria-hidden="true" />} disabled={disabled} onClick={onDelete}>
          حذف بخش
        </Button>
      )}
    >
      {renderFields()}
    </Card>
  );
}
