import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LoadingOutlined, MessageOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';

type RecentAiThread = {
  id: string;
  title?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  active_request_status?: string | null;
  is_generating?: boolean | null;
  metadata?: Record<string, any> | null;
};

const isHiddenThread = (thread: RecentAiThread): boolean => (
  thread?.metadata?.agent_inbox_hidden === true
  || thread?.metadata?.source === 'agent_inbox_system'
);

const DashboardRecentAiThreadsStrip: React.FC = () => {
  const navigate = useNavigate();
  const [threads, setThreads] = useState<RecentAiThread[]>([]);

  const loadRecentThreads = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: { action: 'list_threads', limit: 6 },
      });
      if (error || (data as any)?.success === false) return;
      const rows = (Array.isArray((data as any)?.threads) ? (data as any).threads as RecentAiThread[] : [])
        .filter((item) => item?.id && !isHiddenThread(item))
        .slice(0, 4);
      setThreads(rows);
    } catch {
      // بارگذاری پس‌زمینه نباید در داشبورد خطای مزاحم نمایش دهد.
    }
  }, []);

  useEffect(() => {
    void loadRecentThreads();
  }, [loadRecentThreads]);

  const hasRunning = useMemo(
    () => threads.some((item) => item?.is_generating === true || item?.active_request_status === 'running'),
    [threads],
  );

  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => {
      void loadRecentThreads();
    }, 4500);
    return () => window.clearInterval(timer);
  }, [hasRunning, loadRecentThreads]);

  if (threads.length === 0) return null;

  return (
    <div
      dir="rtl"
      data-testid="dashboard-recent-ai-threads"
      className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5 dark:border-white/[0.07]"
    >
      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
        گفتگوهای اخیر شما:
      </span>
      {threads.map((thread) => {
        const running = thread?.is_generating === true || thread?.active_request_status === 'running';
        const title = String(thread?.title || thread?.metadata?.title || 'گفتگوی هوش مصنوعی').trim();
        return (
          <button
            key={thread.id}
            type="button"
            onClick={() => navigate(`/ai?thread=${encodeURIComponent(thread.id)}`)}
            className={`inline-flex max-w-[210px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
              running
                ? 'border-amber-300/90 bg-amber-50/90 font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200'
                : 'border-slate-200/80 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]'
            }`}
            title={running ? `${title} (در حال آماده‌سازی پاسخ...)` : title}
          >
            {running ? (
              <LoadingOutlined spin data-testid={`dashboard-thread-loading-${thread.id}`} className="shrink-0 text-[11px] text-amber-600 dark:text-amber-300" />
            ) : (
              <MessageOutlined className="shrink-0 text-[10px] text-slate-400" />
            )}
            <span className="truncate">{title}</span>
          </button>
        );
      })}
    </div>
  );
};

export default DashboardRecentAiThreadsStrip;
