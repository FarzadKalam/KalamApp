import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Modal, Tooltip, Typography } from 'antd';
import {
  CloudUploadOutlined,
  DownloadOutlined,
  FolderOpenOutlined,
  LeftOutlined,
  PictureOutlined,
  PlayCircleFilled,
  RightOutlined,
} from '@ant-design/icons';
import { supabase } from '../supabaseClient';
import RecordFilesManager from './RecordFilesManager';
import FileExtensionTile, { inferFileExtension } from './files/FileExtensionTile';
import ResilientImage from './common/ResilientImage';
import { toPersianNumber } from '../utils/persianNumberFormatter';

interface RecordImageBoxProps {
  moduleId: string;
  recordId?: string | null;
  imageUrl?: string | null;
  canEdit?: boolean;
  canViewFilesManager?: boolean;
  canEditFilesManager?: boolean;
  canUploadFilesManager?: boolean;
  canDeleteFilesManager?: boolean;
  compact?: boolean;
  onImageUpdate?: (file: File) => Promise<boolean> | boolean;
  onMainImageChange?: (url: string | null) => void | Promise<void>;
  onUploadClick?: () => void;
  onPreviewClick?: (url: string, fileName: string | null, kind: 'image' | 'video' | 'file') => void;
  openFilesManagerByDefault?: boolean;
  highlightFileId?: string | null;
  onFilesManagerClose?: () => void;
  filesButtonLabel?: string;
  aspectRatio?: 'default' | '3/4';
}

type PreviewState = {
  url: string;
  kind: 'image' | 'video' | 'file' | 'empty';
  extension: string;
  fileName: string | null;
  mimeType: string | null;
};

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp', 'avif', 'heic', 'heif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg', 'mkv']);

const EMPTY_PREVIEW: PreviewState = {
  url: '',
  kind: 'empty',
  extension: '',
  fileName: null,
  mimeType: null,
};

const isImagePreview = (extension: string, mimeType?: string | null) => {
  const normalizedExt = String(extension || '').trim().replace(/^\./, '').toLowerCase();
  if (IMAGE_EXTENSIONS.has(normalizedExt)) return true;
  return String(mimeType || '').toLowerCase().startsWith('image/');
};

const isVideoPreview = (extension: string, mimeType?: string | null) => {
  const normalizedExt = String(extension || '').trim().replace(/^\./, '').toLowerCase();
  if (VIDEO_EXTENSIONS.has(normalizedExt)) return true;
  return String(mimeType || '').toLowerCase().startsWith('video/');
};

const buildPreview = (url?: string | null, fileName?: string | null, mimeType?: string | null): PreviewState => {
  const normalizedUrl = String(url || '').trim();
  if (!normalizedUrl) return EMPTY_PREVIEW;
  const extension = inferFileExtension(fileName, normalizedUrl, mimeType);
  const kind = isImagePreview(extension, mimeType)
    ? 'image'
    : isVideoPreview(extension, mimeType)
      ? 'video'
      : 'file';
  return {
    url: normalizedUrl,
    kind,
    extension: extension || 'FILE',
    fileName: String(fileName || '').trim() || null,
    mimeType: String(mimeType || '').trim() || null,
  };
};

const splitFileName = (fileName: string) => {
  const normalized = String(fileName || '').trim();
  const lastDot = normalized.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === normalized.length - 1) {
    return { base: normalized || 'file', ext: '' };
  }
  return { base: normalized.slice(0, lastDot), ext: normalized.slice(lastDot + 1) };
};

const renameFile = (file: File, nextBase: string) => {
  const { base, ext } = splitFileName(file.name);
  const cleaned = String(nextBase || '').trim() || base || 'file';
  const nextName = ext ? `${cleaned}.${ext}` : cleaned;
  return new File([file], nextName, { type: file.type, lastModified: file.lastModified });
};

