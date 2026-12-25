import React, { useEffect, useState } from 'react';
import { ClockCircleOutlined, UserOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { toPersianNumber } from '../../utils/persianNumberFormatter';

type Props = {
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  compact?: boolean;
};

const formatDateTimeFa = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return toPersianNumber(
      new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date),
    );
  } catch {
    return '—';
  }
};

const userLabelCache = new Map<string, string>();

const ReportSystemMetaFooter: React.FC<Props> = ({
  createdBy,
  updatedBy,
  createdAt,
  updatedAt,
  compact = false,
}) => {
  const [labels, setLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    const ids = Array.from(
      new Set([createdBy, updatedBy].map((v) => String(v || '').trim()).filter(Boolean)),
    );
    const missing = ids.filter((id) => !userLabelCache.has(id));
    if (ids.length === 0) {
      setLabels({});
      return;
    }
    if (missing.length === 0) {
      const next: Record<string, string> = {};
      ids.forEach((id) => {
        next[id] = userLabelCache.get(id) || 'کاربر سامانه';
      });
      setLabels(next);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('id,full_name,email')
          .in('id', missing);
        if (cancelled) return;
        (data || []).forEach((row: any) => {
          const id = String(row?.id || '').trim();
          const name = String(row?.full_name || '').trim() || String(row?.email || '').trim().split('@')[0] || 'کاربر سامانه';
          if (id) userLabelCache.set(id, name);
        });
        const next: Record<string, string> = {};
        ids.forEach((id) => {
          next[id] = userLabelCache.get(id) || 'کاربر سامانه';
        });
        setLabels(next);
      } catch {
        if (!cancelled) {
          const next: Record<string, string> = {};
          ids.forEach((id) => {
            next[id] = userLabelCache.get(id) || 'کاربر سامانه';
          });
          setLabels(next);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [createdBy, updatedBy]);

  const creatorLabel = createdBy ? labels[createdBy] || 'کاربر سامانه' : 'سامانه';
  const editorLabel = updatedBy ? labels[updatedBy] || 'کاربر سامانه' : creatorLabel;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
        <span className="inline-flex items-center gap-1">
          <UserOutlined />
          ایجادکننده: <span className="font-semibold text-gray-700 dark:text-gray-200">{creatorLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <ClockCircleOutlined />
          زمان ایجاد: <span>{formatDateTimeFa(createdAt)}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <UserOutlined />
          ویرایشگر: <span className="font-semibold text-gray-700 dark:text-gray-200">{editorLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <ClockCircleOutlined />
          آخرین ویرایش: <span>{formatDateTimeFa(updatedAt)}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="mt-8 rounded-[1.5rem] border border-gray-200 bg-gray-50/70 px-5 py-4 dark:border-gray-700 dark:bg-white/5">
      <div className="grid grid-cols-1 gap-3 text-xs text-gray-500 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-gray-400">
            <UserOutlined /> ایجادکننده
          </span>
          <span className="font-bold text-gray-700 dark:text-gray-200">{creatorLabel}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-gray-400">
            <ClockCircleOutlined /> زمان ایجاد
          </span>
          <span className="font-bold text-gray-700 dark:text-gray-200">{formatDateTimeFa(createdAt)}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-gray-400">
            <UserOutlined /> آخرین ویرایشگر
          </span>
          <span className="font-bold text-gray-700 dark:text-gray-200">{editorLabel}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-gray-400">
            <ClockCircleOutlined /> زمان آخرین ویرایش
          </span>
          <span className="font-bold text-gray-700 dark:text-gray-200">{formatDateTimeFa(updatedAt)}</span>
        </div>
      </div>
    </div>
  );
};

export default ReportSystemMetaFooter;
