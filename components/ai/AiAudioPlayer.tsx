import {saveMessageAttachment} from '../../utils/saveMessageAttachment';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { toPersianNumber } from '../../utils/persianNumberFormatter';

type AiAudioPlayerProps = {
  src?: string | null;
  title?: string | null;
  subtitle?: string | null;
  downloadName?: string | null;
  compact?: boolean;
  inline?: boolean;
  inverse?: boolean;
  waveform?: number[];
  durationHintSec?: number;
};

const BAR_COUNT = 28;
const SPEEDS = [1, 1.5, 2] as const;

const buildWaveformBars = (seedSource: string, provided?: number[]): number[] => {
  if (Array.isArray(provided) && provided.length > 0) {
    const out: number[] = [];
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const idx = Math.min(provided.length - 1, Math.floor((i / BAR_COUNT) * provided.length));
      out.push(Math.max(0.18, Math.min(1, Number(provided[idx]) || 0.25)));
    }
    return out;
  }
  let hash = 2166136261;
  for (let i = 0; i < seedSource.length; i += 1) {
    hash ^= seedSource.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i += 1) {
    hash ^= i * 2654435761;
    hash = Math.imul(hash, 1597334677);
    const wave = Math.abs(Math.sin((i + (hash & 7)) * 0.48)) * 0.55;
    const jitter = ((hash >>> 0) % 100) / 100 * 0.4;
    bars.push(Math.max(0.2, Math.min(1, 0.2 + wave + jitter)));
  }
  return bars;
};