const getDownloadName = (item: PreviewState) => {
  if (item.fileName) return item.fileName;
  const raw = String(item.url || '').split('?')[0].split('#')[0].split('/').pop() || 'file';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

const RecordImageBox: React.FC<RecordImageBoxProps> = ({
  moduleId,
  recordId,
  imageUrl,
  canEdit = false,
  canViewFilesManager = true,
  canEditFilesManager = true,
  canUploadFilesManager,
  canDeleteFilesManager = true,
  compact = false,
  onImageUpdate,
  onMainImageChange,
  onUploadClick,
  onPreviewClick,
  openFilesManagerByDefault = false,
  highlightFileId = null,
  onFilesManagerClose,
  filesButtonLabel = 'مدیریت فایل‌ها',
  aspectRatio = 'default',
}) => {
  const [preview, setPreview] = useState<PreviewState>(EMPTY_PREVIEW);
  const [previews, setPreviews] = useState<PreviewState[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [playingVideoUrl, setPlayingVideoUrl] = useState<string | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [pendingUploadQueue, setPendingUploadQueue] = useState<File[]>([]);
  const [preparedUploadQueue, setPreparedUploadQueue] = useState<File[]>([]);
  const [pendingFileName, setPendingFileName] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const didSwipeRef = useRef(false);

  useEffect(() => {
    if (!openFilesManagerByDefault) return;
    setGalleryOpen(true);
  }, [openFilesManagerByDefault]);

  useEffect(() => {
    const direct = String(imageUrl || '').trim();
    if (!moduleId || !recordId) {
      const next = buildPreview(direct || null, null, null);
      setPreviews(next.kind === 'empty' ? [] : [next]);
      setPreviewIndex(0);
      setPreview(next);
      return;
    }

    let active = true;
    const loadPreview = async () => {
      try {
        if (direct) {
          const { data } = await supabase
            .from('record_files')
            .select('file_url,file_name,mime_type,file_type')
            .eq('module_id', moduleId)
            .eq('record_id', recordId)
            .order('created_at', { ascending: false })
            .limit(50);

          if (!active) return;
          const nextPreviews = (data || []).map((file: any) => buildPreview(file.file_url, file.file_name, file.mime_type));
          const directIndex = nextPreviews.findIndex((item) => item.url === direct);
          if (directIndex < 0) nextPreviews.unshift(buildPreview(direct, null, null));
          const selectedIndex = directIndex < 0 ? 0 : directIndex;
          setPreviews(nextPreviews);
          setPreview(nextPreviews[selectedIndex] || EMPTY_PREVIEW);
          setPreviewIndex(selectedIndex);
          return;
        }

        const { data, error } = await supabase
          .from('record_files')
          .select('file_url,file_name,mime_type,file_type')
          .eq('module_id', moduleId)
          .eq('record_id', recordId)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true })
          .limit(50);
        if (error) throw error;

        if (!active) return;
        const nextPreviews = (data || []).map((file: any) => buildPreview(file.file_url, file.file_name, file.mime_type));
        setPreviews(nextPreviews);
        setPreview(nextPreviews[0] || EMPTY_PREVIEW);
        setPreviewIndex(0);
      } catch {
        if (!active) return;
        const next = buildPreview(direct || null, null, null);
        setPreview(next);
        setPreviews(next.kind === 'empty' ? [] : [next]);
        setPreviewIndex(0);
      }
    };

    void loadPreview();
    return () => {
      active = false;
    };
  }, [imageUrl, moduleId, recordId]);

  useEffect(() => {
    setPreview(previews[previewIndex] || EMPTY_PREVIEW);
    setPlayingVideoUrl(null);
  }, [previewIndex, previews]);

  const canOpenFilesGallery = Boolean(moduleId && recordId && canViewFilesManager);
  const canTriggerDirectUpload = Boolean(onUploadClick || (canEdit && onImageUpdate));
  const canUploadAny = canTriggerDirectUpload || canOpenFilesGallery;
  const activeUploadFile = pendingUploadQueue[0] || null;
  const activeUploadExt = activeUploadFile ? splitFileName(activeUploadFile.name).ext : '';

  const previewAlt = useMemo(
    () => preview.fileName || (preview.kind === 'image' ? 'تصویر رکورد' : preview.kind === 'video' ? 'ویدیو رکورد' : 'فایل رکورد'),
    [preview.fileName, preview.kind],
  );

  const displayFileName = useMemo(() => {
    if (preview.kind === 'empty') return 'بدون فایل';
    return preview.fileName || getDownloadName(preview);
  }, [preview]);

  const handleCloseManager = () => {
    setGalleryOpen(false);
    onFilesManagerClose?.();
  };

  const movePreview = (delta: number) => {
    if (previews.length < 2) return;
    setPreviewIndex((current) => (current + delta + previews.length) % previews.length);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (previews.length < 2) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, video, input')) return;
    dragStartXRef.current = event.clientX;
    didSwipeRef.current = false;
    setDragOffsetX(0);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartXRef.current === null) return;
    const delta = event.clientX - dragStartXRef.current;
    if (Math.abs(delta) > 6) {
      setDragOffsetX(Math.max(-48, Math.min(48, delta * 0.45)));
    }
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartXRef.current;
    dragStartXRef.current = null;
    setDragOffsetX(0);
    if (start === null) return;
    const delta = event.clientX - start;
    if (Math.abs(delta) >= 36) {
      didSwipeRef.current = true;
      movePreview(delta > 0 ? -1 : 1);
    }
  };

  const startDirectUploadPrompt = (files: FileList | null) => {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    setPreparedUploadQueue([]);
    setPendingUploadQueue(list);
    setPendingFileName(splitFileName(list[0].name).base);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const closeUploadPrompt = () => {
    setPendingUploadQueue([]);
    setPreparedUploadQueue([]);
    setPendingFileName('');
  };

  const finalizeUploadQueue = async (files: File[]) => {
    if (!onImageUpdate || !files.length) return;
    for (const file of files) {
      await onImageUpdate(file);
    }
  };

  const confirmUploadPrompt = () => {
    if (!activeUploadFile) return;
    const renamed = renameFile(activeUploadFile, pendingFileName);
    const nextPrepared = [...preparedUploadQueue, renamed];
    const remaining = pendingUploadQueue.slice(1);
    if (remaining.length === 0) {
      closeUploadPrompt();
      void finalizeUploadQueue(nextPrepared);
      return;
    }
    setPreparedUploadQueue(nextPrepared);
    setPendingUploadQueue(remaining);
    setPendingFileName(splitFileName(remaining[0].name).base);
  };

  const triggerUpload = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (onUploadClick) {
      onUploadClick();
      return;
    }
    if (canEdit && onImageUpdate) {
      fileInputRef.current?.click();
      return;
    }
    if (canOpenFilesGallery) {
      setGalleryOpen(true);
    }
  };

  const hasMedia = preview.kind !== 'empty' && Boolean(preview.url);
  const frameRadius = compact ? 'rounded-xl' : 'rounded-2xl';
  const mediaAspectClass = compact
    ? 'h-36'
    : aspectRatio === '3/4'
      ? 'aspect-[3/4]'
      : 'h-48';

  return (
    <>
      <div
        className={[
          'flex w-full flex-col overflow-hidden border border-slate-200/90 bg-white shadow-sm dark:border-white/10 dark:bg-slate-900/70',
          frameRadius,
        ].join(' ')}
      >
        {/* Sharp, unobstructed media viewport */}
        <div
          className={`relative ${mediaAspectClass} w-full overflow-hidden ${preview.kind === 'video' ? 'bg-slate-950' : 'bg-slate-100 dark:bg-slate-950/60'} ${previews.length > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
          style={{ touchAction: 'pan-y' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onClick={() => {
            if (didSwipeRef.current) {
              didSwipeRef.current = false;
              return;
            }
            if (hasMedia && preview.kind !== 'video' && preview.kind !== 'empty' && onPreviewClick) {
              onPreviewClick(preview.url, preview.fileName, preview.kind);
            }
          }}
        >
          <div
            className="h-full w-full transition-transform duration-150 ease-out"
            style={dragOffsetX ? { transform: `translateX(${dragOffsetX}px)` } : undefined}
          >
            {preview.kind === 'image' ? (
              <ResilientImage
                src={preview.url}
                preset="hero"
                alt={previewAlt}
                className="h-full w-full select-none object-cover"
              />
            ) : preview.kind === 'video' ? (
              playingVideoUrl === preview.url ? (
                <video
                  src={preview.url}
                  controls
                  autoPlay
                  playsInline
                  className="h-full w-full bg-black object-contain"
                />
              ) : (
                <div className="relative h-full w-full bg-black">
                  <video
                    src={preview.url}
                    preload="metadata"
                    muted
                    playsInline
                    className="h-full w-full object-contain"
                  />
                  <button
                    type="button"
                    aria-label={`پخش ویدیو ${displayFileName}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setPlayingVideoUrl(preview.url);
                    }}
                    className="absolute inset-0 flex items-center justify-center bg-black/15 transition hover:bg-black/25"
                  >
                    <PlayCircleFilled className="text-4xl text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.55)] transition hover:scale-105" />
                  </button>
                </div>
              )
            ) : preview.kind === 'file' ? (
              <div className="flex h-full w-full items-center justify-center p-2">
                <FileExtensionTile
                  fileName={preview.fileName}
                  url={preview.url}
                  mimeType={preview.mimeType}
                  className="h-full w-full dark:from-gray-800 dark:to-gray-900 dark:text-gray-100"
                />
              </div>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-400 dark:text-slate-500">
                <PictureOutlined className={compact ? 'text-2xl' : 'text-3xl'} />
                <span className="px-2 text-center text-[11px] font-medium">تصویر یا فایلی نیست</span>
              </div>
            )}
          </div>

          {/* Minimal subtle download icon on EVERY slide card */}
          {hasMedia ? (
            <Tooltip title="دانلود فایل">
              <a
                href={preview.url}
                download={getDownloadName(preview)}
                target="_blank"
                rel="noreferrer"
                aria-label={`دانلود ${displayFileName}`}
                onClick={(event) => event.stopPropagation()}
                className="absolute top-2 left-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white shadow-sm backdrop-blur-sm transition hover:bg-black/70"
              >
                <DownloadOutlined className="text-[12px]" />
              </a>
            </Tooltip>
          ) : null}

          {/* Multi-slide carousel controls */}
          {previews.length > 1 ? (
            <>
              <button
                type="button"
                aria-label="فایل قبلی"
                title="فایل قبلی"
                className="absolute start-1.5 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                onClick={(event) => {
                  event.stopPropagation();
                  movePreview(-1);
                }}
              >
                <RightOutlined className="text-[11px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="فایل بعدی"
                title="فایل بعدی"
                className="absolute end-1.5 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                onClick={(event) => {
                  event.stopPropagation();
                  movePreview(1);
                }}
              >
                <LeftOutlined className="text-[11px]" aria-hidden="true" />
              </button>
              <div className="pointer-events-none absolute bottom-1.5 inset-x-0 z-10 flex items-center justify-center gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur-sm"
                  aria-live="polite"
                >
                  {toPersianNumber(String(previewIndex + 1))} / {toPersianNumber(String(previews.length))}
                </span>
              </div>
            </>
          ) : null}
        </div>

        {/* Clean slim footer outside media */}
        <div
          className="flex min-w-0 items-center justify-between gap-1.5 border-t border-slate-100 bg-white px-2 py-1.5 dark:border-white/[0.07] dark:bg-slate-900/90"
          dir="rtl"
        >
          <span
            className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-700 dark:text-slate-200"
            title={displayFileName}
          >
            {displayFileName}
          </span>

          <div className="flex shrink-0 items-center gap-1">
            {canUploadAny ? (
              <Tooltip title="آپلود فایل">
                <button
                  type="button"
                  aria-label="آپلود فایل"
                  onClick={triggerUpload}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600 transition hover:border-[rgb(var(--brand-400-rgb))] hover:text-[rgb(var(--brand-600-rgb))] dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:text-[rgb(var(--brand-300-rgb))]"
                >
                  <CloudUploadOutlined className="text-[13px]" />
                </button>
              </Tooltip>
            ) : null}

            {canOpenFilesGallery ? (
              <Tooltip title={filesButtonLabel}>
                <button
                  type="button"
                  aria-label={filesButtonLabel}
                  onClick={(event) => {
                    event.stopPropagation();
                    setGalleryOpen(true);
                  }}
                  className="relative flex h-7 items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50 px-1.5 text-slate-600 transition hover:border-[rgb(var(--brand-400-rgb))] hover:text-[rgb(var(--brand-600-rgb))] dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:text-[rgb(var(--brand-300-rgb))]"
                >
                  <FolderOpenOutlined className="text-[13px]" />
                  {previews.length > 0 ? (
                    <span className="text-[10px] font-bold tabular-nums leading-none">
                      {toPersianNumber(String(previews.length))}
                    </span>
                  ) : null}
                </button>
              </Tooltip>
            ) : null}
          </div>
        </div>
      </div>

      {/* Hidden input for direct upload (always prompts for filename) */}
      {canEdit && onImageUpdate && !onUploadClick ? (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          tabIndex={-1}
          aria-hidden="true"
          style={{ display: 'none' }}
          className="hidden"
          onChange={(event) => startDirectUploadPrompt(event.target.files)}
        />
      ) : null}

      <Modal
        title="نام فایل آپلودی"
        open={Boolean(activeUploadFile)}
        onOk={confirmUploadPrompt}
        onCancel={closeUploadPrompt}
        okText={pendingUploadQueue.length > 1 ? 'تایید و بعدی' : 'آپلود'}
        cancelText="انصراف"
        destroyOnHidden
        zIndex={13010}
      >
        <div className="space-y-2.5">
          {pendingUploadQueue.length > 1 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              فایل {toPersianNumber(String(preparedUploadQueue.length + 1))} از {toPersianNumber(String(preparedUploadQueue.length + pendingUploadQueue.length))}
            </div>
          ) : null}
          <Input
            autoFocus
            value={pendingFileName}
            onChange={(event) => setPendingFileName(event.target.value)}
            placeholder="نام فایل را وارد کنید"
            onPressEnter={confirmUploadPrompt}
          />
          {activeUploadExt ? (
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>پسوند:</span>
              <Typography.Text code>.{activeUploadExt}</Typography.Text>
            </div>
          ) : null}
        </div>
      </Modal>

      {canOpenFilesGallery ? (
        <RecordFilesManager
          open={galleryOpen}
          onClose={handleCloseManager}
          moduleId={moduleId}
          recordId={recordId || undefined}
          mainImage={imageUrl || null}
          onMainImageChange={onMainImageChange}
          canEdit={canEdit && canEditFilesManager}
          canUpload={canUploadFilesManager ?? (canEdit && canEditFilesManager)}
          canDelete={canDeleteFilesManager}
          highlightFileId={highlightFileId || undefined}
        />
      ) : null}
    </>
  );
};

export default RecordImageBox;
