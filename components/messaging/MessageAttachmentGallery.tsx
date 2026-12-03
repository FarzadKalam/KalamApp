import React, { useMemo, useState } from 'react';
import {
  DownloadOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import { Button, Modal } from 'antd';
import MessageAttachmentImage from './MessageAttachmentImage';
import MessageSharedContentPreview from './MessageSharedContentPreview';
import FileExtensionTile from '../files/FileExtensionTile';
import AiAudioPlayer from '../ai/AiAudioPlayer';
import type { NoteAttachment } from '../../utils/noteContent';
import { resolveNoteAttachmentFileType } from '../../utils/noteContent';
import { dedupeAttachments } from '../../utils/messageAttachments';
import { toPersianNumber } from '../../utils/persianNumberFormatter';

type MessageAttachmentGalleryProps = {
  attachments?: Array<NoteAttachment | null | undefined>;
  call?: boolean;
  presentation?: 'assistant';
  onRefreshSharedContent?: () => Promise<void>;
};

const AudioAttachmentPlayer: React.FC<{ name: string; url?: string | null; call?: boolean }> = ({ name, url, call = false }) => (
  <div className="mt-2">
    <AiAudioPlayer src={url} title={call ? 'ضبط تماس' : 'پیام صوتی'} subtitle={name} downloadName={name} compact />
  </div>
);

const MessageAttachmentGallery: React.FC<MessageAttachmentGalleryProps> = ({ attachments = [], call = false, presentation, onRefreshSharedContent }) => {
  const [visibleImages, setVisibleImages] = useState(4);
  const [previewAttachment, setPreviewAttachment] = useState<NoteAttachment | null>(null);
  const allAttachments = useMemo(() => dedupeAttachments(attachments), [attachments]);
  const sharedAttachments=allAttachments.filter(attachment=>attachment.sharedContent);
  const normalized=allAttachments.filter(attachment=>!attachment.sharedContent);
  const images = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'image');
  const videos = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'video');
  const files = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'file');
  const audios = normalized.filter((attachment) => {
    const type = resolveNoteAttachmentFileType(attachment);
    return type === 'audio' || type === 'voice';
  });

  if (allAttachments.length === 0) return null;

  return (
    <div className={`mt-3 space-y-2${presentation === 'assistant' ? ' ai-generated-gallery' : ''}`}>
      {sharedAttachments.map(attachment=><MessageSharedContentPreview key={attachment.sharedContent!.permalink} attachment={attachment} onRefresh={onRefreshSharedContent} />)}
      {images.length > 0 ? (
        <div className={`grid gap-1.5 ${presentation === 'assistant' ? 'w-full max-w-[480px] ' : ''}${images.length === 1 ? (presentation === 'assistant' ? 'grid-cols-1' : 'max-w-[156px] grid-cols-1') : (presentation === 'assistant' ? 'grid-cols-2' : 'max-w-[260px] grid-cols-2')}`}>
          {images.slice(0, visibleImages).map((attachment, index) => {
            const hiddenCount = images.length - visibleImages;
            const showOverlay = index === visibleImages - 1 && hiddenCount > 0;
            return (
              <button
                type="button"
                key={`${attachment.name}-${attachment.url || index}`}
                className="group relative aspect-square overflow-hidden rounded-2xl border border-slate-200 bg-[linear-gradient(135deg,rgba(var(--brand-100-rgb),0.95),rgba(var(--brand-50-rgb),0.72),rgba(255,255,255,0.92))] text-right shadow-sm transition hover:border-[rgba(var(--brand-300-rgb),0.9)] dark:border-white/[0.08] dark:bg-[linear-gradient(135deg,rgba(var(--brand-700-rgb),0.26),rgba(255,255,255,0.06))]"
                aria-label={`نمایش تصویر ${attachment.name}`}
                onClick={() => showOverlay ? setVisibleImages((count) => count + 12) : setPreviewAttachment(attachment)}
              >
                <MessageAttachmentImage attachment={attachment} className={`h-full w-full ${presentation === 'assistant' ? 'object-contain' : 'object-cover'}`} />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/45 to-transparent p-2 text-[11px] font-semibold text-white">
                  <span className="line-clamp-1">{attachment.name}</span>
                </div>
                {showOverlay ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-bold text-white">
                    +{toPersianNumber(String(hiddenCount))}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
      {images.length > visibleImages ? <Button type="link" size="small" onClick={() => setVisibleImages((count) => count + 12)}>نمایش تصاویر بیشتر ({toPersianNumber(String(images.length - visibleImages))})</Button> : null}
      {videos.length > 0 ? (
        <div className="grid max-w-[220px] grid-cols-1 gap-1.5">
          {videos.map((attachment) => (
            <button
              type="button"
              key={`${attachment.name}-${attachment.url || 'video'}`}
              className="relative aspect-video overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 text-right shadow-sm transition hover:border-[rgba(var(--brand-300-rgb),0.9)] dark:border-white/[0.08]"
              aria-label={`پخش ویدیو ${attachment.name}`}
              onClick={() => setPreviewAttachment(attachment)}
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(var(--brand-300-rgb),0.45),transparent_36%),linear-gradient(135deg,#111827,#334155)]" />
              <div className="absolute inset-0 flex items-center justify-center text-white">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/36 backdrop-blur">
                  <PlayCircleOutlined className="text-2xl" />
                </span>
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2 text-[11px] font-semibold text-white">
                <span className="line-clamp-1">{attachment.name}</span>
              </div>
            </button>
          ))}
        </div>
      ) : null}
      {files.length > 0 ? (
        <div className="grid max-w-[360px] grid-cols-1 gap-2 sm:grid-cols-2">
          {files.map((attachment) => (
            <a
              href={attachment.url || undefined}
              download={attachment.url ? attachment.name : undefined}
              target="_blank"
              rel="noreferrer"
              key={`${attachment.name}-${attachment.url || 'file'}`}
              className={`group flex min-w-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white/92 p-2 text-[11px] text-slate-600 shadow-sm transition hover:border-[rgba(var(--brand-300-rgb),0.9)] hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 ${attachment.url ? '' : 'pointer-events-none opacity-60'}`}
            >
              <FileExtensionTile fileName={attachment.name} url={attachment.url || ''} mimeType={attachment.mimeType || null} compact />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{attachment.name}</span>
                <span className="mt-0.5 block text-[10px] text-slate-400">فایل پیوست</span>
              </span>
              {attachment.url ? <DownloadOutlined className="shrink-0 text-slate-400 transition group-hover:text-[rgb(var(--brand-600-rgb))]" /> : null}
            </a>
          ))}
        </div>
      ) : null}
      {audios.map((attachment) => (
        <AudioAttachmentPlayer key={`${attachment.name}-${attachment.url || 'audio'}`} name={attachment.name} url={attachment.url} call={call} />
      ))}
      <Modal
        open={Boolean(previewAttachment)}
        title={previewAttachment?.name || 'پیش‌نمایش فایل'}
        footer={previewAttachment?.url ? (
          <div className="flex flex-wrap justify-end gap-2">
            {images.includes(previewAttachment) ? <>
              <Button disabled={images.indexOf(previewAttachment) <= 0} onClick={() => setPreviewAttachment(images[images.indexOf(previewAttachment) - 1])}>تصویر قبلی</Button>
              <Button disabled={images.indexOf(previewAttachment) >= images.length - 1} onClick={() => setPreviewAttachment(images[images.indexOf(previewAttachment) + 1])}>تصویر بعدی</Button>
            </> : null}
            <Button href={previewAttachment.url} target="_blank">باز کردن فایل اصلی</Button>
            <Button type="primary" href={previewAttachment.url} download={previewAttachment.name} icon={<DownloadOutlined />}>دانلود</Button>
          </div>
        ) : null}
        onCancel={() => setPreviewAttachment(null)}
        destroyOnHidden
        centered
        width={760}
      >
        {resolveNoteAttachmentFileType(previewAttachment) === 'image' && previewAttachment?.url ? (
          <MessageAttachmentImage attachment={previewAttachment} expanded className="max-h-[70vh] w-full rounded-2xl object-contain" />
        ) : resolveNoteAttachmentFileType(previewAttachment) === 'video' && previewAttachment?.url ? (
          <video src={previewAttachment.url} controls className="max-h-[70vh] w-full rounded-2xl bg-black" />
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300">
            پیش‌نمایش این فایل در دسترس نیست.
          </div>
        )}
      </Modal>
    </div>
  );
};

export default MessageAttachmentGallery;
