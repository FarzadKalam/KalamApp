import React, { useState } from 'react';
import { Button, Modal } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { isNativeCapacitorApp } from '../../utils/nativeBridge';
import { saveMessageAttachment } from '../../utils/saveMessageAttachment';

export function AndroidReleaseDownload({ release, required = false }: {
  release: { version: string; release_notes?: string | null; download_url: string };
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveMessageAttachment({
        name: 'TazeSystem-' + release.version + '.apk',
        url: release.download_url,
        mimeType: 'application/vnd.android.package-archive',
      });
    } finally { setBusy(false); }
  };
  return <>
    <Button type="primary" icon={<DownloadOutlined />} onClick={() => setOpen(true)}>دریافت نسخهٔ اندروید</Button>
    <Modal title={'دانلود نسخهٔ ' + release.version} open={required || open} zIndex={15100}
      closable={!required} maskClosable={!required} keyboard={!required} footer={null}
      onCancel={() => setOpen(false)}>
      <div dir="rtl" className="space-y-4">
        {release.release_notes && <div className="whitespace-pre-line"><strong>تغییرات این نسخه:</strong><br />{release.release_notes}</div>}
        <p>فایل نصب را در پوشهٔ دانلودها ذخیره کنید. سپس آن را از همان پوشه باز کنید و گزینهٔ به‌روزرسانی را بزنید.</p>
        <Button block type="primary" loading={busy} {...(isNativeCapacitorApp()
          ? { onClick: save } : { href: release.download_url, target: '_blank', rel: 'noopener noreferrer' })}>دانلود فایل نصب اندروید (APK)</Button>
      </div>
    </Modal>
  </>;
}
