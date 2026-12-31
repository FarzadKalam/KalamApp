import InlineMentionInput from './InlineMentionInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Checkbox, Input, Modal } from 'antd';
import {
  AudioOutlined,
  CaretRightOutlined,
  CloseOutlined,
  DeleteOutlined,
  EnterOutlined,
  SendOutlined,
  StopOutlined,
} from '@ant-design/icons';
import type { NoteAttachment } from '../../utils/noteContent';
import AttachmentSourceButton from '../common/AttachmentSourceButton';
import ComposerDropZone from '../common/ComposerDropZone';
import FileManagerPickerModal from '../files/FileManagerPickerModal';
import FileExtensionTile from '../files/FileExtensionTile';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import AiAudioPlayer from '../ai/AiAudioPlayer';
import { getUploadFileSizeError, MAX_UPLOAD_FILE_SIZE_LABEL_FA } from '../../utils/uploadFileWithProgress';
import { toPersianNumber } from '../../utils/persianNumberFormatter';

interface SharedNoteComposerProps {
  header?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  submitText?: string;
  mentionOptions?: Array<{ label: string; value: string }>;
  mentionValues?: string[];
  onMentionChange?: (values: string[]) => void;
  mentionsLoading?: boolean;
  mentionPickerOpen?: boolean;
  onToggleMentionPicker?: () => void;
  allowMentions?: boolean;
  inlineMentions?: boolean;
  attachments?: File[];
  linkedAttachments?: NoteAttachment[];
  onFilesSelected?: (files: File[]) => void;
  onLinkedAttachmentsSelected?: (attachments: NoteAttachment[]) => void;
  onRemoveAttachment?: (fileName: string) => void;
  onRemoveLinkedAttachment?: (url: string) => void;
  allowAttachments?: boolean;
  filePickerModuleId?: string | null;
  filePickerRecordId?: string | null;
  replyActive?: boolean;
  onClearReply?: () => void;
  submitDisabled?: boolean;
  submitLoading?: boolean;
  smsNotificationEnabled?: boolean;
  onSmsNotificationChange?: (value: boolean) => void;
  extraActions?: React.ReactNode;
  enableImagePasteAndDrop?: boolean;
  surfaceVariant?: 'default' | 'omni';
}

type PendingFilePrompt = {
  original: File;
  suggestedName: string;
};

type PendingVoiceClip = {
  file: File;
  url: string;
  durationMs: number;
  levels: number[];
};

const formatFileSize = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
};

const splitFileName = (fileName: string) => {
  const normalized = String(fileName || '').trim();
  const lastDot = normalized.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === normalized.length - 1) {
    return {
      name: normalized || 'file',
      extension: '',
    };
  }
  return {
    name: normalized.slice(0, lastDot),
    extension: normalized.slice(lastDot + 1),
  };
};

const renameFile = (file: File, nextBaseName: string) => {
  const { extension } = splitFileName(file.name);
  const cleanedBase = String(nextBaseName || '').trim() || splitFileName(file.name).name || 'file';
  const nextName = extension ? `${cleanedBase}.${extension}` : cleanedBase;
  return new File([file], nextName, {
    type: file.type,
    lastModified: file.lastModified,
  });
};

const isAudioFileLike = (file?: File | null, name?: string | null, mimeType?: string | null) => {
  const f = file as (File & { fileType?: string; file_type?: string }) | null | undefined;
  const declared = String(f?.fileType || f?.file_type || '').toLowerCase();
  if (declared === 'voice' || declared === 'audio') return true;
  const mime = String(mimeType || file?.type || '').toLowerCase();
  if (mime.startsWith('audio/')) return true;
  const normalized = String(name || file?.name || '').toLowerCase();
  return /^(voice|audio|صوت)/i.test(normalized) || /\.(webm|m4a|mp3|ogg|wav|aac|opus)$/i.test(normalized);
};

const isImageFileCheck = (file?: File | null, name?: string | null, mimeType?: string | null) => {
  const mime = String(mimeType || file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif|heic|heif)$/i.test(String(name || file?.name || ''));
};

