import { useRef } from 'react';
import { App, Button, Input, QRCode, Space } from 'antd';
import { CopyOutlined, DownloadOutlined, ExportOutlined, ShareAltOutlined } from '@ant-design/icons';
import AdaptivePickerSurface from '../AdaptivePickerSurface';

export default function DigitalCardShare({ url, name, open, onClose }: {
  url: string; name: string; open: boolean; onClose: () => void;
}) {
  const qr = useRef<HTMLDivElement>(null);
  const { message } = App.useApp();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message.success('پیوند کارت کپی شد.');
    } catch {
      message.error('کپی پیوند ناموفق بود. می‌توانید متن پیوند را انتخاب کنید.');
    }
  };

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: name, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    await copy();
  };

  const download = () => {
    const svg = qr.current?.querySelector('svg');
    const viewBox = svg?.viewBox.baseVal;
    if (!svg || !viewBox?.width) {
      message.error('دانلود QR ناموفق بود.');
      return;
    }
    const quietZone = 4;
    const edge = viewBox.width + quietZone * 2;
    const printable = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    printable.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    printable.setAttribute('viewBox', `0 0 ${edge} ${edge}`);
    printable.setAttribute('width', '512');
    printable.setAttribute('height', '512');
    const paper = document.createElementNS(printable.namespaceURI, 'rect');
    paper.setAttribute('width', String(edge));
    paper.setAttribute('height', String(edge));
    paper.setAttribute('fill', '#fff');
    printable.append(paper);
    const code = svg.cloneNode(true) as SVGSVGElement;
    code.setAttribute('x', String(quietZone));
    code.setAttribute('y', String(quietZone));
    code.setAttribute('width', String(viewBox.width));
    code.setAttribute('height', String(viewBox.height));
    code.removeAttribute('style');
    printable.append(code);
    const objectUrl = URL.createObjectURL(new Blob([printable.outerHTML], { type: 'image/svg+xml;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = 'digital-business-card-qr.svg';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  return (
    <AdaptivePickerSurface open={open} title="لینک و QR کارت" onClose={onClose}>
      <div className="grid justify-items-center gap-4 py-2">
        <div ref={qr} className="rounded-2xl bg-white p-2" role="img" aria-label="کد QR کارت ویزیت دیجیتال">
          <QRCode type="svg" value={url} size={184} bgColor="#fff" color="#111" bordered={false} />
        </div>
        <Input dir="ltr" readOnly value={url} aria-label="پیوند دائمی کارت" onFocus={(event) => event.target.select()} />
        <Space wrap className="justify-center">
          <Button size="large" className="!min-h-11" icon={<CopyOutlined aria-hidden="true" />} onClick={() => void copy()}>کپی</Button>
          <Button size="large" className="!min-h-11" icon={<ShareAltOutlined aria-hidden="true" />} onClick={() => void share()}>اشتراک‌گذاری</Button>
          <Button size="large" className="!min-h-11" icon={<DownloadOutlined aria-hidden="true" />} onClick={download}>دانلود QR</Button>
          <Button size="large" className="!min-h-11" icon={<ExportOutlined aria-hidden="true" />} href={url} target="_blank" rel="noopener noreferrer">باز کردن کارت</Button>
        </Space>
      </div>
    </AdaptivePickerSurface>
  );
}
