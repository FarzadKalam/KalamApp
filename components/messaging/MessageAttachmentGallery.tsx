import {saveMessageAttachment} from '../../utils/saveMessageAttachment';
import { isNativeCapacitorApp } from '../../utils/nativeBridge';
import React, { useMemo, useState } from 'react';
import {
  DeleteOutlined,
  DownloadOutlined,
  PlayCircleFilled,
} from '@ant-design/icons';
import { Button, Modal, Tooltip } from 'antd';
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
  inverse?: boolean;
  presentation?: 'assistant';
  onRefreshSharedContent?: () => Promise<void>;
  onRemove?: (attachment: NoteAttachment) => void;
};

const isPdfAttachment = (attachment?: NoteAttachment | null) => {
  if (!attachment) return false;
  const mimeType = String(attachment.mimeType || '').toLowerCase();
  const target = `${String(attachment.name || '')} ${String(attachment.url || '')}`;
  return mimeType === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(target);
};

const AudioAttachmentPlayer: React.FC<{ name: string; url?: string | null; call?: boolean; inverse?: boolean }> = ({
  name,
  url,
  call = false,
  inverse = false,
}) => (
  <div className="mt-2">
    <AiAudioPlayer
      src={url}
      title={call ? 'ضبط تماس' : 'پیام صوتی'}
      subtitle={name}
      downloadName={name}
      inverse={inverse}
      compact
    />
  </div>
);

