import { prepareInstagramUpload } from '../../utils/instagramUploads';
import { useState } from 'react';
import { App, Spin } from 'antd';
import AttachmentSourceButton from '../common/AttachmentSourceButton';
import ComposerAttachmentChips from '../common/ComposerAttachmentChips';
import FileManagerPickerModal from '../files/FileManagerPickerModal';
import { uploadNoteAttachments } from '../../utils/noteAttachments';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import type { NoteAttachment } from '../../utils/noteContent';
import { validateInstagramAttachment } from '../../supabase/functions/_shared/instagram-media';

export default function InstagramAttachmentsField({ value = [], onChange, disabled, imageOnly, recordId, moduleId = 'workflows' }: {
  value?: NoteAttachment[]; onChange: (value: NoteAttachment[]) => void; disabled?: boolean; imageOnly?: boolean;
  recordId?: string | null; moduleId?: string;
}) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const append = (items: NoteAttachment[]) => {
    items.forEach(item => validateInstagramAttachment(item, imageOnly));
    const next = imageOnly ? items.slice(0, 1) : Array.from(new Map([...value, ...items].map(item => [item.url, item])).values());
    if (next.length > 10) throw new Error('حداکثر ۱۰ پیوست انتخاب کنید.');
    onChange(next);
  };
  const upload = async (files: File[]) => {
    if (disabled || busy) return;
    setBusy(true);
    try {
      const selected = imageOnly ? files.slice(0, 1) : files;
      if (!imageOnly && value.length + selected.length > 10) throw new Error('حداکثر ۱۰ پیوست انتخاب کنید.');
      const prepared=[];for(const file of selected)prepared.push(await prepareInstagramUpload(file,imageOnly));
      append(await uploadNoteAttachments(moduleId, recordId, prepared));
    } catch (error) { message.error(toFaErrorMessage(error, 'بارگذاری پیوست ناموفق بود.')); }
    finally { setBusy(false); }
  };
  return <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10" aria-busy={busy}>
    <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{imageOnly ? 'تصویر کارت / ویترین' : 'عکس، ویدیو، صوت و PDF'}</span>
      {busy ? <Spin size="small" /> : !disabled ? <AttachmentSourceButton onFilesSelected={files => void upload(files)} onChooseExisting={() => setOpen(true)} active={Boolean(value.length)} /> : null}
    </div>
    <ComposerAttachmentChips items={value.map(item => ({ ...item, id: item.url, onRemove: disabled || busy ? undefined : () => onChange(value.filter(entry => entry.url !== item.url)) }))} />
    <div className="text-xs leading-5 text-slate-500">{imageOnly ? 'PNG و JPEG، تا ۸ مگابایت؛ از دستگاه یا فایل‌های نرم‌افزار.' : 'حداکثر ۱۰ پیوست؛ تصویر تا ۸ و صوت، ویدیو و PDF تا ۲۵ مگابایت. ترتیب انتخاب، ترتیب ارسال است.'}</div>
    <FileManagerPickerModal open={open} onClose={() => setOpen(false)} multiple={!imageOnly} fileTypes={imageOnly ? ['image'] : undefined}
      moduleId={moduleId} recordId={recordId} title={imageOnly ? 'انتخاب تصویر کارت' : 'انتخاب پیوست‌های پاسخ'} zIndex={15500}
      onSelect={items => { try { append(items); setOpen(false); } catch (error) { message.error(toFaErrorMessage(error, 'پیوست انتخاب‌شده معتبر نیست.')); } }}
      onUploadFiles={files => void upload(files)} />
  </div>;
}
