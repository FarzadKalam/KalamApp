import { lazy, Suspense, useState } from 'react';
import { Button, Input, Modal, Select, Skeleton } from 'antd';
import { EnvironmentOutlined } from '@ant-design/icons';
import { CARD_NETWORKS, CARD_WIDGETS, getCardNetwork, isCardNetwork, type CardWidget } from '../../utils/digitalBusinessCard';
import { CardNetworkIcon } from './DigitalCardPreview';
import type { LocationLatLng } from '../../utils/location';

const LocationMap = lazy(() => import('../location/LocationPickerMap'));
const networks = Object.entries(CARD_NETWORKS).map(([value, details]) => ({ value, label: details.label }));

function CardLocationEditor({ point, onChange }: { point?: LocationLatLng; onChange: (point: LocationLatLng) => void }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<LocationLatLng | null>(null);
  return (
    <>
      <Button icon={<EnvironmentOutlined />} onClick={() => { setSelected(point || null); setOpen(true); }}>
        {point ? 'تغییر نقطه روی نقشه' : 'انتخاب نقطه روی نقشه'}
      </Button>
      {point && <p className="!mb-0 text-sm text-zinc-600 dark:text-zinc-300">
        <bdi dir="ltr">{point.lat.toFixed(5)}, {point.lng.toFixed(5)}</bdi>
      </p>}
      <Modal open={open} title="موقعیت کسب‌وکار" okText="ثبت نقطه" cancelText="انصراف"
        destroyOnHidden okButtonProps={{ disabled: !selected }} onCancel={() => setOpen(false)}
        onOk={() => { if (selected) { onChange(selected); setOpen(false); } }}>
        <p>روی نقشه نقطهٔ مقصد را انتخاب کنید.</p>
        <Suspense fallback={<Skeleton active paragraph={{ rows: 4 }} />}>
          <LocationMap value={selected} onChange={setSelected} worldwide />
        </Suspense>
      </Modal>
    </>
  );
}

export default function DigitalCardWidgetEditor({ widget, onChange }: {
  widget: CardWidget; onChange: (widget: CardWidget) => void;
}) {
  const edit = (patch: Partial<CardWidget>) => onChange({ ...widget, ...patch });
  const hasTarget = widget.type === 'social' || widget.type === 'link' || widget.type === 'phone';
  const targetLabel = widget.type === 'phone' ? 'شمارهٔ تماس' : widget.type === 'social' ? 'شناسه یا نشانی حساب' : 'نشانی پیوند';
  const textLabel = hasTarget || widget.type === 'location' ? 'عنوان نمایشی' : CARD_WIDGETS[widget.type];
  const multiline = widget.type === 'text' || widget.type === 'address';
  return (
    <div className="grid gap-3">
      {widget.type === 'social' && (
        <div className="grid gap-1">
          <span id="digital-card-network-label">شبکهٔ اجتماعی</span>
          <Select
            aria-labelledby="digital-card-network-label"
            value={widget.network}
            options={networks}
            showSearch optionFilterProp="label"
            optionRender={(option) => <span className="flex items-center gap-2"><CardNetworkIcon network={isCardNetwork(option.value) ? option.value : undefined} />{option.label}</span>}
            onChange={(network) => {
              if (isCardNetwork(network)) edit({ network });
            }}
          />
        </div>
      )}
      <label className="grid gap-1">
        <span>{textLabel}</span>
        {multiline
          ? <Input.TextArea value={widget.text} maxLength={5000} autoSize={{ minRows: 3, maxRows: 8 }} onChange={(event) => edit({ text: event.target.value })} />
          : <Input value={widget.text} maxLength={180} onChange={(event) => edit({ text: event.target.value })} />}
      </label>
      {hasTarget && (
        <label className="grid gap-1">
          <span>{targetLabel}</span>
          <Input value={widget.value || ''} dir="ltr"
            type={widget.type === 'phone' ? 'tel' : 'text'} maxLength={widget.type === 'phone' ? 48 : 2048}
            placeholder={widget.type === 'phone' ? '+982100000000' : widget.type === 'social' && getCardNetwork(widget.network).base ? '@username' : 'https://example.com'}
            onChange={(event) => edit({ value: event.target.value })} />
          {widget.type === 'social' && widget.network === 'whatsapp' && (
            <span className="text-xs text-zinc-600 dark:text-zinc-300">شماره را با کد کشور وارد کنید.</span>
          )}
        </label>
      )}
      {widget.type === 'location' && <CardLocationEditor point={widget.point} onChange={(point) => edit({ point })} />}
    </div>
  );
}