const MessageAttachmentGallery: React.FC<MessageAttachmentGalleryProps> = ({
  attachments = [],
  call = false,
  inverse = false,
  presentation,
  onRefreshSharedContent,
  onRemove,
}) => {
  const [visibleImages, setVisibleImages] = useState(4);
  const [previewAttachment, setPreviewAttachment] = useState<NoteAttachment | null>(null);
  const allAttachments = useMemo(() => dedupeAttachments(attachments), [attachments]);
  const sharedAttachments = allAttachments.filter((attachment) => attachment.sharedContent);
  const normalized = allAttachments.filter((attachment) => !attachment.sharedContent);
  const images = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'image');
  const videos = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'video');
  const files = normalized.filter((attachment) => resolveNoteAttachmentFileType(attachment) === 'file');
  const audios = normalized.filter((attachment) => {
    const type = resolveNoteAttachmentFileType(attachment);
    return type === 'audio' || type === 'voice';
  });

  if (allAttachments.length === 0) return null;

  const fileCardClass = inverse
    ? 'border-white/20 bg-white/95 text-slate-900 shadow-sm hover:bg-white'
    : 'border-gray-200/90 bg-white text-gray-800 shadow-[0_2px_8px_rgba(0,0,0,0.04)] hover:border-[rgba(var(--brand-400-rgb),0.8)] dark:border-white/[0.10] dark:bg-[#1e1e1e] dark:text-gray-100';

  const downloadBtnClass = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-600 transition hover:border-[rgb(var(--brand-400-rgb))] hover:bg-[rgba(var(--brand-50-rgb),0.9)] hover:text-[rgb(var(--brand-600-rgb))] dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:text-[rgb(var(--brand-300-rgb))]';
  const removeBtnClass = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-200/80 bg-red-50 text-red-600 transition hover:border-red-400 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300';

  return (
    <div className={`mt-2.5 space-y-2${presentation === 'assistant' ? ' ai-generated-gallery' : ''}`}>
      {sharedAttachments.map((attachment) => (
        <MessageSharedContentPreview key={attachment.sharedContent!.permalink} attachment={attachment} onRefresh={onRefreshSharedContent} />
      ))}

      {images.length > 0 ? (
        <div className={`grid gap-1.5 ${presentation === 'assistant' ? 'w-full max-w-[480px] ' : ''}${images.length === 1 ? (presentation === 'assistant' ? 'grid-cols-1' : 'max-w-[200px] grid-cols-1') : (presentation === 'assistant' ? 'grid-cols-2' : 'max-w-[280px] grid-cols-2')}`}>
          {images.slice(0, visibleImages).map((attachment, index) => {
            const hiddenCount = images.length - visibleImages;
            const showOverlay = index === visibleImages - 1 && hiddenCount > 0;
            return (
              <div
                key={`${attachment.name}-${attachment.url || index}`}
                className="group relative aspect-square overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-100 shadow-sm dark:border-white/10 dark:bg-[#1a1a1a]"
              >
                <button
                  type="button"
                  className="block h-full w-full text-right"
                  aria-label={`نمایش تصویر ${attachment.name}`}
                  onClick={() => showOverlay ? setVisibleImages((count) => count + 12) : setPreviewAttachment(attachment)}
                >
                  <MessageAttachmentImage
                    attachment={attachment}
                    className={`h-full w-full ${presentation === 'assistant' ? 'object-contain' : 'object-cover'}`}
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/25 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-medium text-white">
                    <span className="line-clamp-1">{attachment.name}</span>
                  </div>
                  {showOverlay ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm font-bold text-white">
                      +{toPersianNumber(String(hiddenCount))}
                    </div>
                  ) : null}
                </button>
                {attachment.url && !showOverlay ? (
                  <Tooltip title="دانلود تصویر">
                    <button type="button"
                      aria-label={`دانلود ${attachment.name}`}
                      onClick={(event) => { event.stopPropagation(); void saveMessageAttachment(attachment); }}
                      className="absolute top-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70"
                    >
                      <DownloadOutlined className="text-[11px]" />
                    </button>
                  </Tooltip>
                ) : null}
                {onRemove && !showOverlay ? (
                  <Tooltip title="حذف تصویر">
                    <button type="button"
                      aria-label={`حذف ${attachment.name}`}
                      onClick={(event) => { event.stopPropagation(); onRemove(attachment); }}
                      className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-red-600/85 text-white backdrop-blur-sm transition hover:bg-red-700"
                    >
                      <DeleteOutlined className="text-[11px]" />
                    </button>
                  </Tooltip>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {images.length > visibleImages ? (
        <Button type="link" size="small" onClick={() => setVisibleImages((count) => count + 12)}>
          نمایش تصاویر بیشتر ({toPersianNumber(String(images.length - visibleImages))})
        </Button>
      ) : null}

      {videos.length > 0 ? (
        <div className="grid max-w-[260px] grid-cols-1 gap-1.5">
          {videos.map((attachment, idx) => (
            <div
              key={`${attachment.name}-${attachment.url || idx}`}
              className="group relative aspect-video overflow-hidden rounded-2xl border border-slate-200/80 bg-black shadow-sm dark:border-white/10"
            >
              <button
                type="button"
                className="block h-full w-full text-right"
                aria-label={`پخش ویدیو ${attachment.name}`}
                onClick={() => setPreviewAttachment(attachment)}
              >
                {attachment.url ? (
                  <video
                    src={attachment.url}
                    preload="metadata"
                    muted
                    playsInline
                    className="h-full w-full object-contain bg-black"
                  />
                ) : null}
                <div className="absolute inset-0 flex items-center justify-center bg-black/20 transition group-hover:bg-black/30">
                  <PlayCircleFilled className="text-4xl text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.55)] transition group-hover:scale-105" />
                </div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-medium text-white">
                  <span className="line-clamp-1">{attachment.name}</span>
                </div>
              </button>
              {attachment.url ? (
                <Tooltip title="دانلود ویدیو">
                  <button type="button"
                    aria-label={`دانلود ${attachment.name}`}
                    onClick={(event) => { event.stopPropagation(); void saveMessageAttachment(attachment); }}
                    className="absolute top-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70"
                  >
                    <DownloadOutlined className="text-[11px]" />
                  </button>
                </Tooltip>
              ) : null}
              {onRemove ? (
                <Tooltip title="حذف ویدیو">
                  <button type="button"
                    aria-label={`حذف ${attachment.name}`}
                    onClick={(event) => { event.stopPropagation(); onRemove(attachment); }}
                    className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-red-600/85 text-white backdrop-blur-sm transition hover:bg-red-700"
                  >
                    <DeleteOutlined className="text-[11px]" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="grid max-w-[360px] grid-cols-1 gap-2">
          {files.map((attachment, idx) => (
            <div
              key={`${attachment.name}-${attachment.url || idx}`}
              className={`flex min-w-0 items-center gap-2.5 rounded-2xl border p-2 transition ${fileCardClass} ${attachment.url ? '' : 'opacity-65'}`}
              dir="rtl"
            >
              <button
                type="button"
                disabled={!attachment.url}
                onClick={() => { if (attachment.url) setPreviewAttachment(attachment); }}
                aria-label={`پیش‌نمایش فایل ${attachment.name}`}
                className={`flex min-w-0 flex-1 items-center gap-2.5 text-right ${attachment.url ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl">
                  <FileExtensionTile fileName={attachment.name} url={attachment.url || ''} mimeType={attachment.mimeType || null} compact />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold leading-5 text-inherit">{attachment.name}</div>
                  <div className={`text-[10.5px] leading-4 ${inverse ? 'text-slate-500' : 'text-slate-500 dark:text-slate-400'}`}>
                    {attachment.url ? 'فایل پیوست — کلیک برای پیش‌نمایش' : 'در انتظار دریافت فایل'}
                  </div>
                </div>
              </button>
              {attachment.url ? (
                <Tooltip title="دانلود فایل">
                  <button type="button"
                    aria-label={`دانلود ${attachment.name}`}
                    onClick={(event) => { event.stopPropagation(); void saveMessageAttachment(attachment); }}
                    className={downloadBtnClass}
                  >
                    <DownloadOutlined className="text-[14px]" />
                  </button>
                </Tooltip>
              ) : null}
              {onRemove ? (
                <Tooltip title="حذف فایل">
                  <button type="button"
                    aria-label={`حذف ${attachment.name}`}
                    onClick={(event) => { event.stopPropagation(); onRemove(attachment); }}
                    className={removeBtnClass}
                  >
                    <DeleteOutlined className="text-[14px]" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {audios.map((attachment, idx) => (
        <div key={`${attachment.name}-${attachment.url || idx}`} className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <AudioAttachmentPlayer
              name={attachment.name}
              url={attachment.url}
              call={call}
              inverse={inverse}
            />
          </div>
          {onRemove ? (
            <Tooltip title="حذف فایل صوتی">
              <button type="button"
                aria-label={`حذف ${attachment.name}`}
                onClick={(event) => { event.stopPropagation(); onRemove(attachment); }}
                className={removeBtnClass}
              >
                <DeleteOutlined className="text-[14px]" />
              </button>
            </Tooltip>
          ) : null}
        </div>
      ))}

      <Modal
        open={Boolean(previewAttachment)}
        title={previewAttachment?.name || 'پیش‌نمایش فایل'}
        footer={previewAttachment?.url ? (
          <div className="flex flex-wrap justify-end gap-2">
            {images.includes(previewAttachment) ? (
              <>
                <Button disabled={images.indexOf(previewAttachment) <= 0} onClick={() => setPreviewAttachment(images[images.indexOf(previewAttachment) - 1])}>تصویر قبلی</Button>
                <Button disabled={images.indexOf(previewAttachment) >= images.length - 1} onClick={() => setPreviewAttachment(images[images.indexOf(previewAttachment) + 1])}>تصویر بعدی</Button>
              </>
            ) : null}
            <Button onClick={() => setPreviewAttachment(null)}>بستن</Button>
            {!isNativeCapacitorApp() && <Button href={previewAttachment.url} target="_blank" rel="noopener noreferrer">باز کردن فایل اصلی</Button>}
            <Button type="primary" onClick={() => void saveMessageAttachment(previewAttachment)} icon={<DownloadOutlined />}>دانلود</Button>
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
          <video src={previewAttachment.url} controls autoPlay playsInline className="max-h-[70vh] w-full rounded-2xl bg-black object-contain" />
        ) : isPdfAttachment(previewAttachment) && previewAttachment?.url ? (
          <iframe
            title={previewAttachment.name || 'PDF'}
            src={previewAttachment.url}
            sandbox=""
            className="h-[70vh] w-full rounded-2xl border-0 bg-white"
          />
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
