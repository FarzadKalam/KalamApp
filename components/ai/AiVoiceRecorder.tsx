import React, { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiComposerSlots } from './AiComposerSlots';
import { App, Button, Input, Tooltip } from 'antd';
import type { ButtonProps } from 'antd';
import { ArrowDownOutlined, AudioOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, ReloadOutlined, SendOutlined, StopOutlined } from '@ant-design/icons';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { toPersianNumber } from '../../utils/persianNumberFormatter';
import AiAudioPlayer from './AiAudioPlayer';
import { startLivePersianTranscription } from '../../utils/livePersianTranscription';
import { nativeAlerts, requestCallAudio } from '../../utils/nativeAlertActions';

type RecordedVoice = {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  filename: string;
  previewUrl?: string;
  transcript?: string;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: any) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type AiVoiceRecorderProps = {
  disabled?: boolean;
  loading?: boolean;
  size?: ButtonProps['size'];
  className?: string;
  buttonType?: ButtonProps['type'];
  onSend: (voice: RecordedVoice) => void | Promise<void>;
  onTranscribe?: (voice: RecordedVoice, signal?: AbortSignal) => Promise<string>;
  onMoveTranscriptToComposer?: (transcript: string) => void;
  livePersian?: boolean;
  fieldPanel?: HTMLDivElement | null;
};

