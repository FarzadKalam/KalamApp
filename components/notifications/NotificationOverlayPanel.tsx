import React, { useEffect, useMemo, useState } from 'react';
import App from 'antd/es/app';
import { useLocation } from 'react-router-dom';
import Badge from 'antd/es/badge';
import Button from 'antd/es/button';
import Grid from 'antd/es/grid';
import Input from 'antd/es/input';
import Progress from 'antd/es/progress';
import Spin from 'antd/es/spin';
import theme from 'antd/es/theme';
import BellOutlined from '@ant-design/icons/BellOutlined';
import AuditOutlined from '@ant-design/icons/AuditOutlined';
import CheckCircleFilled from '@ant-design/icons/CheckCircleFilled';
import CheckOutlined from '@ant-design/icons/CheckOutlined';
import CloseCircleFilled from '@ant-design/icons/CloseCircleFilled';
import CloseOutlined from '@ant-design/icons/CloseOutlined';
import DownOutlined from '@ant-design/icons/DownOutlined';
import LoadingOutlined from '@ant-design/icons/LoadingOutlined';
import MessageOutlined from '@ant-design/icons/MessageOutlined';
import LinkOutlined from '@ant-design/icons/LinkOutlined';
import MailOutlined from '@ant-design/icons/MailOutlined';
import MinusOutlined from '@ant-design/icons/MinusOutlined';
import PhoneOutlined from '@ant-design/icons/PhoneOutlined';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import RobotOutlined from '@ant-design/icons/RobotOutlined';
import RollbackOutlined from '@ant-design/icons/RollbackOutlined';
import SendOutlined from '@ant-design/icons/SendOutlined';
import StopFilled from '@ant-design/icons/StopFilled';
import TeamOutlined from '@ant-design/icons/TeamOutlined';
import CloudUploadOutlined from '@ant-design/icons/CloudUploadOutlined';
import NotificationOutlined from '@ant-design/icons/NotificationOutlined';
import SoundOutlined from '@ant-design/icons/SoundOutlined';
import UserOutlined from '@ant-design/icons/UserOutlined';
import WhatsAppOutlined from '@ant-design/icons/WhatsAppOutlined';
import InstagramOutlined from '@ant-design/icons/InstagramOutlined';
import PaperClipOutlined from '@ant-design/icons/PaperClipOutlined';
import ThunderboltOutlined from '@ant-design/icons/ThunderboltOutlined';
import { setCallOverlayTarget, useCallOverlayVisible } from '../../utils/voipCallOverlay';
import AiSparkleIcon from '../ai/AiSparkleIcon';
import { cancelUploadTask, retryUploadTask, useUploadTasks } from '../../utils/uploadProgressStore';
import {
  dismissUiNotificationOverlayItem,
  removeUiNotificationOverlayItem,
  useUiNotificationOverlayPagination,
  useUiNotificationOverlayItems,
  setUiNotificationOverlayExpanded,
  type UiNotificationOverlayItem,
} from '../../utils/uiNotificationOverlayStore';
import {
  countNotificationOverlayTabs,
  resolveNotificationOverlayTab as resolveNotificationTab,
  type NotificationOverlayTab as OverlayFilterTab,
} from '../../utils/notificationOverlayCategories';
import { formatCompactPersianDateTime, toPersianNumber } from '../../utils/persianNumberFormatter';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import ProfileAvatar from '../common/ProfileAvatar';
import ResilientImage from '../common/ResilientImage';
import FileExtensionTile from '../files/FileExtensionTile';
import { isImageFileLike } from '../../utils/imagePreview';
import { isAudioNoteAttachment, type NoteAttachment } from '../../utils/noteContent';
import { isPublicOverlaySuppressedPath } from '../../utils/publicOverlay';
import WebPushPermissionControl, { DeviceNotificationPromptBanner } from './WebPushPermissionControl';
const TaskActionButtons = React.lazy(() => import('../tasks/TaskActionButtons'));