const formatDuration = (valueMs: number) => {
  const totalSeconds = Math.max(0, Math.floor((Number(valueMs) || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${toPersianNumber(String(minutes))}:${toPersianNumber(String(seconds).padStart(2, '0'))}`;
};

const AudioChipInlinePlay: React.FC<{
  file?: File;
  url?: string;
  label: string;
  meta?: string;
  onRemove: () => void;
}> = ({ file, url, label, meta, onRemove }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (url || !file) return undefined;
    const created = URL.createObjectURL(file);
    setObjectUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file, url]);

  const resolvedUrl = url || objectUrl || '';

  const togglePlay = async (event: React.MouseEvent) => {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !resolvedUrl) return;
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch {
      setPlaying(false);
    }
  };

  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[rgba(var(--brand-300-rgb),0.7)] bg-[rgba(var(--brand-50-rgb),0.85)] py-0.5 pl-1.5 pr-1 text-[11px] font-medium text-slate-800 dark:border-[rgba(var(--brand-400-rgb),0.35)] dark:bg-[rgba(var(--brand-500-rgb),0.18)] dark:text-slate-100">
      {resolvedUrl ? (
        <audio
          ref={audioRef}
          src={resolvedUrl}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      ) : null}
      <button
        type="button"
        disabled={!resolvedUrl}
        onClick={(e) => void togglePlay(e)}
        aria-label={playing ? 'توقف صوت ضبط شده' : 'پخش صوت ضبط شده'}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--brand-600-rgb))] text-white transition hover:bg-[rgb(var(--brand-700-rgb))] disabled:opacity-45"
      >
        {playing ? (
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-2.5 w-2.5" aria-hidden="true">
            <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
            <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-2.5 w-2.5 translate-x-[0.5px]" aria-hidden="true">
            <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14Z" />
          </svg>
        )}
      </button>
      <span className="truncate font-semibold">{label}</span>
      {meta ? <span className="shrink-0 text-[10px] tabular-nums text-slate-500 dark:text-slate-300">{meta}</span> : null}
      <button
        type="button"
        aria-label={`حذف ${label}`}
        onClick={onRemove}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-black/10 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-white/15"
      >
        <CloseOutlined className="text-[9px]" />
      </button>
    </span>
  );
};

const ImageChipThumb: React.FC<{ file?: File; url?: string; alt: string }> = ({ file, url, alt }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    if (url || !file) return undefined;
    const created = URL.createObjectURL(file);
    setObjectUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file, url]);
  const src = url || objectUrl || '';
  if (!src) return null;
  return <img src={src} alt={alt} className="h-5 w-5 shrink-0 rounded-md object-cover" />;
};

const SharedNoteComposer: React.FC<SharedNoteComposerProps> = ({
  header,
  value,
  onChange,
  onSubmit,
  placeholder = 'یادداشت جدید...',
  submitText = 'ارسال',
  mentionValues = [],
  onMentionChange = () => undefined,
  mentionPickerOpen = false,
  onToggleMentionPicker = () => undefined,
  allowMentions = true,
  inlineMentions = false,
  mentionOptions = [],
  attachments = [],
  linkedAttachments = [],
  onFilesSelected = () => undefined,
  onLinkedAttachmentsSelected = () => undefined,
  onRemoveAttachment = () => undefined,
  onRemoveLinkedAttachment = () => undefined,
  allowAttachments = true,
  filePickerModuleId = null,
  filePickerRecordId = null,
  replyActive = false,
  onClearReply,
  submitDisabled = false,
  submitLoading = false,
  smsNotificationEnabled = false,
  onSmsNotificationChange,
  extraActions,
  enableImagePasteAndDrop = true,
  surfaceVariant = 'default',
}) => {
  const { message } = App.useApp();
  const lastExternalValueRef = useRef(value);
  const [pendingPrompts, setPendingPrompts] = useState<PendingFilePrompt[]>([]);
  const [preparedFiles, setPreparedFiles] = useState<File[]>([]);
  const [pendingFileName, setPendingFileName] = useState('');
  const [draftValue, setDraftValue] = useState(value);
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingError, setRecordingError] = useState('');
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [recordingLevels, setRecordingLevels] = useState<number[]>(() => Array.from({ length: 20 }, () => 0.16));
  const [pendingVoiceClip, setPendingVoiceClip] = useState<PendingVoiceClip | null>(null);
  const isOmniSurface = surfaceVariant === 'omni';
  const shellClassName = isOmniSurface
    ? 'border-t border-slate-200/55 bg-[rgba(248,250,252,0.78)] px-3 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur-xl dark:border-white/[0.06] dark:!bg-[rgba(21,23,26,0.96)]'
    : 'border-t border-slate-200/45 bg-white/82 px-2.5 py-2 dark:border-white/[0.07] dark:bg-[#1a1518]/95';
  const panelClassName = isOmniSurface
    ? 'rounded-2xl bg-white/95 p-2.5 shadow-[0_16px_38px_rgba(15,23,42,0.10)] dark:!bg-[rgba(28,33,40,0.96)] dark:shadow-[0_16px_38px_rgba(0,0,0,0.30)]'
    : 'rounded-[0.95rem] border border-slate-200/60 bg-white/90 p-2 shadow-[0_4px_14px_rgba(15,23,42,0.045)] dark:border-white/[0.09] dark:bg-white/[0.035] dark:shadow-[0_4px_14px_rgba(0,0,0,0.18)]';
  const inputClassName = isOmniSurface
    ? '!border-0 !bg-transparent !px-1 !text-[13px] !leading-6 !shadow-none placeholder:!text-slate-400 dark:placeholder:!text-slate-500'
    : '!border-0 !bg-transparent !text-[12px] !leading-5 !shadow-none';
  const controlRailClassName = isOmniSurface
    ? 'mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-50/82 px-1.5 py-1 dark:!bg-[rgba(8,13,20,0.42)]'
    : 'mt-2 flex items-center justify-between gap-2';
  const iconButtonClassName = isOmniSurface
    ? '!h-8 !w-8 !min-w-8 !rounded-full !text-slate-600 hover:!bg-white hover:!text-slate-900 dark:!text-slate-300 dark:hover:!bg-white/[0.08] dark:hover:!text-white'
    : undefined;
  const submitButtonClassName = isOmniSurface
    ? '!h-8 !min-w-8 !rounded-full !px-3 shadow-[0_8px_18px_rgba(var(--brand-700-rgb),0.18)]'
    : 'shrink-0';
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number>(0);
  const recordingTimerRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const recordingAnimationFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (value === lastExternalValueRef.current) return;
    lastExternalValueRef.current = value;
    setDraftValue(value);
  }, [value]);

  useEffect(() => () => {
    mediaRecorderRef.current?.stop();
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (recordingTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(recordingTimerRef.current);
    }
    if (recordingAnimationFrameRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(recordingAnimationFrameRef.current);
    }
    audioSourceRef.current?.disconnect();
    analyserRef.current?.disconnect();
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
    }
    if (pendingVoiceClip?.url) {
      URL.revokeObjectURL(pendingVoiceClip.url);
    }
  }, [pendingVoiceClip]);

  const attachmentLabel = useMemo(() => [
    ...attachments.map((file) => {
      const isAudio = isAudioFileLike(file, file.name, file.type);
      const isImage = !isAudio && isImageFileCheck(file, file.name, file.type);
      return {
        key: `upload:${file.name}`,
        kind: 'upload' as const,
        name: isAudio ? 'صوت ضبط شده' : file.name,
        rawName: file.name,
        meta: formatFileSize(file.size),
        removeKey: file.name,
        file,
        url: undefined as string | undefined,
        mimeType: file.type,
        isAudio,
        isImage,
      };
    }),
    ...linkedAttachments.map((attachment) => {
      const isAudio = isAudioFileLike(null, attachment.name, attachment.mimeType);
      const isImage = !isAudio && isImageFileCheck(null, attachment.name, attachment.mimeType);
      return {
        key: `linked:${attachment.url}`,
        kind: 'linked' as const,
        name: isAudio ? (attachment.name || 'صوت ضبط شده') : (attachment.name || 'فایل'),
        rawName: attachment.name || 'فایل',
        meta: 'فایل موجود',
        removeKey: attachment.url,
        file: undefined as File | undefined,
        url: attachment.url,
        mimeType: attachment.mimeType || undefined,
        isAudio,
        isImage,
      };
    }),
  ], [attachments, linkedAttachments]);

  const activePrompt = pendingPrompts[0] || null;
  const activePromptExtension = activePrompt ? splitFileName(activePrompt.original.name).extension : '';

  const handleFilesPicked = (files: File[]) => {
    if (!files.length) return;
    const acceptedFiles = files.filter((file) => !getUploadFileSizeError(file));
    const rejectedCount = files.length - acceptedFiles.length;
    if (rejectedCount > 0) {
      message.error(
        rejectedCount === 1
          ? `حجم فایل باید حداکثر ${MAX_UPLOAD_FILE_SIZE_LABEL_FA} باشد.`
          : `${rejectedCount.toLocaleString('fa-IR')} فایل بزرگ‌تر از ${MAX_UPLOAD_FILE_SIZE_LABEL_FA} انتخاب شده و افزوده نشد.`,
      );
    }
    if (!acceptedFiles.length) return;
    setPreparedFiles([]);
    const prompts = acceptedFiles.map((file) => ({
      original: file,
      suggestedName: splitFileName(file.name).name || 'file',
    }));
    setPendingPrompts(prompts);
    setPendingFileName(prompts[0]?.suggestedName || '');
  };

  const collectFilesFromDataTransfer = (dataTransfer: DataTransfer | null | undefined) => {
    if (!dataTransfer) return [] as File[];
    return Array.from(dataTransfer.files || []).filter((file) => file instanceof File && file.size >= 0);
  };

  const closePrompt = () => {
    setPendingPrompts([]);
    setPreparedFiles([]);
    setPendingFileName('');
  };

  const moveToNextPrompt = (nextPreparedFiles: File[], remainingPrompts: PendingFilePrompt[]) => {
    if (remainingPrompts.length === 0) {
      if (nextPreparedFiles.length > 0) {
        onFilesSelected(nextPreparedFiles);
      }
      closePrompt();
      return;
    }
    setPreparedFiles(nextPreparedFiles);
    setPendingPrompts(remainingPrompts);
    setPendingFileName(remainingPrompts[0]?.suggestedName || '');
  };

  const confirmPrompt = () => {
    if (!activePrompt) return;
    const renamedFile = renameFile(activePrompt.original, pendingFileName);
    const nextPreparedFiles = [...preparedFiles, renamedFile];
    moveToNextPrompt(nextPreparedFiles, pendingPrompts.slice(1));
  };

  const skipPrompt = () => {
    if (!activePrompt) return;
    const nextPreparedFiles = [...preparedFiles, activePrompt.original];
    moveToNextPrompt(nextPreparedFiles, pendingPrompts.slice(1));
  };

  const resetRecordingMonitoring = () => {
    if (recordingTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (recordingAnimationFrameRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(recordingAnimationFrameRef.current);
      recordingAnimationFrameRef.current = null;
    }
    audioSourceRef.current?.disconnect();
    audioSourceRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
  };

  const clearPendingVoiceClip = () => {
    setPendingVoiceClip((prev) => {
      if (prev?.url) {
        URL.revokeObjectURL(prev.url);
      }
      return null;
    });
  };

  const stopAudioRecording = () => {
    try {
      mediaRecorderRef.current?.stop();
    } catch {
      // noop
    }
  };

  const startAudioRecording = async () => {
    if (recordingAudio) {
      stopAudioRecording();
      return;
    }
    if (typeof window === 'undefined' || !navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecordingError('ضبط صدا در این مرورگر پشتیبانی نمی‌شود.');
      return;
    }

    try {
      setRecordingError('');
      clearPendingVoiceClip();
      setRecordingDurationMs(0);
      setRecordingLevels(Array.from({ length: 20 }, () => 0.16));
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recordingChunksRef.current = chunks;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      recorder.onerror = () => {
        setRecordingError('ضبط صدا ناموفق بود.');
      };
      recorder.onstop = () => {
        setRecordingAudio(false);
        resetRecordingMonitoring();
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        mediaRecorderRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const extension = String((recorder.mimeType || 'audio/webm').split('/')[1] || 'webm').split(';')[0] || 'webm';
          const file = new File([blob], `voice-${Date.now()}.${extension}`, {
            type: recorder.mimeType || 'audio/webm',
            lastModified: Date.now(),
          });
          const nextUrl = URL.createObjectURL(blob);
          setPendingVoiceClip({
            file,
            url: nextUrl,
            durationMs: Math.max(0, Date.now() - recordingStartedAtRef.current),
            levels: recordingLevels.slice(),
          });
        }
        recordingChunksRef.current = [];
        setRecordingDurationMs(0);
      };

      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextCtor) {
        const context = new AudioContextCtor();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.75;
        source.connect(analyser);
        audioContextRef.current = context;
        audioSourceRef.current = source;
        analyserRef.current = analyser;

        const timeData = new Uint8Array(analyser.frequencyBinCount);
        const updateLevels = () => {
          if (!analyserRef.current) return;
          analyserRef.current.getByteTimeDomainData(timeData);
          let sum = 0;
          for (let index = 0; index < timeData.length; index += 1) {
            const centered = (timeData[index] - 128) / 128;
            sum += centered * centered;
          }
          const rms = Math.sqrt(sum / timeData.length);
          const normalizedLevel = Math.min(1, Math.max(0.08, rms * 3.8));
          setRecordingLevels((prev) => [...prev.slice(1), normalizedLevel]);
          recordingAnimationFrameRef.current = window.requestAnimationFrame(updateLevels);
        };
        recordingAnimationFrameRef.current = window.requestAnimationFrame(updateLevels);
      }

      recorder.start();
      recordingStartedAtRef.current = Date.now();
      if (typeof window !== 'undefined') {
        recordingTimerRef.current = window.setInterval(() => {
          setRecordingDurationMs(Date.now() - recordingStartedAtRef.current);
        }, 200);
      }
      setRecordingAudio(true);
    } catch (error) {
      console.warn('Could not start voice recording', error);
      setRecordingError('دسترسی میکروفون یا ضبط صدا در دسترس نیست.');
      resetRecordingMonitoring();
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
      mediaRecorderRef.current = null;
      setRecordingAudio(false);
    }
  };

  const attachPendingVoiceClip = () => {
    if (!pendingVoiceClip) return;
    const voiceFile = pendingVoiceClip.file as File & { fileType?: string; file_type?: string };
    voiceFile.fileType = 'voice';
    voiceFile.file_type = 'voice';
    onFilesSelected([voiceFile]);
    clearPendingVoiceClip();
  };

  return (
    <>
      <div className={shellClassName}>
        {header ? <div className="mb-1.5">{header}</div> : null}

        <ComposerDropZone className={panelClassName} disabled={!enableImagePasteAndDrop || !allowAttachments} onFiles={handleFilesPicked}>
          {inlineMentions ? <InlineMentionInput
            options={mentionOptions}
            selected={mentionValues}
            onSelectValues={onMentionChange}
            placeholder={placeholder}
            value={draftValue}
            disabled={submitDisabled && submitLoading}
            onSubmit={submitDisabled ? undefined : onSubmit}
            onChange={next => { setDraftValue(next); onChange(next); }}
            onPaste={event => {
              if (!enableImagePasteAndDrop || !allowAttachments) return;
              const files = collectFilesFromDataTransfer(event.clipboardData);
              if (!files.length) return;
              event.preventDefault();
              handleFilesPicked(files);
            }}
            className={inputClassName}
          /> : <Input.TextArea
            placeholder={placeholder}
            value={draftValue}
            onChange={(event) => {
              const nextValue = event.target.value;
              setDraftValue(nextValue);
              onChange(nextValue);
            }}
            onPaste={(event) => {
              if (!enableImagePasteAndDrop || !allowAttachments) return;
              const files = collectFilesFromDataTransfer(event.clipboardData);
              if (!files.length) return;
              event.preventDefault();
              handleFilesPicked(files);
            }}
            autoSize={{ minRows: 1, maxRows: 12 }}
            className={inputClassName}
          />}

          {allowMentions && !inlineMentions && mentionPickerOpen ? (
            <div className="mt-2">
              <AdaptiveIdentityPicker
                mode="multiple"
                scopes={['user', 'role']}
                allowClear
                placeholder="منشن عضو یا تیم"
                value={mentionValues}
                onChange={(nextValues) => onMentionChange(Array.isArray(nextValues) ? nextValues : [])}
                className="w-full"
                overlayZIndexBase={2400}
                pickerTitle="منشن عضو یا تیم"
                sheetSubtitle="اعضا یا تیم‌هایی را که باید از این یادداشت مطلع شوند انتخاب کنید."
                popupMatchSelectWidth={false}
                placement="topRight"
              />
            </div>
          ) : null}

          {attachmentLabel.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attachmentLabel.map((item) => {
                const handleRemove = () => {
                  if (item.kind === 'linked') onRemoveLinkedAttachment(item.removeKey);
                  else onRemoveAttachment(item.removeKey);
                };
                if (item.isAudio) {
                  return (
                    <AudioChipInlinePlay
                      key={item.key}
                      file={item.file}
                      url={item.url}
                      label={item.name}
                      meta={item.meta}
                      onRemove={handleRemove}
                    />
                  );
                }
                return (
                  <span
                    key={item.key}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50 py-0.5 pl-1.5 pr-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-100"
                  >
                    {item.isImage ? (
                      <ImageChipThumb file={item.file} url={item.url} alt={item.rawName} />
                    ) : (
                      <span className="h-5 w-5 shrink-0 overflow-hidden rounded-md">
                        <FileExtensionTile fileName={item.rawName} url={item.url || ''} mimeType={item.mimeType || null} compact />
                      </span>
                    )}
                    <span className="max-w-[160px] truncate">{item.name}</span>
                    {item.meta ? <span className="shrink-0 text-[10px] text-slate-400 dark:text-slate-400">{item.meta}</span> : null}
                    <button
                      type="button"
                      aria-label={`حذف ${item.rawName}`}
                      onClick={handleRemove}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-black/10 hover:text-slate-700 dark:hover:bg-white/15 dark:hover:text-white"
                    >
                      <CloseOutlined className="text-[9px]" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}

          {replyActive ? (
            <div className="mt-2 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              <EnterOutlined />
              <span>پاسخ به یادداشت انتخاب شده</span>
              <Button type="text" size="small" icon={<CloseOutlined />} onClick={onClearReply} />
            </div>
          ) : null}

          {recordingAudio ? (
            <div className="mt-2 flex items-center gap-2.5 rounded-2xl border border-rose-200/90 bg-rose-50/95 px-3 py-2 dark:border-rose-900/60 dark:bg-rose-950/40" dir="rtl">
              <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-200">
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span className="tabular-nums" dir="ltr">{formatDuration(recordingDurationMs)}</span>
              </div>
              <div className="flex h-7 min-w-0 flex-1 items-center gap-[3px] overflow-hidden rounded-lg bg-white/70 px-2 dark:bg-black/25" dir="ltr" aria-hidden="true">
                {recordingLevels.map((level, index) => (
                  <span
                    key={`recording-level-${index}`}
                    className="flex-1 rounded-full bg-rose-500/85 transition-[height] duration-100 dark:bg-rose-400/90"
                    style={{ height: `${Math.max(18, Math.round(level * 94))}%` }}
                  />
                ))}
              </div>
              <Button
                type="primary"
                danger
                shape="circle"
                size="middle"
                icon={<StopOutlined />}
                aria-label="پایان ضبط صدا"
                onClick={stopAudioRecording}
                className="shrink-0"
              />
            </div>
          ) : null}

          {!recordingAudio && pendingVoiceClip ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-2 dark:border-white/[0.10] dark:bg-white/[0.04]" dir="rtl">
              <div className="min-w-0 flex-1">
                <AiAudioPlayer
                  src={pendingVoiceClip.url}
                  title="صوت ضبط شده"
                  downloadName={pendingVoiceClip.file.name}
                  waveform={pendingVoiceClip.levels}
                  durationHintSec={pendingVoiceClip.durationMs / 1000}
                  compact
                />
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="small"
                  danger
                  type="text"
                  icon={<DeleteOutlined />}
                  aria-label="حذف صوت ضبط شده"
                  onClick={clearPendingVoiceClip}
                />
                <Button
                  type="primary"
                  size="small"
                  icon={<CaretRightOutlined />}
                  onClick={attachPendingVoiceClip}
                >
                  افزودن
                </Button>
              </div>
            </div>
          ) : null}

          {recordingError ? (
            <div className="mt-2 text-[11px] text-rose-600 dark:text-rose-300">
              {recordingError}
            </div>
          ) : null}

          <div className={controlRailClassName}>
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {allowMentions && !inlineMentions ? (
                <Button
                  type={mentionPickerOpen || mentionValues.length > 0 ? 'primary' : 'text'}
                  size="small"
                  shape={isOmniSurface ? 'circle' : undefined}
                  icon={<span className="text-sm font-bold leading-none">@</span>}
                  onClick={onToggleMentionPicker}
                  aria-label="منشن عضو یا نقش"
                  title="منشن عضو یا نقش"
                  className={iconButtonClassName}
                />
              ) : null}
              {allowAttachments ? (
                <AttachmentSourceButton active={attachmentLabel.length > 0} round={isOmniSurface} className={iconButtonClassName} onFilesSelected={handleFilesPicked} onChooseExisting={() => setFilePickerOpen(true)} />
              ) : null}
              {allowAttachments ? (
                <Button
                  type={recordingAudio ? 'primary' : 'text'}
                  danger={recordingAudio}
                  size="small"
                  shape={isOmniSurface ? 'circle' : undefined}
                  icon={<AudioOutlined />}
                  onClick={() => void startAudioRecording()}
                  aria-label="ضبط صدا"
                  title="ضبط صدا"
                  className={iconButtonClassName}
                />
              ) : null}
              {extraActions}
              {onSmsNotificationChange ? (
                <Checkbox
                  checked={smsNotificationEnabled}
                  onChange={(event) => onSmsNotificationChange(event.target.checked)}
                  className="mr-2 whitespace-nowrap text-[11px]"
                >
                  اطلاع‌رسانی پیامکی
                </Checkbox>
              ) : null}
            </div>

            <Button
              type="primary"
              icon={<SendOutlined />}
              onClick={() => {
                if (submitLoading || submitDisabled) return;
                onSubmit();
              }}
              loading={submitLoading}
              disabled={submitDisabled || submitLoading}
              size="small"
              className={submitButtonClassName}
              aria-label="ارسال پیام"
              title="ارسال پیام"
            >
              {submitText}
            </Button>
          </div>
        </ComposerDropZone>
      </div>

      <Modal
        title="نام فایل پیوست"
        open={Boolean(activePrompt)}
        onOk={confirmPrompt}
        onCancel={closePrompt}
        okText={pendingPrompts.length > 1 ? 'تایید و بعدی' : 'تایید'}
        cancelText="انصراف"
        destroyOnHidden
      >
        <div className="space-y-3">
          <div className="text-xs text-gray-500">
            {pendingPrompts.length > 1
              ? `فایل ${preparedFiles.length + 1} از ${pendingPrompts.length + preparedFiles.length}`
              : 'نام نمایش فایل را مشخص کنید'}
          </div>
          <Input
            autoFocus
            value={pendingFileName}
            onChange={(event) => setPendingFileName(event.target.value)}
            placeholder="نام فایل را وارد کنید"
            onPressEnter={confirmPrompt}
          />
          {activePromptExtension ? (
            <div className="text-xs text-gray-500">پسوند فایل: .{activePromptExtension}</div>
          ) : null}
          <div className="flex justify-end">
            <Button type="link" size="small" onClick={skipPrompt}>
              استفاده از نام فعلی
            </Button>
          </div>
        </div>
      </Modal>

      <FileManagerPickerModal
        open={filePickerOpen}
        onClose={() => setFilePickerOpen(false)}
        moduleId={filePickerModuleId}
        recordId={filePickerRecordId}
        multiple
        onSelect={(selectedAttachments) => onLinkedAttachmentsSelected(selectedAttachments)}
        onUploadFiles={handleFilesPicked}
      />
    </>
  );
};

export default SharedNoteComposer;