const formatTime = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '۰:۰۰';
  const total = Math.floor(value);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${toPersianNumber(String(minutes))}:${toPersianNumber(seconds.toString().padStart(2, '0'))}`;
};

const PlayGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className || 'h-4 w-4'} aria-hidden="true">
    <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14Z" />
  </svg>
);

const PauseGlyph: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className || 'h-4 w-4'} aria-hidden="true">
    <rect x="6" y="5" width="4.5" height="14" rx="1.4" />
    <rect x="13.5" y="5" width="4.5" height="14" rx="1.4" />
  </svg>
);

const AiAudioPlayer: React.FC<AiAudioPlayerProps> = ({
  src,
  title = 'پیام صوتی',
  subtitle,
  downloadName,
  compact = false,
  inline = false,
  inverse = false,
  waveform,
  durationHintSec,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(durationHintSec && durationHintSec > 0 ? durationHintSec : 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(0);

  const bars = useMemo(
    () => buildWaveformBars(`${src || ''}|${title || ''}|${downloadName || ''}`, waveform),
    [src, title, downloadName, waveform],
  );

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(durationHintSec && durationHintSec > 0 ? durationHintSec : 0);
  }, [src, durationHintSec]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[speedIndex];
    }
  }, [speedIndex]);

  const effectiveDuration = duration > 0 ? duration : (durationHintSec && durationHintSec > 0 ? durationHintSec : 0);
  const progress = effectiveDuration > 0 ? Math.min(1, Math.max(0, currentTime / effectiveDuration)) : 0;

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio || !src) return;
    try {
      if (audio.paused) {
        audio.playbackRate = SPEEDS[speedIndex];
        await audio.play();
      } else {
        audio.pause();
      }
    } catch {
      setPlaying(false);
    }
  };

  const cycleSpeed = () => {
    setSpeedIndex((idx) => (idx + 1) % SPEEDS.length);
  };

  const seekByRatio = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !src || effectiveDuration <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * effectiveDuration;
    setCurrentTime(audio.currentTime);
  };

  const speedLabel = `${toPersianNumber(String(SPEEDS[speedIndex]))}×`;

  const shellClass = inverse
    ? 'border-white/20 bg-white/15 text-white'
    : 'border-gray-200/90 bg-white text-gray-800 shadow-[0_2px_10px_rgba(0,0,0,0.04)] dark:border-white/[0.10] dark:bg-[#1e1e1e] dark:text-gray-100';

  const playButtonClass = inverse
    ? 'bg-white text-[rgb(var(--brand-700-rgb))] hover:bg-white/90'
    : 'bg-[rgb(var(--brand-600-rgb))] text-white hover:bg-[rgb(var(--brand-700-rgb))] shadow-[0_4px_12px_rgba(var(--brand-600-rgb),0.28)]';

  const unplayedBarClass = inverse
    ? 'bg-white/35'
    : 'bg-slate-300/85 dark:bg-white/20';

  const playedBarClass = inverse
    ? 'bg-white'
    : 'bg-[rgb(var(--brand-500-rgb))]';

  const secondaryTextClass = inverse
    ? 'text-white/80'
    : 'text-slate-500 dark:text-slate-400';

  const actionBtnClass = inverse
    ? 'text-white/85 hover:bg-white/15 hover:text-white'
    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white';

  return (
    <div
      className={`w-full min-w-0 ${inline ? '' : `${compact ? 'max-w-[320px] px-2.5 py-2' : 'max-w-[400px] px-3 py-2.5'} rounded-2xl border transition ${shellClass}`}`}
      dir="rtl"
    >
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(event) => {
          const next = Number(event.currentTarget.duration || 0);
          if (Number.isFinite(next) && next > 0) setDuration(next);
        }}
        onTimeUpdate={(event) => setCurrentTime(Number(event.currentTarget.currentTime || 0))}
      />

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={!src}
          onClick={() => void toggle()}
          aria-label={playing ? 'توقف پخش صوت' : 'پخش صوت'}
          className={`flex ${inline ? 'h-7 w-7' : compact ? 'h-9 w-9' : 'h-10 w-10'} shrink-0 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-45 ${playButtonClass}`}
        >
          {playing ? <PauseGlyph className="h-4 w-4" /> : <PlayGlyph className="h-4 w-4 translate-x-[1px]" />}
        </button>

        <div className={inline ? 'flex min-w-0 flex-1 items-center gap-2' : 'min-w-0 flex-1'}>
          <div className={inline ? 'shrink-0' : 'mb-1 flex items-center justify-between gap-2'}>
            {!inline && <span className="truncate text-[11.5px] font-bold leading-4">{title || 'پیام صوتی'}</span>}
            <span className={`shrink-0 text-[10.5px] tabular-nums ${secondaryTextClass}`} dir="ltr">
              {formatTime(playing || currentTime > 0 ? currentTime : effectiveDuration)}
              {!inline && effectiveDuration > 0 && (playing || currentTime > 0) ? ` / ${formatTime(effectiveDuration)}` : ''}
            </span>
          </div>

          <div
            role="slider"
            tabIndex={src && effectiveDuration > 0 ? 0 : -1}
            aria-label="نوار پیشرفت صوت"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            dir="ltr"
            onClick={seekByRatio}
            onKeyDown={(event) => {
              const audio = audioRef.current;
              if (!audio || effectiveDuration <= 0) return;
              if (event.key === 'ArrowRight') {
                audio.currentTime = Math.min(effectiveDuration, audio.currentTime + 5);
                setCurrentTime(audio.currentTime);
              } else if (event.key === 'ArrowLeft') {
                audio.currentTime = Math.max(0, audio.currentTime - 5);
                setCurrentTime(audio.currentTime);
              }
            }}
            className={`flex ${inline ? 'h-4 min-w-0 flex-1 overflow-hidden gap-px' : compact ? 'h-6 gap-[2.5px]' : 'h-7 gap-[2.5px]'} cursor-pointer items-center select-none`}
          >
            {bars.map((height, index) => {
              const barRatio = (index + 0.5) / bars.length;
              const isPlayed = barRatio <= progress;
              return (
                <span
                  key={index}
                  className={`flex-1 rounded-full transition-colors duration-100 ${isPlayed ? playedBarClass : unplayedBarClass}`}
                  style={{ height: `${Math.round(height * 100)}%`, minHeight: 4 }}
                />
              );
            })}
          </div>

          {!inline && subtitle ? (
            <div className={`mt-0.5 truncate text-[10px] ${secondaryTextClass}`}>{subtitle}</div>
          ) : null}
        </div>

        {!inline && <div className="flex shrink-0 flex-col items-center gap-1">
          <Tooltip title="سرعت پخش">
            <button
              type="button"
              disabled={!src}
              onClick={cycleSpeed}
              aria-label={`سرعت پخش ${speedLabel}`}
              className={`inline-flex h-6 min-w-[30px] items-center justify-center rounded-lg px-1 text-[10.5px] font-bold tabular-nums transition disabled:opacity-45 ${actionBtnClass}`}
            >
              {speedLabel}
            </button>
          </Tooltip>
          <Tooltip title={src ? 'دانلود صوت' : 'فایل صوتی در دسترس نیست'}>
            <a
              onClick={event=>{event.preventDefault();event.stopPropagation();if(src) void saveMessageAttachment({url:src,name:downloadName||title||'audio'});}}
              href={src || undefined}
              download={src ? (downloadName || title || 'audio') : undefined}
              target="_blank"
              rel="noreferrer"
              aria-label="دانلود صوت"
              className={`flex h-6 w-6 items-center justify-center rounded-lg text-[12px] transition ${actionBtnClass} ${src ? '' : 'pointer-events-none opacity-40'}`}
            >
              <DownloadOutlined />
            </a>
          </Tooltip>
        </div>}
      </div>
    </div>
  );
};

export default AiAudioPlayer;