const formatBytes = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const size = value / 1024 ** exponent;
  const digits = size >= 100 || exponent === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(digits)} ${units[exponent]}`;
};

const statusMeta = {
  uploading: { icon: <LoadingOutlined spin />, label: 'در حال آپلود' },
  success: { icon: <CheckCircleFilled />, label: 'آپلود شد' },
  error: { icon: <CloseCircleFilled />, label: 'خطا' },
  canceled: { icon: <StopFilled />, label: 'لغو شد' },
} as const;

type OverlayPanelProps = {
  mode?: 'notifications' | 'uploads';
  anchorRect?: DOMRect | null;
  onClose?: () => void;
};

type PresencePhase = 'enter' | 'visible' | 'exit';
type PresenceEntry<T> = { id: string; item: T; phase: PresencePhase };

const ENTER_FRAME_MS = 20;
const EXIT_ANIMATION_MS = 180;
const EDGE_MARGIN = 12;
const TOP_SAFE_MARGIN = 12;

const getNotificationId = (item: { id: string }) => item.id;
const getTaskId = (item: { id: string }) => item.id;
const EMPTY_ARRAY: never[] = [];

const usePresenceList = <T,>(items: T[], getId: (item: T) => string) => {
  const [entries, setEntries] = useState<PresenceEntry<T>[]>([]);

  useEffect(() => {
    const nextIds = new Set(items.map((item) => String(getId(item) || '').trim()).filter(Boolean));
    setEntries((prev) => {
      if (items.length === 0 && prev.length === 0) return prev;
      const previousById = new Map(prev.map((entry) => [entry.id, entry]));
      const nextEntries: PresenceEntry<T>[] = [];
      items.forEach((item) => {
        const id = String(getId(item) || '').trim();
        if (!id) return;
        const previous = previousById.get(id);
        nextEntries.push({
          id,
          item,
          phase: previous && previous.phase !== 'exit' ? previous.phase : 'enter',
        });
      });
      prev.forEach((entry) => {
        if (!nextIds.has(entry.id)) {
          nextEntries.push({ ...entry, phase: 'exit' });
        }
      });
      return nextEntries;
    });

    const enterTimer = window.setTimeout(() => {
      setEntries((prev) => (prev.some((entry) => entry.phase === 'enter')
        ? prev.map((entry) => (entry.phase === 'enter' ? { ...entry, phase: 'visible' } : entry))
        : prev));
    }, ENTER_FRAME_MS);
    const exitTimer = window.setTimeout(() => {
      setEntries((prev) => (prev.some((entry) => entry.phase === 'exit')
        ? prev.filter((entry) => entry.phase !== 'exit')
        : prev));
    }, EXIT_ANIMATION_MS);

    return () => {
      window.clearTimeout(enterTimer);
      window.clearTimeout(exitTimer);
    };
  }, [getId, items]);

  return entries;
};

const getPresenceClassName = (phase: PresencePhase) => (
  phase === 'exit'
    ? 'pointer-events-none translate-y-1 opacity-0'
    : phase === 'enter'
      ? 'translate-y-1 opacity-0'
      : 'translate-y-0 opacity-100'
);

const getMobileFooterClearance = () => {
  if (typeof window === 'undefined') return 12;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-mobile-footer-height').trim();
  const parsed = Number.parseFloat(raw);
  return (Number.isFinite(parsed) && parsed > 0 ? parsed : 64) + 12;
};

/** Keeps the popover strictly inside the viewport no matter where the orb is dragged. */
const computeClampedPopoverPosition = (
  anchorRect: DOMRect | null | undefined,
  isMobile: boolean,
  mode: 'notifications' | 'uploads',
) => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const preferredWidth = mode === 'uploads' ? 320 : 356;
  const width = Math.max(260, Math.min(preferredWidth, vw - EDGE_MARGIN * 2));
  const bottomSafe = isMobile ? getMobileFooterClearance() : EDGE_MARGIN;
  const desiredHeight = Math.min(mode === 'uploads' ? 340 : 440, Math.max(220, vh - TOP_SAFE_MARGIN - bottomSafe));

  let left: number;
  if (anchorRect && anchorRect.width > 0) {
    const orbCenterX = anchorRect.left + anchorRect.width / 2;
    left = orbCenterX >= vw / 2
      ? anchorRect.right - width
      : anchorRect.left;
  } else {
    left = vw - width - EDGE_MARGIN;
  }
  left = Math.max(EDGE_MARGIN, Math.min(vw - width - EDGE_MARGIN, left));

  let top: number | undefined;
  let bottom: number | undefined;
  let maxHeight: number;
  if (anchorRect && anchorRect.height > 0) {
    const spaceAbove = anchorRect.top - TOP_SAFE_MARGIN - 8;
    const spaceBelow = vh - bottomSafe - anchorRect.bottom - 8;
    if (spaceAbove >= Math.min(desiredHeight, 220) || spaceAbove >= spaceBelow) {
      // Anchor via `bottom` so short upload popovers sit snugly 8px above the orb instead of floating.
      maxHeight = Math.max(120, Math.min(desiredHeight, spaceAbove));
      bottom = Math.max(bottomSafe, vh - anchorRect.top + 8);
    } else {
      maxHeight = Math.max(120, Math.min(desiredHeight, spaceBelow));
      top = Math.max(TOP_SAFE_MARGIN, Math.min(vh - bottomSafe - 120, anchorRect.bottom + 8));
    }
  } else {
    maxHeight = desiredHeight;
    bottom = bottomSafe;
  }

  return { width, left, top, bottom, maxHeight };
};

const getItemChannelMeta = (item: UiNotificationOverlayItem, primaryColor: string, successColor: string, errorColor: string) => {
  if (item.channel === 'whatsapp') {
    return { icon: <WhatsAppOutlined style={{ fontSize: 10 }} />, color: '#16a34a', label: 'واتساپ' };
  }
  if (item.kind === 'instagram' || item.channel === 'instagram') {
    return { icon: <InstagramOutlined style={{ fontSize: 10 }} />, color: '#E1306C', label: 'اینستاگرام' };
  }
  if (item.channel === 'groups') {
    return { icon: <TeamOutlined style={{ fontSize: 10 }} />, color: primaryColor, label: 'گروه' };
  }
  if (item.kind === 'task') {
    return { icon: <CheckOutlined style={{ fontSize: 10 }} />, color: successColor, label: 'فعالیت' };
  }
  if (item.kind === 'bot') {
    return { icon: <RobotOutlined style={{ fontSize: 10 }} />, color: primaryColor, label: 'بات' };
  }
  if (item.kind === 'agent' || item.kind === 'assistant') {
    return { icon: <AiSparkleIcon className="h-2.5 w-2.5" />, color: primaryColor, label: item.kind === 'agent' ? 'ایجنت' : 'سیستم' };
  }
  if (item.kind === 'sms') {
    return { icon: <MessageOutlined style={{ fontSize: 10 }} />, color: '#d97706', label: 'پیامک' };
  }
  if (item.kind === 'email' || item.channel === 'email') {
    return { icon: <MailOutlined style={{ fontSize: 10 }} />, color: primaryColor, label: 'ایمیل' };
  }
  if (item.kind === 'voip_call') {
    return { icon: <PhoneOutlined style={{ fontSize: 10 }} />, color: '#0f766e', label: 'تماس' };
  }
  if (item.kind === 'responsibility') {
    return { icon: <BellOutlined style={{ fontSize: 10 }} />, color: errorColor, label: 'مسئولیت' };
  }
  return { icon: <UserOutlined style={{ fontSize: 10 }} />, color: primaryColor, label: 'داخلی' };
};

const OverlayAttachmentStrip: React.FC<{ attachments?: NoteAttachment[] }> = React.memo(({ attachments }) => {
  const visible = useMemo(() => (attachments || []).filter((item) => item?.url).slice(0, 3), [attachments]);
  if (!visible.length) return null;
  return (
    <div className="mt-1.5 flex items-center gap-1.5 overflow-hidden">
      {visible.map((attachment, index) => {
        const isImage = isImageFileLike(attachment.url, attachment.name, attachment.mimeType);
        if (isImage) {
          return (
            <span key={`${attachment.url}-${index}`} className="block h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-black/10 dark:border-white/10">
              <ResilientImage src={attachment.url} alt={attachment.name || 'تصویر'} className="h-full w-full object-cover" />
            </span>
          );
        }
        if (isAudioNoteAttachment(attachment)) {
          return (
            <span
              key={`${attachment.url}-${index}`}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[rgba(var(--brand-300-rgb),0.55)] bg-[rgba(var(--brand-50-rgb),0.8)] px-2 text-[10.5px] font-semibold text-slate-800 dark:border-[rgba(var(--brand-400-rgb),0.3)] dark:bg-[rgba(var(--brand-500-rgb),0.15)] dark:text-slate-100"
            >
              <SoundOutlined className="text-[rgb(var(--brand-600-rgb))] dark:text-[rgb(var(--brand-300-rgb))]" />
              <span>صوت ضبط شده</span>
            </span>
          );
        }
        return (
          <FileExtensionTile key={`${attachment.url}-${index}`} fileName={attachment.name} url={attachment.url} mimeType={attachment.mimeType} compact className="h-9 w-12 shrink-0" />
        );
      })}
      {(attachments || []).length > visible.length ? (
        <span className="inline-flex h-7 items-center gap-0.5 rounded-md border border-black/10 px-1.5 text-[11px] text-gray-500 dark:border-white/10">
          <PaperClipOutlined />
          +{toPersianNumber(String((attachments || []).length - visible.length))}
        </span>
      ) : null}
    </div>
  );
});
OverlayAttachmentStrip.displayName = 'OverlayAttachmentStrip';

const InlineTaskActionsLoader: React.FC<{
  item: UiNotificationOverlayItem;
  onDone: () => void;
}> = ({ item, onDone }) => {
  const [task, setTask] = useState<any>(item.taskData || null);
  const [loading, setLoading] = useState(!item.taskData && Boolean(item.taskId));
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    if (item.taskData || !item.taskId) return;
    let cancelled = false;
    setLoading(true);
    setErrorText('');
    void (async () => {
      try {
        const { supabase } = await import('../../supabaseClient');
        const { data, error } = await supabase
          .from('tasks')
          .select('*')
          .eq('id', item.taskId)
          .maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        if (!data) {
          setErrorText('فعالیت پیدا نشد.');
        } else {
          setTask(data);
        }
      } catch (err: any) {
        if (!cancelled) setErrorText(toFaErrorMessage(err, 'بارگذاری فعالیت ناموفق بود.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [item.taskData, item.taskId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-1 text-xs text-gray-500">
        <Spin size="small" />
        <span>در حال بارگذاری اقدامات فعالیت...</span>
      </div>
    );
  }
  if (errorText || !task) {
    return <div className="py-1 text-xs text-red-500">{errorText || 'اطلاعات فعالیت در دسترس نیست.'}</div>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <React.Suspense fallback={<Spin size="small" />}>
        <TaskActionButtons
          task={task}
          size="small"
          modalZIndex={2147483120}
          onTaskUpdated={(nextTask) => {
            setTask(nextTask);
            onDone();
          }}
        />
      </React.Suspense>
    </div>
  );
};

const NotificationOverlayPanel: React.FC<OverlayPanelProps> = ({
  mode = 'notifications',
  anchorRect = null,
  onClose,
}) => {
  const location = useLocation();
  const tasks = useUploadTasks();
  const notifications = useUiNotificationOverlayItems();
  const overlayPagination = useUiNotificationOverlayPagination();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const isMobileViewport = !screens.md;

  const [viewportTick, setViewportTick] = useState(0);
  const liveCall = useCallOverlayVisible();
  const [showCall, setShowCall] = useState(liveCall);
  useEffect(() => { setShowCall(liveCall); }, [liveCall]);
  const callTab = liveCall && showCall && mode !== 'uploads';
  const [activeTab, setActiveTab] = useState<OverlayFilterTab>('all');
  const [replyItemId, setReplyItemId] = useState<string | null>(null);
  const [actionTaskItemId, setActionTaskItemId] = useState<string | null>(null);
  const [expandedBodyIds, setExpandedBodyIds] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);

  const isPublicExperience = isPublicOverlaySuppressedPath(location.pathname);

  useEffect(() => {
    const bump = () => setViewportTick((t) => t + 1);
    window.addEventListener('resize', bump);
    window.addEventListener('orientationchange', bump);
    return () => {
      window.removeEventListener('resize', bump);
      window.removeEventListener('orientationchange', bump);
    };
  }, []);

  const layout = useMemo(
    () => computeClampedPopoverPosition(anchorRect, isMobileViewport, mode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [anchorRect, isMobileViewport, mode, viewportTick],
  );

  const closePanel = () => {
    if (onClose) onClose();
    else setUiNotificationOverlayExpanded(false);
  };

  const tabCounts = useMemo(
    () => countNotificationOverlayTabs(notifications, 0),
    [notifications],
  );

  const filteredNotifications = useMemo(() => {
    if (mode === 'uploads') return EMPTY_ARRAY;
    if (activeTab === 'all') return notifications;
    return notifications.filter((item) => resolveNotificationTab(item) === activeTab);
  }, [activeTab, mode, notifications]);

  const filteredTasks = useMemo(
    () => (mode === 'uploads' ? tasks : EMPTY_ARRAY),
    [mode, tasks],
  );

  const renderedNotifications = usePresenceList(filteredNotifications, getNotificationId);
  const renderedTasks = usePresenceList(filteredTasks, getTaskId);

  const tabOptions = useMemo(() => ([
    { key: 'all', label: 'همه', icon: <NotificationOutlined />, count: tabCounts.all },
    { key: 'approvals', label: 'تاییدیه‌ها', icon: <AuditOutlined />, count: tabCounts.approvals },
    { key: 'agent', label: 'ایجنت‌ها', icon: <AiSparkleIcon className="h-3.5 w-3.5" />, count: tabCounts.agent },
    { key: 'groups', label: 'گروه‌ها', icon: <TeamOutlined />, count: tabCounts.groups },
    { key: 'internal', label: 'داخلی', icon: <UserOutlined />, count: tabCounts.internal },
    { key: 'activities', label: 'فعالیت', icon: <ThunderboltOutlined />, count: tabCounts.activities },
    { key: 'responsibilities', label: 'مسئولیت', icon: <BellOutlined />, count: tabCounts.responsibilities },
    { key: 'whatsapp', label: 'واتساپ', icon: <WhatsAppOutlined />, count: tabCounts.whatsapp },
    { key: 'instagram', label: 'اینستاگرام', icon: <InstagramOutlined />, count: tabCounts.instagram },
    { key: 'bot', label: 'بات', icon: <RobotOutlined />, count: tabCounts.bot },
    { key: 'sms', label: 'پیامک', icon: <MessageOutlined />, count: tabCounts.sms },
    { key: 'email', label: 'ایمیل', icon: <MailOutlined />, count: tabCounts.email },
    { key: 'voip', label: 'تماس', icon: <PhoneOutlined />, count: tabCounts.voip },
    { key: 'system', label: 'سیستم', icon: <BellOutlined />, count: tabCounts.system },
  ] as Array<{ key: OverlayFilterTab; label: string; icon: React.ReactNode; count: number }>), [tabCounts]);

  useEffect(() => {
    if (mode === 'uploads') return;
    if (activeTab !== 'all' && tabCounts[activeTab] === 0) {
      setActiveTab('all');
    }
  }, [activeTab, mode, tabCounts]);

  const uploadingCount = useMemo(() => tasks.filter((t) => t.status === 'uploading').length, [tasks]);

  if (isPublicExperience && mode !== 'uploads') return null;

  const listMaxHeight = Math.max(120, layout.maxHeight - (mode === 'uploads' ? 54 : 96));

  return (
    <div
      dir="rtl"
      className="taze-popover-panel fixed overflow-hidden rounded-2xl border"
      style={{
        zIndex: 2147483010,
        width: layout.width,
        left: layout.left,
        top: layout.top,
        bottom: layout.bottom,
        maxHeight: layout.maxHeight,
        background: token.colorBgElevated,
        borderColor: token.colorPrimary,
        boxShadow: '0 20px 44px rgb(0 0 0 / 0.26)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2"
        style={{
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
          background: token.colorPrimaryBg,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{ background: token.colorBgElevated, color: token.colorPrimary }}
          >
            {mode === 'uploads' ? <CloudUploadOutlined style={{ fontSize: 13 }} /> : <BellOutlined style={{ fontSize: 13 }} />}
          </span>
          <span className="truncate text-xs font-bold" style={{ color: token.colorTextHeading }}>
            {mode === 'uploads' ? 'آپلود فایل‌ها' : 'اعلان‌ها'}
          </span>
          <span
            className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-none text-white tabular-nums"
            style={{ background: token.colorPrimary }}
          >
            {toPersianNumber(String(mode === 'uploads' ? (uploadingCount || tasks.length) : notifications.length))}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          {mode !== 'uploads' ? <WebPushPermissionControl /> : null}
          <button
            type="button"
            onClick={closePanel}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-opacity hover:opacity-80"
            style={{ color: token.colorTextSecondary }}
            aria-label="کوچک کردن پنجره"
          >
            <MinusOutlined style={{ fontSize: 12 }} />
          </button>
        </div>
      </div>

      {/* Category Tabs (notifications mode) */}
      {mode !== 'uploads' ? (
        <div
          className="taze-no-scrollbar overflow-x-auto px-2.5 py-1.5"
          style={{ borderBottom: `1px solid ${token.colorBorderSecondary}` }}
        >
          <div className="flex min-w-max items-center gap-1.5">
            {liveCall && <button type="button" aria-pressed={callTab} onClick={() => setShowCall(true)}
              className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${callTab ? 'bg-green-700 text-white' : 'text-green-600'}`}>
              <PhoneOutlined /> تماس فعال
            </button>}
            {tabOptions.filter((tab) => tab.key === 'all' || tab.key === 'internal' || tab.count > 0).map((tab) => {
              const isActive = !callTab && tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => { setShowCall(false); setActiveTab(tab.key); }}
                  className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                  style={{
                    borderColor: isActive ? token.colorPrimary : token.colorBorderSecondary,
                    background: isActive ? token.colorPrimaryBg : token.colorFillTertiary,
                    color: isActive ? token.colorPrimary : token.colorTextSecondary,
                  }}
                >
                  <span className="text-xs leading-none">{tab.icon}</span>
                  <span>{tab.label}</span>
                  <Badge
                    count={tab.count > 0 ? toPersianNumber(String(tab.count)) : 0}
                    size="small"
                    color={isActive ? token.colorPrimary : token.colorTextTertiary}
                    styles={{ indicator: { boxShadow: 'none' } }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {mode !== 'uploads' && !callTab ? <DeviceNotificationPromptBanner /> : null}

      {/* Scrollable Body */}
      <div
        className="overflow-y-auto p-2"
        style={{
          maxHeight: listMaxHeight,
          scrollbarGutter: 'stable',
          overscrollBehavior: 'contain',
        }}
        onScroll={(event) => {
          if (mode === 'uploads') return;
          const node = event.currentTarget;
          if (
            overlayPagination.hasMore
            && !overlayPagination.loading
            && node.scrollHeight - node.scrollTop - node.clientHeight < 64
          ) {
            overlayPagination.loadMore?.();
          }
        }}
      >
        {callTab ? <div ref={setCallOverlayTarget} /> : mode !== 'uploads' ? (
          <div className="flex flex-col gap-1.5">
            {renderedNotifications.map((entry) => {
              const item = entry.item;
              const channelMeta = getItemChannelMeta(item, token.colorPrimary, token.colorSuccess, token.colorError);
              const compactTime = formatCompactPersianDateTime(item.createdAt);
              const isBodyExpanded = Boolean(expandedBodyIds[item.id]);
              const isTask = item.kind === 'task' && Boolean(item.taskId);
              const groupedCount = Math.max(1, Number(item.groupedCount || 1));
              const isGrouped = groupedCount > 1;
              const groupedUnitLabel = item.kind === 'voip_call' ? 'تماس' : item.kind === 'email' ? 'ایمیل' : 'پیام';

              return (
                <div
                  key={entry.id}
                  className={`transform-gpu overflow-hidden transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${getPresenceClassName(entry.phase)}`}
                >
                  <div
                    className="rounded-xl border px-2.5 py-2 transition-colors"
                    style={{
                      borderColor: token.colorBorderSecondary,
                      background: token.colorFillTertiary,
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={item.onOpen}
                        className="relative mt-0.5 shrink-0"
                        aria-label={item.title}
                      >
                        <ProfileAvatar
                          size={28}
                          src={item.avatarUrl || null}
                          name={item.avatarName || item.title}
                          fallback={channelMeta.icon}
                          preset="avatar"
                          preload={Boolean(item.avatarUrl)}
                          style={{
                            color: channelMeta.color,
                            background: token.colorBgElevated,
                          }}
                        />
                        <span
                          className="absolute -bottom-0.5 -left-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full text-white"
                          style={{
                            background: channelMeta.color,
                            border: `1.5px solid ${token.colorBgElevated}`,
                          }}
                        >
                          {item.groupKey?.startsWith('internal_group:') ? <TeamOutlined aria-label="گروه داخلی" /> : channelMeta.icon}
                        </span>
                      </button>

                      <div className="min-w-0 flex-1 text-right">
                        <button type="button" onClick={item.onOpen} className="w-full text-right">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-xs font-semibold leading-4" style={{ color: token.colorTextHeading }}>
                                {item.title}
                              </span>
                              {isGrouped ? (
                                <span
                                  className="inline-flex h-4 shrink-0 items-center rounded-full px-1.5 text-[10px] font-bold leading-none tabular-nums"
                                  style={{
                                    background: token.colorPrimaryBg,
                                    color: token.colorPrimary,
                                  }}
                                >
                                  {toPersianNumber(String(groupedCount))} {groupedUnitLabel}
                                </span>
                              ) : null}
                            </span>
                            {compactTime ? (
                              <span className="shrink-0 text-[11px] leading-4 tabular-nums" style={{ color: token.colorTextTertiary }}>
                                {compactTime}
                              </span>
                            ) : null}
                          </div>
                          {item.subtitle ? (
                            <div className="truncate text-[11px] leading-4" style={{ color: token.colorTextTertiary }}>
                              {item.subtitle}
                            </div>
                          ) : null}
                        </button>

                        <div className="mt-0.5 flex items-end justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandedBodyIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                            className={`min-w-0 flex-1 text-right text-xs leading-4 ${isBodyExpanded ? '' : 'line-clamp-1'}`}
                            style={{ color: token.colorTextSecondary }}
                          >
                            {item.body}
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {item.linkAction && (
                              <button type="button" onClick={item.linkAction.open}
                                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                                <LinkOutlined />{item.linkAction.label}
                              </button>
                            )}
                            {item.onReply ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionTaskItemId(null);
                                  setReplyItemId((cur) => (cur === item.id ? null : item.id));
                                  setReplyText('');
                                }}
                                className="inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors"
                                style={{
                                  borderColor: replyItemId === item.id ? token.colorPrimary : token.colorBorderSecondary,
                                  background: replyItemId === item.id ? token.colorPrimaryBg : token.colorBgElevated,
                                  color: token.colorPrimary,
                                }}
                              >
                                <RollbackOutlined style={{ fontSize: 10 }} />
                                پاسخ
                              </button>
                            ) : null}
                            {item.onApprove ? (
                              <button
                                type="button"
                                onClick={() => { void item.onApprove?.(); }}
                                className="inline-flex h-5 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-1.5 text-[11px] font-semibold text-emerald-700 transition-opacity hover:opacity-85 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                              >
                                <CheckOutlined style={{ fontSize: 10 }} />
                                تایید
                              </button>
                            ) : null}
                            {isTask || item.onCallback || item.callbackPhone ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyItemId(null);
                                  if (!isTask && !item.callbackPhone && item.onCallback) { item.onCallback(); return; }
                                  setActionTaskItemId((cur) => (cur === item.id ? null : item.id));
                                }}
                                className="inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors"
                                style={{
                                  borderColor: actionTaskItemId === item.id ? token.colorPrimary : token.colorBorderSecondary,
                                  background: actionTaskItemId === item.id ? token.colorPrimaryBg : token.colorBgElevated,
                                  color: token.colorPrimary,
                                }}
                              >
                                <ThunderboltOutlined style={{ fontSize: 10 }} />
                                اقدام
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setExpandedBodyIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                              className="flex h-5 w-5 items-center justify-center rounded-md border transition-opacity hover:opacity-80"
                              style={{
                                borderColor: isBodyExpanded ? token.colorPrimary : token.colorBorderSecondary,
                                background: isBodyExpanded ? token.colorPrimaryBg : token.colorBgElevated,
                                color: isBodyExpanded ? token.colorPrimary : token.colorTextTertiary,
                              }}
                              aria-label={isBodyExpanded ? 'بستن متن کامل اعلان' : 'نمایش متن کامل اعلان'}
                              aria-expanded={isBodyExpanded}
                            >
                              <DownOutlined
                                style={{
                                  fontSize: 9,
                                  transform: isBodyExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                  transition: 'transform 160ms ease',
                                }}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => dismissUiNotificationOverlayItem(item.id)}
                              className="flex h-5 w-5 items-center justify-center rounded-md border transition-opacity hover:opacity-80"
                              style={{
                                borderColor: token.colorBorderSecondary,
                                background: token.colorBgElevated,
                                color: token.colorTextTertiary,
                              }}
                              aria-label={isGrouped ? 'بستن و خواندن همه پیام‌های این گفتگو' : 'بستن اعلان'}
                              title={isGrouped ? 'بستن و خواندن همه پیام‌های این گفتگو' : 'بستن اعلان'}
                            >
                              <CloseOutlined style={{ fontSize: 10 }} />
                            </button>
                          </div>
                        </div>

                        {isBodyExpanded && isGrouped && (item.groupedItems?.length || 0) > 1 ? (
                          <div
                            className="mt-2 max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2"
                            style={{
                              borderColor: token.colorBorderSecondary,
                              background: token.colorBgElevated,
                            }}
                          >
                            {item.groupedItems?.map((subItem) => (
                              <div
                                key={subItem.id}
                                className="border-b pb-1.5 last:border-b-0 last:pb-0"
                                style={{ borderColor: token.colorBorderSecondary }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[10.5px] font-semibold" style={{ color: token.colorTextHeading }}>
                                    {subItem.subtitle || item.title}
                                  </span>
                                  {subItem.createdAt ? (
                                    <span className="shrink-0 text-[10px] tabular-nums" style={{ color: token.colorTextTertiary }}>
                                      {formatCompactPersianDateTime(subItem.createdAt)}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 whitespace-pre-wrap text-[11px] leading-4" style={{ color: token.colorTextSecondary }}>
                                  {subItem.body}
                                </div>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={item.onOpen}
                              className="mt-1 inline-flex items-center text-[11px] font-semibold hover:opacity-80"
                              style={{ color: token.colorPrimary }}
                            >
                              باز کردن گفتگو
                            </button>
                          </div>
                        ) : null}

                        <OverlayAttachmentStrip attachments={item.attachments} />
                        {item.hasAttachments && (!item.attachments || item.attachments.length === 0) ? (
                          <div className="mt-1 text-[11px]" style={{ color: token.colorTextTertiary }}>
                            دارای پیوست
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Inline Task Quick Actions */}
                    {isTask && actionTaskItemId === item.id ? (
                      <div className="mt-2 border-t pt-1.5" style={{ borderColor: token.colorBorderSecondary }}>
                        <InlineTaskActionsLoader
                          item={item}
                          onDone={() => {
                            setActionTaskItemId(null);
                            removeUiNotificationOverlayItem(item.id);
                          }}
                        />
                      </div>
                    ) : null}

                    {/* Inline Missed-Call Callback Actions (opens dialer only, never auto-dials) */}
                    {!isTask && item.callbackPhone && actionTaskItemId === item.id ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-1.5" style={{ borderColor: token.colorBorderSecondary }}>
                        <Button
                          size="small"
                          type="primary"
                          icon={<PhoneOutlined />}
                          onClick={() => {
                            setActionTaskItemId(null);
                            window.dispatchEvent(new CustomEvent('taze:open-voip-dialer', {
                              detail: {
                                phone: item.callbackPhone,
                                contact: item.callbackContactName
                                  ? {
                                    title: item.callbackContactName,
                                    moduleId: item.callbackModuleId || undefined,
                                    recordId: item.callbackRecordId || undefined,
                                  }
                                  : null,
                              },
                            }));
                          }}
                        >
                          تماس از داخل برنامه
                        </Button>
                        <Button
                          size="small"
                          icon={<PhoneOutlined />}
                          href={`tel:${String(item.callbackPhone).replace(/[^\d+]/g, '')}`}
                        >
                          تماس از خط شخصی
                        </Button>
                      </div>
                    ) : null}

                    {/* Inline Quick Reply */}
                    {replyItemId === item.id && item.onReply ? (
                      <div className="mt-2 flex items-end gap-1.5 border-t pt-2" style={{ borderColor: token.colorBorderSecondary }}>
                        <Input.TextArea
                          autoFocus
                          value={replyText}
                          onChange={(event) => setReplyText(event.target.value)}
                          autoSize={{ minRows: 1, maxRows: 3 }}
                          placeholder="پاسخ سریع..."
                          className="text-xs"
                        />
                        <Button
                          type="primary"
                          size="small"
                          shape="circle"
                          icon={<SendOutlined />}
                          loading={replySending}
                          disabled={!replyText.trim()}
                          aria-label="ارسال پاسخ"
                          onClick={async () => {
                            const text = replyText.trim();
                            if (!text || replySending) return;
                            setReplySending(true);
                            try {
                              await item.onReply?.(text);
                              removeUiNotificationOverlayItem(item.id);
                              setReplyItemId(null);
                              setReplyText('');
                              message.success('پاسخ ارسال شد.');
                            } catch (error) {
                              message.error(toFaErrorMessage(error as any, 'ارسال پاسخ ناموفق بود.'));
                            } finally {
                              setReplySending(false);
                            }
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {overlayPagination.hasMore ? (
              <div className="flex justify-center pt-1">
                <Button
                  size="small"
                  type="text"
                  icon={overlayPagination.loading ? undefined : <DownOutlined />}
                  loading={overlayPagination.loading}
                  onClick={() => overlayPagination.loadMore?.()}
                  className="text-xs"
                >
                  بارگذاری اعلان‌های بیشتر
                </Button>
              </div>
            ) : null}

            {renderedNotifications.length === 0 ? (
              <div className="py-6 text-center text-xs" style={{ color: token.colorTextTertiary }}>
                اعلان تازه‌ای در این بخش وجود ندارد.
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {renderedTasks.map((entry) => {
              const task = entry.item;
              const meta = statusMeta[task.status];
              const canCancel = task.status === 'uploading';
              const canRetry = task.status === 'error' || task.status === 'canceled';
              const accent = task.status === 'error'
                ? token.colorError
                : task.status === 'success'
                  ? token.colorSuccess
                  : token.colorPrimary;
              return (
                <div
                  key={entry.id}
                  className={`rounded-xl border px-2.5 py-2 transition-[opacity,transform] duration-150 ${getPresenceClassName(entry.phase)}`}
                  style={{
                    borderColor: token.colorBorderSecondary,
                    background: token.colorFillTertiary,
                  }}
                >
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="shrink-0 text-sm" style={{ color: accent }}>{meta.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold" style={{ color: token.colorTextHeading }}>
                        {task.name}
                      </div>
                      <div className="flex items-center gap-2 text-[11px]" style={{ color: token.colorTextSecondary }}>
                        <span>{meta.label}</span>
                        {task.detail ? <span className="truncate">{task.detail}</span> : null}
                      </div>
                    </div>
                    {canRetry ? (
                      <button
                        type="button"
                        onClick={() => retryUploadTask(task.id)}
                        className="flex h-6 w-6 items-center justify-center rounded-md hover:opacity-80"
                        style={{ color: token.colorPrimary }}
                        aria-label="تلاش دوباره"
                      >
                        <ReloadOutlined style={{ fontSize: 12 }} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => cancelUploadTask(task.id)}
                      className="flex h-6 w-6 items-center justify-center rounded-md hover:opacity-80"
                      style={{ color: token.colorTextTertiary }}
                      aria-label={canCancel ? 'لغو آپلود' : 'بستن'}
                    >
                      <CloseOutlined style={{ fontSize: 11 }} />
                    </button>
                  </div>
                  <Progress
                    percent={task.progress}
                    showInfo={false}
                    strokeColor={accent}
                    trailColor={token.colorFillSecondary}
                    size="small"
                    status={task.status === 'error' ? 'exception' : task.status === 'success' ? 'success' : 'active'}
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums" style={{ color: token.colorTextSecondary }}>
                    <span dir="ltr">{formatBytes(task.loaded)} / {formatBytes(task.total)}</span>
                    <span>{task.total > 0 ? `${toPersianNumber(String(task.progress))}٪` : meta.label}</span>
                  </div>
                  {task.errorMessage && task.status !== 'uploading' ? (
                    <div className="mt-1 line-clamp-2 text-[11px]" style={{ color: task.status === 'error' ? token.colorError : token.colorTextTertiary }}>
                      {task.errorMessage}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {renderedTasks.length === 0 ? (
              <div className="py-6 text-center text-xs" style={{ color: token.colorTextTertiary }}>
                آپلود فعالی در صف نیست.
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};

export default NotificationOverlayPanel;