const formatSeconds = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${toPersianNumber(String(minutes))}:${toPersianNumber(seconds.toString().padStart(2, '0'))}`;
};

const WAVE_BAR_COUNT = 24;
const IDLE_WAVE_LEVELS = Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => 0.18 + Math.abs(Math.sin(idx * 0.6)) * 0.18);

const AiVoiceRecorder: React.FC<AiVoiceRecorderProps> = ({
  disabled = false,
  loading = false,
  size,
  className,
  buttonType,
  onSend,
  onTranscribe,
  onMoveTranscriptToComposer,
  livePersian = true,
  fieldPanel,
}) => {
  const slots = useContext(AiComposerSlots);
  const isFieldRecorder = fieldPanel !== undefined;
  const renderTransient = (node: React.ReactNode) => {
    if (fieldPanel) return <><span className="w-6 shrink-0" aria-hidden="true" />{createPortal(node, fieldPanel)}</>;
    return slots.transient ? createPortal(node, slots.transient) : node;
  };
  const { message } = App.useApp();
  const liveRecognition = useRef<ReturnType<typeof startLivePersianTranscription> | null>(null);
  const liveEdit = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const recordedUrlRef = useRef<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const levelsRef = useRef<number[]>(IDLE_WAVE_LEVELS);
  const cancelledRef = useRef(false);
  const generationRef = useRef(0);
  const transcriptRequest = useRef<AbortController | null>(null);
  const startingRef = useRef(false);
  const latestLiveText = useRef('');

  const [recording, setRecording] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [waveLevels, setWaveLevels] = useState<number[]>(IDLE_WAVE_LEVELS);
  const [recorded, setRecorded] = useState<RecordedVoice | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedWaveform, setRecordedWaveform] = useState<number[]>([]);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [editedLiveTranscript, setEditedLiveTranscript] = useState<string | null>(null);
  const [editableTranscript, setEditableTranscript] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptionError, setTranscriptionError] = useState('');

  const requestTranscript = async (
    voice: RecordedVoice,
    initial: string,
    generation: number,
    liveResult?: Promise<string>,
    finishedBrowserText = '',
  ) => {
    transcriptRequest.current?.abort();
    const controller = new AbortController();
    transcriptRequest.current = controller;
    const isCurrent = () => generationRef.current === generation && !controller.signal.aborted;
    setTranscribing(true);
    setTranscriptionError('');
    try {
      const liveText = (await liveResult) || finishedBrowserText;
      if (!isCurrent()) return;
      const transcript = liveText || (onTranscribe ? await onTranscribe(voice, controller.signal) : '');
      if (!isCurrent()) return;
      if (!transcript.trim()) throw new Error('گفتار قابل تشخیصی پیدا نشد.');
      setEditableTranscript(current => current === initial ? transcript.trim() : current);
    } catch (error) {
      if (isCurrent()) setTranscriptionError(toFaErrorMessage(error, 'تبدیل انجام نشد. ضبط برای تلاش دوباره آماده است.'));
    } finally {
      if (isCurrent()) setTranscribing(false);
      if (transcriptRequest.current === controller) transcriptRequest.current = null;
    }
  };

  const stopMonitoring = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    sourceNodeRef.current?.disconnect();
    sourceNodeRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
  };

  const cleanupStream = () => {
    stopMonitoring();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const stopSpeechRecognition = () => {
    const speech = speechRef.current;
    speechRef.current = null;
    try { speech?.stop(); } catch { /* already stopped */ }
  };

  useEffect(() => () => {
    generationRef.current += 1;
    transcriptRequest.current?.abort();
    clearTimer();
    if (recorderRef.current) recorderRef.current.onstop = null;
    liveRecognition.current?.cancel();
    stopSpeechRecognition();
    cleanupStream();
    if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
  }, []);

  const startRecording = async () => {
    if (disabled || loading || recording || startingRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      message.warning('مرورگر شما از ضبط فایل صوتی پشتیبانی نمی‌کند.');
      return;
    }
    const generation = ++generationRef.current;
    startingRef.current = true;
    cancelledRef.current = false;
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextCtor) {
      try {
        const context: AudioContext = new AudioContextCtor();
        audioContextRef.current = context;
        // Start resuming within the user gesture, before WebView opens the permission prompt.
        if (context.state === 'suspended') void context.resume().catch(() => undefined);
      } catch { /* Recording can continue without a waveform. */ }
    }
    try {
      if (nativeAlerts()?.microphone) {
        await requestCallAudio();
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (generationRef.current !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const preferredMimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferredMimeType ? { mimeType: preferredMimeType } : undefined);
      const mimeType = recorder.mimeType || preferredMimeType || 'audio/webm';
      recorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      levelsRef.current = IDLE_WAVE_LEVELS.slice();
      setWaveLevels(IDLE_WAVE_LEVELS.slice());
      setRecordedWaveform([]);
      setRecorded(null);
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
      setRecordedUrl(null);
      setDurationMs(0);
      setLiveTranscript('');
      latestLiveText.current = '';
      setEditableTranscript('');
      setTranscribing(false);
      setTranscriptionError('');

      if (audioContextRef.current) {
        try {
          const context = audioContextRef.current;
          if (context.state === 'suspended') void context.resume().catch(() => undefined);
          const source = context.createMediaStreamSource(stream);
          const analyser = context.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          audioContextRef.current = context;
          sourceNodeRef.current = source;
          analyserRef.current = analyser;
          const timeData = new Uint8Array(analyser.frequencyBinCount);
          let lastSampleAt = 0;
          const sample = (now: number) => {
            if (!analyserRef.current || generationRef.current !== generation) return;
            if (now - lastSampleAt >= 85) {
              lastSampleAt = now;
              analyserRef.current.getByteTimeDomainData(timeData);
              let sum = 0;
              for (let i = 0; i < timeData.length; i += 1) {
                const centered = (timeData[i] - 128) / 128;
                sum += centered * centered;
              }
              const rms = Math.sqrt(sum / timeData.length);
              const normalized = Math.min(1, Math.max(0.16, rms * 4.2));
              // Append on the right in LTR container so waveform moves naturally as recording progresses.
              const next = [...levelsRef.current.slice(1), normalized];
              levelsRef.current = next;
              setWaveLevels(next);
            }
            rafRef.current = window.requestAnimationFrame(sample);
          };
          rafRef.current = window.requestAnimationFrame(sample);
        } catch {
          // Graceful fallback to CSS animated bars.
        }
      }

      const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      let completedSegments = '';
      let finalSegment = '';
      let hasInterim = false;
      let speechFailed = false;
      liveEdit.current = null;
      setEditedLiveTranscript(null);
      recorder.start(500);
      const startBrowserSpeech = () => {
        if (!SpeechRecognitionCtor || recorder.state !== 'recording' || generationRef.current !== generation) return;
        const speech = new SpeechRecognitionCtor() as SpeechRecognitionLike;
        speech.lang = 'fa-IR';
        speech.continuous = true;
        speech.interimResults = true;
        speech.onresult = (event) => {
          if (generationRef.current !== generation) return;
          finalSegment = '';
          let interim = '';
          for (let index = 0; index < event.results.length; index += 1) {
            const transcript = event.results[index][0]?.transcript || '';
            if (event.results[index].isFinal) finalSegment += `${transcript} `;
            else interim += `${transcript} `;
          }
          hasInterim = Boolean(interim.trim());
          setLiveTranscript(`${completedSegments} ${finalSegment} ${interim}`.trim());
        };
        speech.onerror = (event) => {
          if (generationRef.current !== generation || ['no-speech', 'aborted'].includes(event.error || '')) return;
          speechFailed = true;
        };
        speech.onend = () => {
          if (generationRef.current !== generation) return;
          if (speechRef.current === speech && recorder.state === 'recording' && !speechFailed) {
            completedSegments = `${completedSegments} ${finalSegment}`.trim();
            finalSegment = '';
            try { speech.start(); } catch { speechFailed = true; }
          }
        };
        speechRef.current = speech;
        try { speech.start(); } catch { speechRef.current = null; speechFailed = true; }
      };
      if (livePersian && audioContextRef.current && sourceNodeRef.current) {
        liveRecognition.current = startLivePersianTranscription(audioContextRef.current, sourceNodeRef.current, {
          surface: isFieldRecorder ? 'long_text' : undefined,
          onUpdate: ({ transcript }) => {
            if (generationRef.current === generation) {
              latestLiveText.current = transcript;
              setLiveTranscript(transcript);
            }
          },
          onUnavailable: startBrowserSpeech,
        });
      } else if (livePersian) {
        startBrowserSpeech();
      }
      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (generationRef.current !== generation) return;
        clearTimer();
        stopSpeechRecognition();
        const finalDuration = Date.now() - startedAtRef.current;
        const snapshotLevels = levelsRef.current.slice();
        const blob = new Blob(chunksRef.current, { type: mimeType });
        setRecording(false);
        const live = liveRecognition.current;
        const edited = liveEdit.current;
        if (cancelledRef.current) {
          live?.cancel();
          liveRecognition.current = null;
          cleanupStream();
          cancelledRef.current = false;
          setDurationMs(0);
          setLiveTranscript('');
          return;
        }
        const releaseCapture = () => {
          if (liveRecognition.current === live) {
            liveRecognition.current = null;
            cleanupStream();
          }
        };
        const tinyFinal = live?.finish(isFieldRecorder ? 6500 : undefined, releaseCapture);
        if (tinyFinal) void tinyFinal.finally(releaseCapture);
        else cleanupStream();
        if (blob.size > 0) {
          const previewUrl = URL.createObjectURL(blob);
          const finalTranscript = !speechFailed && !hasInterim ? `${completedSegments} ${finalSegment}`.trim() : '';
          const voice = {
            blob,
            mimeType,
            durationMs: finalDuration,
            filename: `صوت-ضبط-شده-${Date.now()}.${mimeType.includes('mp4') ? 'm4a' : 'webm'}`,
            previewUrl,
            transcript: finalTranscript || undefined,
          };
          setRecordedWaveform(snapshotLevels);
          const initial = edited ?? (finalTranscript || latestLiveText.current);
          setEditableTranscript(initial);
          setRecorded(voice);
          recordedUrlRef.current = previewUrl;
          setRecordedUrl(previewUrl);
          if (edited === null && (tinyFinal || (!finalTranscript && onTranscribe))) {
            void requestTranscript(voice, initial, generation, tinyFinal, finalTranscript);
          }
        } else {
          message.error('صدایی از میکروفون دریافت نشد. دسترسی میکروفون و ورودی صدا را بررسی کنید.');
        }
      };
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setDurationMs(Date.now() - startedAtRef.current);
      }, 200);
    } catch (error: any) {
      cleanupStream();
      setRecording(false);
      message.error(toFaErrorMessage(error, 'اجازه دسترسی به میکروفون داده نشد.'));
    } finally { startingRef.current = false; }
  };

  const stopRecording = () => {
    if (!recording) return;
    cancelledRef.current = false;
    recorderRef.current?.stop();
  };

  const cancelRecording = () => {
    if (!recording) return;
    cancelledRef.current = true;
    recorderRef.current?.stop();
  };

  const discard = () => {
    generationRef.current += 1;
    transcriptRequest.current?.abort();
    liveRecognition.current?.cancel();
    liveRecognition.current = null;
    cleanupStream();
    stopSpeechRecognition();
    setRecorded(null);
    if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
    recordedUrlRef.current = null;
    setRecordedUrl(null);
    setRecordedWaveform([]);
    setDurationMs(0);
    setLiveTranscript('');
    setEditableTranscript('');
    setTranscribing(false);
    setTranscriptionError('');
  };

  const send = async () => {
    if (!recorded || loading || transcribing) return;
    const finalTranscript = editableTranscript.trim() || undefined;
    if (isFieldRecorder && (!finalTranscript || disabled)) return;
    const queuedPreviewUrl = isFieldRecorder ? undefined : URL.createObjectURL(recorded.blob);
    await onSend({ ...recorded, transcript: finalTranscript, previewUrl: queuedPreviewUrl });
    discard();
  };

  const moveToComposer = () => {
    const text = editableTranscript.trim();
    if (!text || !onMoveTranscriptToComposer) return;
    onMoveTranscriptToComposer(text);
    discard();
  };

  if (recorded) {
    return renderTransient(
      <div className={`flex w-full min-w-0 flex-col gap-2 border-slate-200/80 bg-slate-50/90 dark:border-white/10 dark:bg-white/[0.04] ${isFieldRecorder ? 'border-b px-2 py-1.5' : 'rounded-2xl border p-2.5'}`} dir="rtl">
        <div className="flex w-full min-w-0 items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <AiAudioPlayer
              src={recordedUrl}
              title="صوت ضبط شده"
              downloadName={recorded.filename}
              waveform={recordedWaveform}
              durationHintSec={recorded.durationMs / 1000}
              compact
              inline={isFieldRecorder}
            />
          </div>
          <Tooltip title="حذف صوت ضبط شده">
            <Button size="small" type="text" danger aria-label="حذف فایل صوتی" icon={<CloseOutlined />} onClick={discard} disabled={loading} />
          </Tooltip>
          <Tooltip title={isFieldRecorder ? 'افزودن متن به فیلد' : 'ارسال صوت ضبط شده'}>
            <Button size="small" type="primary" shape="circle" aria-label={isFieldRecorder ? 'افزودن متن به فیلد' : 'ارسال فایل صوتی'} icon={isFieldRecorder ? <CheckOutlined /> : <SendOutlined />} disabled={isFieldRecorder && !editableTranscript.trim()} loading={loading || transcribing} onClick={() => void send()} />
          </Tooltip>
        </div>
        {(isFieldRecorder || editableTranscript || transcribing || onMoveTranscriptToComposer || transcriptionError) ? (
          <div aria-busy={transcribing} className="flex flex-col gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 dark:border-white/10 dark:bg-black/20">
            <Input.TextArea
              variant="borderless"
              autoSize={{ minRows: 1, maxRows: 5 }}
              aria-label="متن پیام صوتی"
              value={editableTranscript}
              onChange={(event) => setEditableTranscript(event.target.value)}
              placeholder={transcribing ? 'در حال تبدیل صدا به متن…' : 'متن تبدیل‌شدهٔ صدا'}
              className="!p-0 !text-[13px] !leading-6 text-slate-800 dark:text-slate-100"
              onPressEnter={(event) => {
                if (event.shiftKey || event.nativeEvent.isComposing) return;
                if (onMoveTranscriptToComposer && editableTranscript.trim()) {
                  event.preventDefault();
                  moveToComposer();
                }
              }}
            />
            {transcriptionError && <div className="flex flex-wrap items-center gap-x-2 text-xs">
              <span role="status">{transcriptionError}</span>
              {onTranscribe && <Button type="link" size="small" icon={<ReloadOutlined />} aria-label="تلاش دوباره" onClick={() => void requestTranscript(recorded, editableTranscript, generationRef.current)}>تلاش دوباره</Button>}
            </div>}
            {onMoveTranscriptToComposer && editableTranscript.trim() ? (
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1 text-[11px] text-slate-500 dark:border-white/10 dark:text-slate-400">
                <span>برای انتقال به کادر پیام و ویرایش نهایی، کلید Enter را بزنید</span>
                <Button
                  type="link"
                  size="small"
                  icon={<ArrowDownOutlined />}
                  onClick={moveToComposer}
                  className="!h-auto !p-0 !text-[11px]"
                >
                  انتقال به کادر پیام
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (recording) {
    const trimmedLiveTranscript = liveTranscript.trim();
    return renderTransient(
      <div className={`flex w-full min-w-0 flex-col gap-2 border-rose-200/90 bg-rose-50/95 dark:border-rose-900/60 dark:bg-rose-950/40 ${isFieldRecorder ? 'border-b px-2 py-1.5' : 'rounded-2xl border px-3 py-2'}`} dir="rtl">
        <div className="flex w-full min-w-0 items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-1.5">
            <Tooltip title="لغو ضبط">
              <Button
                type="text"
                size="small"
                icon={<DeleteOutlined />}
                onClick={cancelRecording}
                aria-label="لغو ضبط صدا"
                className="!text-rose-600 hover:!bg-rose-100 dark:!text-rose-300 dark:hover:!bg-rose-900/40"
              />
            </Tooltip>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
            <span className="text-xs font-bold tabular-nums text-rose-700 dark:text-rose-200" dir="ltr">
              {formatSeconds(durationMs)}
            </span>
          </div>

          <div
            className="flex h-7 min-w-0 flex-1 items-center gap-[3px] overflow-hidden rounded-lg bg-white/65 px-2 dark:bg-black/25"
            dir="ltr"
            aria-hidden="true"
          >
            {waveLevels.map((level, index) => (
              <span
                key={index}
                className="flex-1 rounded-full bg-rose-500/85 transition-[height] duration-100 dark:bg-rose-400/90"
                style={{ height: `${Math.max(18, Math.round(level * 92))}%` }}
              />
            ))}
          </div>

          <Button
            danger
            type="primary"
            shape="circle"
            size="middle"
            icon={<StopOutlined />}
            onClick={stopRecording}
            aria-label="توقف ضبط صدا"
            className="shrink-0"
          />
        </div>

        {/* Render live transcript ONLY when text is available — zero reserved blank space */}
        {trimmedLiveTranscript || editedLiveTranscript !== null ? (
          <Input.TextArea
            aria-label="متن زندهٔ گفتار"
            dir="rtl"
            autoSize={{ minRows: 1, maxRows: 4 }}
            value={editedLiveTranscript ?? trimmedLiveTranscript}
            onChange={(event) => {
              liveEdit.current = event.target.value;
              setEditedLiveTranscript(event.target.value);
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <Tooltip title="ضبط صوت">
      <Button
        type={buttonType}
        aria-label="ضبط فایل صوتی"
        icon={<AudioOutlined />}
        disabled={disabled || loading}
        loading={loading}
        size={size}
        onClick={() => void startRecording()}
        className={className}
      />
    </Tooltip>
  );
};

export type { RecordedVoice };
export default AiVoiceRecorder;
