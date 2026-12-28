import React, { useMemo } from 'react';
import { AppstoreOutlined, LeftOutlined, MessageOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import StoryBar from '../stories/StoryBar';
import type { OrgStoryWithMeta } from '../stories/storyTypes';
import DashboardQuickAdd from './DashboardQuickAdd';
import { AiAgentCameoFigure } from '../ai/AiAgentIcon';
import { AI_AGENT_CATALOG, type AgentKey, type ClientAgentAccessEvaluation } from '../../utils/aiAgentCatalog';
import { useWorkspaceMenuContext, type WorkspaceHubItem } from '../layout/WorkspaceMenuContext';
import { rankFrequentMobileRoutes, readMobileModuleUsage } from '../../utils/mobileModuleUsage';
import { useOptionalNotificationRuntime } from '../notifications/NotificationRuntimeProvider';
import { formatPersianPrice, toPersianNumber } from '../../utils/persianNumberFormatter';
import { renderModuleIcon } from '../../utils/moduleIcons';
import { MODULES } from '../../moduleRegistry';
import type { PermissionMap } from '../../utils/permissions';
import MyTasksWidget from './MyTasksWidget';
import CommunicationsWidget from './CommunicationsWidget';

const GoalProgressSlider = React.lazy(() => import('../goals/GoalProgressSlider'));

export type NativeSummaryCardItem = {
  moduleId: string;
  title: string;
  value: number;
  kind: 'number' | 'price';
  subtitle: string;
};

type NativeMobileDashboardProps = {
  orgId: string | null;
  currentUserId: string | null;
  currentUserName: string;
  brandTitle: string;
  greetingText: string;
  todayLabel: string;
  saasReadonly: boolean;
  canQuickAdd: boolean;
  canViewStories: boolean;
  canPublishStories: boolean;
  storyRefreshKey: number;
  onAddStory: () => void;
  onOpenStory: (story: OrgStoryWithMeta, allStories: OrgStoryWithMeta[]) => void;
  canUseAi: boolean;
  agentAccessMap: Partial<Record<AgentKey, ClientAgentAccessEvaluation>>;
  showGoals: boolean;
  showTasks: boolean;
  showCommunications: boolean;
  refreshRevision: number;
  dashboardPermissions: PermissionMap | null;
  summaryCards: NativeSummaryCardItem[];
  currencyLabel: string;
};

const NativeMobileDashboard: React.FC<NativeMobileDashboardProps> = ({
  orgId,
  currentUserId,
  currentUserName,
  brandTitle,
  greetingText,
  todayLabel,
  saasReadonly,
  canQuickAdd,
  canViewStories,
  canPublishStories,
  storyRefreshKey,
  onAddStory,
  onOpenStory,
  canUseAi,
  agentAccessMap,
  showGoals,
  showTasks,
  showCommunications,
  refreshRevision,
  dashboardPermissions,
  summaryCards,
  currencyLabel,
}) => {
  const navigate = useNavigate();
  const menuCtx = useWorkspaceMenuContext();
  const runtime = useOptionalNotificationRuntime();

  const totalUnread = (runtime.communicationUnread || 0) + (runtime.alertsUnread || 0);
  const firstName = currentUserName ? currentUserName.trim().split(/\s+/)[0] : '';

  const frequentModules = useMemo<WorkspaceHubItem[]>(() => {
    const allItemsMap = new Map<string, WorkspaceHubItem>();
    for (const section of menuCtx.sections || []) {
      for (const item of section.items || []) {
        if (!allItemsMap.has(item.key)) allItemsMap.set(item.key, item);
      }
    }
    const availableKeys = Array.from(allItemsMap.keys());
    const usage = readMobileModuleUsage(orgId || menuCtx.orgId, currentUserId || menuCtx.userId);
    const rankedKeys = rankFrequentMobileRoutes(usage, availableKeys, menuCtx.preferredRouteKeys, 7);
    return rankedKeys
      .map((key) => allItemsMap.get(key))
      .filter((item): item is WorkspaceHubItem => Boolean(item));
  }, [currentUserId, menuCtx.orgId, menuCtx.preferredRouteKeys, menuCtx.sections, menuCtx.userId, orgId]);

  const handleOpenModule = (routeKey: string) => {
    if (menuCtx.navigateToRoute) {
      menuCtx.navigateToRoute(routeKey);
    } else {
      navigate(routeKey);
    }
  };

  return (
    <div dir="rtl" className="space-y-3.5 px-3 pt-2.5 pb-6">
      {/* 1) Circular Stories Strip */}
      {orgId && currentUserId && canViewStories ? (
        <div className="px-0.5">
          <StoryBar
            key={storyRefreshKey}
            orgId={orgId}
            currentUserId={currentUserId}
            canPublish={canPublishStories}
            onAddStory={onAddStory}
            onOpenStory={onOpenStory}
          />
        </div>
      ) : null}

      {/* 2) Hero Greeting Gradient Card */}
      <section
        className="relative overflow-hidden rounded-[22px] p-4 text-white shadow-lg"
        style={{
          background: 'linear-gradient(135deg, rgb(var(--brand-500-rgb)) 0%, rgb(var(--brand-700-rgb)) 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            background: 'radial-gradient(circle at 12% 18%, rgba(255,255,255,0.55), transparent 45%)',
          }}
        />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="m-0 truncate text-[17px] font-black leading-7 text-white">
              {firstName ? `سلام ${firstName}، ${greetingText}` : brandTitle}
            </h1>
            <div className="mt-0.5 text-[11.5px] font-medium text-white/85">
              {todayLabel}
            </div>
            {totalUnread > 0 ? (
              <button
                type="button"
                onClick={() => navigate('/messages')}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm transition active:scale-95"
              >
                <MessageOutlined className="text-[11px]" />
                <span>{toPersianNumber(String(totalUnread))} پیام و اعلان خوانده‌نشده</span>
              </button>
            ) : null}
          </div>
          {orgId && currentUserId && canQuickAdd && !saasReadonly ? (
            <div className="shrink-0">
              <DashboardQuickAdd key={`${orgId}:${currentUserId}`} orgId={orgId} userId={currentUserId} isMobile />
            </div>
          ) : null}
        </div>
      </section>

      {/* 3) Cameo AI Agents Strip */}
      {canUseAi ? (
        <section className="workspace-glass-card rounded-[20px] p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="m-0 text-[13px] font-extrabold text-slate-900 dark:text-zinc-100">
              میز ایجنت‌ها
            </h2>
            <button
              type="button"
              onClick={() => navigate('/ai')}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]"
            >
              <span>ورود به چت AI</span>
              <LeftOutlined className="text-[9px]" />
            </button>
          </div>
          <div className="no-scrollbar flex items-start gap-2.5 overflow-x-auto pb-1">
            {AI_AGENT_CATALOG.map((agent) => {
              const evalResult = agentAccessMap?.[agent.key];
              const canUse = evalResult ? evalResult.canUse !== false : true;
              return (
                <button
                  key={agent.key}
                  type="button"
                  onClick={() => navigate(`/ai?agent=${encodeURIComponent(agent.key)}`)}
                  className="flex min-w-[60px] shrink-0 flex-col items-center gap-1.5 transition active:scale-95"
                >
                  <span
                    className={`workspace-glass-tile relative flex h-[52px] w-[52px] items-center justify-center rounded-2xl ${
                      canUse ? '' : 'opacity-50 grayscale-[40%]'
                    }`}
                  >
                    <AiAgentCameoFigure
                      agentKey={agent.key}
                      color={agent.badgeColor}
                      size={38}
                      activeVisual={canUse}
                    />
                    {canUse ? (
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#1c1c1f]" />
                    ) : null}
                  </span>
                  <span className="max-w-[62px] truncate text-[10px] font-bold text-slate-600 dark:text-zinc-300">
                    {agent.shortTitleFa}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 4) Most-Used Modules 4-Column Glass Grid */}
      <section className="workspace-glass-card rounded-[20px] p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="m-0 text-[13px] font-extrabold text-slate-900 dark:text-zinc-100">
            ماژول‌های پراستفادهٔ شما
          </h2>
          <button
            type="button"
            onClick={() => navigate('/apps')}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]"
          >
            <span>همه بخش‌ها</span>
            <LeftOutlined className="text-[9px]" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-x-2 gap-y-3">
          {frequentModules.map((mod) => (
            <button
              key={mod.key}
              type="button"
              onClick={() => handleOpenModule(mod.key)}
              className="flex flex-col items-center gap-1.5 transition active:scale-95"
            >
              <span className="workspace-glass-tile flex h-[52px] w-[52px] items-center justify-center rounded-2xl text-[20px] text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
                {mod.icon}
              </span>
              <span className="line-clamp-1 w-full text-center text-[10.5px] font-bold text-slate-700 dark:text-zinc-200">
                {mod.label}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => navigate('/apps')}
            className="flex flex-col items-center gap-1.5 transition active:scale-95"
          >
            <span
              className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl border text-[20px] text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]"
              style={{
                background: 'rgba(var(--brand-500-rgb), 0.14)',
                borderColor: 'rgba(var(--brand-500-rgb), 0.38)',
              }}
            >
              <AppstoreOutlined />
            </span>
            <span className="text-[10.5px] font-extrabold text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
              همه
            </span>
          </button>
        </div>
      </section>

      {/* 5) Compact KPI Summary Cards */}
      {summaryCards.length > 0 ? (
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
          {summaryCards.map((card) => (
            <button
              key={card.moduleId}
              type="button"
              onClick={() => navigate(`/${card.moduleId}`)}
              className="workspace-glass-card flex min-w-[152px] shrink-0 flex-col items-start gap-1 rounded-[18px] p-3 text-right transition active:scale-[0.98]"
            >
              <div className="flex w-full items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                <span className="text-[13px] text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
                  {renderModuleIcon(MODULES[card.moduleId] || card.moduleId)}
                </span>
                <span className="truncate">{card.title}</span>
              </div>
              <div className="mt-0.5 text-[17px] font-black leading-6 text-slate-900 tabular-nums dark:text-white">
                {card.kind === 'price'
                  ? `${formatPersianPrice(Number(card.value || 0), true)} ${currencyLabel}`
                  : toPersianNumber(Number(card.value || 0))}
              </div>
              <div className="line-clamp-1 text-[10px] text-slate-500 dark:text-zinc-400">
                {card.subtitle}
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {/* 6) Goals Slider */}
      {showGoals ? (
        <div className="workspace-glass-card rounded-[20px] p-3">
          <React.Suspense fallback={null}>
            <GoalProgressSlider key={refreshRevision} placement="dashboard" hideWhenEmpty />
          </React.Suspense>
        </div>
      ) : null}

      {/* 7) Compact Tasks & Communications */}
      {orgId && showTasks ? <MyTasksWidget orgId={orgId} scrollWithPage /> : null}
      {orgId && showCommunications && dashboardPermissions ? (
        <CommunicationsWidget orgId={orgId} permissions={dashboardPermissions} />
      ) : null}
    </div>
  );
};

export default NativeMobileDashboard;
