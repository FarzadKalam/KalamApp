import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PhoneFilled } from '@ant-design/icons';
import { useCallOverlayVisible } from '../utils/voipCallOverlay';
import theme from 'antd/es/theme';
import Grid from 'antd/es/grid';
import { useUploadTasks } from '../utils/uploadProgressStore';
import {
  claimFreshOverlayAnnouncements,
  loadFloatingOrbPosition,
  saveFloatingOrbPosition,
  setUiNotificationOverlayExpanded,
  tryAutoOpenUiNotificationOverlayOnce,
  useUiNotificationOverlayExpanded,
  useUiNotificationOverlayItems,
  useUiNotificationOverlayUnreadSummary,
  type FloatingOrbKind,
  type FloatingOrbPosition,
} from '../utils/uiNotificationOverlayStore';
import { appFeedback } from '../utils/appFeedback';
import { toPersianNumber } from '../utils/persianNumberFormatter';
import { isPublicOverlaySuppressedPath } from '../utils/publicOverlay';
import { FEEDBACK_POLICY } from '../utils/feedbackPolicy';
import './notifications/notificationOverlay.css';

const NotificationOverlayPanel = lazy(() => import('./notifications/NotificationOverlayPanel'));

type OverlayPanelMode = 'notifications' | 'uploads';

const ORB_EDGE_MARGIN = 12;
const ORB_TOP_MIN_CLEARANCE = 60;
const ORB_DRAG_THRESHOLD_PX = 6;

const getMobileBottomBase = () => {
  if (typeof window === 'undefined') return 78;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-mobile-footer-height').trim();
  const parsed = Number.parseFloat(raw);
  return (Number.isFinite(parsed) && parsed > 0 ? parsed : 64) + 14;
};

const getDesktopSidebarInset = () => {
  if (typeof window === 'undefined') return 16;
  const rail = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--workspace-sidebar-rail-width').trim()) || 80;
  const sider = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-main-sider-width').trim()) || 0;
  return Math.max(rail, sider) + 16;
};

const BellOrbSvg: React.FC<{ color: string; animate: boolean }> = ({ color, animate }) => (
  <svg
    width="23"
    height="23"
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={animate ? 'taze-bell-wiggle' : undefined}
    aria-hidden="true"
  >
    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v6A2.5 2.5 0 0 1 17.5 15H10l-4.2 3.6c-.5.4-1.3.05-1.3-.62V15A2.5 2.5 0 0 1 4 12.5z" />
    <path d="M8.5 8.2h7" />
    <path d="M8.5 11.4h4.5" />
    <circle cx="19" cy="5" r="2.2" fill={color} stroke="none" />
  </svg>
);

const UploadOrbSvg: React.FC<{ color: string; state: 'uploading' | 'success' | 'error' }> = ({ color, state }) => {
  if (state === 'success') {
    return (
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    );
  }
  if (state === 'error') {
    return (
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4" />
        <path d="M12 16h.01" />
      </svg>
    );
  }
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <g className="taze-upload-arrow">
        <path d="M12 12v9" />
        <path d="m16 16-4-4-4 4" />
      </g>
    </svg>
  );
};

interface DraggableOrbProps {
  kind: FloatingOrbKind;
  isMobile: boolean;
  ariaLabel: string;
  ariaExpanded: boolean;
  onActivate: () => void;
  onAnchorChange?: (rect: DOMRect | null) => void;
  orbRef: React.RefObject<HTMLButtonElement | null>;
  defaultOffsetIndex?: number;
  children: React.ReactNode;
}

const DraggableFloatingOrb: React.FC<DraggableOrbProps> = ({
  kind,
  isMobile,
  ariaLabel,
  ariaExpanded,
  onActivate,
  onAnchorChange,
  orbRef,
  defaultOffsetIndex = 0,
  children,
}) => {
  const defaultPos = useMemo<FloatingOrbPosition>(() => {
    const baseBottom = isMobile ? getMobileBottomBase() : 20;
    return { side: 'right', bottom: baseBottom + defaultOffsetIndex * 72 };
  }, [defaultOffsetIndex, isMobile]);

  const [position, setPosition] = useState<FloatingOrbPosition>(() => loadFloatingOrbPosition(kind, defaultPos));
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [dragCoords, setDragCoords] = useState<{ left: number; bottom: number } | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origBottom: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    setPosition(loadFloatingOrbPosition(kind, defaultPos));
  }, [defaultPos, kind]);

  const reportAnchor = useCallback(() => {
    if (orbRef.current && onAnchorChange) {
      onAnchorChange(orbRef.current.getBoundingClientRect());
    }
  }, [onAnchorChange, orbRef]);

  useEffect(() => {
    if (!onAnchorChange) return;
    const handleResize = () => {
      setPosition((prev) => {
        const minBottom = isMobile ? getMobileBottomBase() : 16;
        const maxBottom = Math.max(minBottom, (typeof window !== 'undefined' ? window.innerHeight : 800) - 82);
        return { ...prev, bottom: Math.max(minBottom, Math.min(maxBottom, prev.bottom)) };
      });
      window.requestAnimationFrame(reportAnchor);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [isMobile, onAnchorChange, reportAnchor]);

  const edgeInset = (side: 'left' | 'right') => {
    if (isMobile) return ORB_EDGE_MARGIN;
    return side === 'right' ? getDesktopSidebarInset() : ORB_EDGE_MARGIN;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const el = orbRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origLeft: rect.left,
      origBottom: window.innerHeight - rect.bottom,
      moved: false,
    };
    el.setPointerCapture?.(event.pointerId);
    setSnapping(false);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) > ORB_DRAG_THRESHOLD_PX) {
      state.moved = true;
      setDragging(true);
    }
    if (!state.moved) return;
    const width = orbRef.current?.offsetWidth || 56;
    const height = orbRef.current?.offsetHeight || 60;
    const maxLeft = Math.max(ORB_EDGE_MARGIN, window.innerWidth - width - ORB_EDGE_MARGIN);
    const minBottom = isMobile ? getMobileBottomBase() : ORB_EDGE_MARGIN;
    const maxBottom = Math.max(minBottom, window.innerHeight - height - ORB_TOP_MIN_CLEARANCE);
    setDragCoords({
      left: Math.max(ORB_EDGE_MARGIN, Math.min(maxLeft, state.origLeft + dx)),
      bottom: Math.max(minBottom, Math.min(maxBottom, state.origBottom - dy)),
    });
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    orbRef.current?.releasePointerCapture?.(event.pointerId);
    dragStateRef.current = null;
    setDragging(false);

    if (!state.moved) {
      suppressNextClickRef.current = true;
      setDragCoords(null);
      reportAnchor();
      onActivate();
      return;
    }

    suppressNextClickRef.current = true;
    const rect = orbRef.current?.getBoundingClientRect();
    const centerX = rect ? rect.left + rect.width / 2 : event.clientX;
    const nextSide: 'left' | 'right' = centerX < window.innerWidth / 2 ? 'left' : 'right';
    const minBottom = isMobile ? getMobileBottomBase() : ORB_EDGE_MARGIN;
    const height = rect?.height || 60;
    const maxBottom = Math.max(minBottom, window.innerHeight - height - ORB_TOP_MIN_CLEARANCE);
    const nextBottom = dragCoords
      ? Math.max(minBottom, Math.min(maxBottom, dragCoords.bottom))
      : position.bottom;
    const nextPos: FloatingOrbPosition = { side: nextSide, bottom: Math.round(nextBottom) };
    setSnapping(true);
    setDragCoords(null);
    setPosition(nextPos);
    saveFloatingOrbPosition(kind, nextPos);
    window.setTimeout(() => {
      setSnapping(false);
      reportAnchor();
    }, 260);
  };

  const style: React.CSSProperties = dragCoords
    ? { left: dragCoords.left, right: 'auto', bottom: dragCoords.bottom }
    : position.side === 'left'
      ? { left: edgeInset('left'), right: 'auto', bottom: position.bottom }
      : { right: edgeInset('right'), left: 'auto', bottom: position.bottom };

  return (
    <button
      ref={orbRef as React.RefObject<HTMLButtonElement>}
      type="button"
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        reportAnchor();
        onActivate();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          reportAnchor();
          onActivate();
        }
      }}
      className={`taze-floating-orb${dragging ? ' is-dragging' : ''}${snapping ? ' is-snapping' : ''}`}
      style={style}
    >
      {children}
    </button>
  );
};

const UploadProgressOverlay = () => {
  const { pathname } = useLocation();
  const tasks = useUploadTasks();
  const liveCall = useCallOverlayVisible();
  const items = useUiNotificationOverlayItems();
  const unreadSummary = useUiNotificationOverlayUnreadSummary();
  const expanded = useUiNotificationOverlayExpanded();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const suppressed = isPublicOverlaySuppressedPath(pathname);

  const bellOrbRef = useRef<HTMLButtonElement | null>(null);
  const uploadOrbRef = useRef<HTMLButtonElement | null>(null);
  const seenUploadingTaskIdsRef = useRef<Set<string>>(new Set());
  const [panelMode, setPanelMode] = useState<OverlayPanelMode>('notifications');
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  // Auto-open the upload popover immediately whenever a new upload starts (including public web forms).
  useEffect(() => {
    const uploadingIds = tasks.filter((task) => task.status === 'uploading').map((task) => task.id);
    const hasFreshUpload = uploadingIds.some((id) => !seenUploadingTaskIdsRef.current.has(id));
    uploadingIds.forEach((id) => seenUploadingTaskIdsRef.current.add(id));
    const currentIdSet = new Set(tasks.map((task) => task.id));
    seenUploadingTaskIdsRef.current.forEach((id) => {
      if (!currentIdSet.has(id)) seenUploadingTaskIdsRef.current.delete(id);
    });
    if (hasFreshUpload) {
      setPanelMode('uploads');
      setUiNotificationOverlayExpanded(true);
      window.requestAnimationFrame(() => {
        setAnchorRect(uploadOrbRef.current?.getBoundingClientRect() || null);
      });
    }
  }, [tasks]);

  // Auto-open notifications once per browser session when the user first receives items.
  useEffect(() => {
    if (suppressed || !items.length) return;
    const opened = tryAutoOpenUiNotificationOverlayOnce();
    if (opened) {
      setPanelMode('notifications');
      window.requestAnimationFrame(() => {
        setAnchorRect(bellOrbRef.current?.getBoundingClientRect() || null);
      });
    }
  }, [items.length, suppressed]);

  useEffect(() => {
    if (suppressed || expanded || !items.length) return;
    const timer = setTimeout(() => {
      const fresh = claimFreshOverlayAnnouncements(items);
      if (!fresh.length) return;
      const singleGroupedCount = fresh.length === 1 ? Math.max(1, Number(fresh[0].groupedCount || 1)) : 1;
      appFeedback.info({
        title: fresh.length > 1
          ? `${toPersianNumber(String(fresh.length))} گفتگوی تازه`
          : singleGroupedCount > 1
            ? `${fresh[0].title} (${toPersianNumber(String(singleGroupedCount))} پیام)`
            : fresh[0].title,
        key: 'notification-heads-up',
        durationMs: FEEDBACK_POLICY.notificationHeadsUpMs,
        actions: [{
          key: 'open-notifications',
          label: 'مشاهدهٔ اعلان‌ها',
          onClick: () => {
            setPanelMode('notifications');
            setAnchorRect(bellOrbRef.current?.getBoundingClientRect() || null);
            setUiNotificationOverlayExpanded(true);
          },
        }],
      });
    }, FEEDBACK_POLICY.announcementDebounceMs);
    return () => clearTimeout(timer);
  }, [items, expanded, suppressed]);

  // If uploads finish while upload popover is open, collapse cleanly.
  useEffect(() => {
    if (expanded && panelMode === 'uploads' && tasks.length === 0) {
      setUiNotificationOverlayExpanded(false);
    }
  }, [expanded, panelMode, tasks.length]);

  const overlayMessageTotal = useMemo(
    () => items.reduce((sum, item) => sum + Math.max(1, Number(item.groupedCount || 1)), 0),
    [items],
  );
  const centralTotal = unreadSummary.ready
    ? ((unreadSummary.notifyCommunicationUnread ?? unreadSummary.communicationUnread) + unreadSummary.alertsUnread + items.filter((item) => item.kind === 'email').length)
    : overlayMessageTotal;
  const effectiveUnread = Math.max(centralTotal, overlayMessageTotal);
  const bellCountText = effectiveUnread > 99 ? '۹۹+' : toPersianNumber(String(effectiveUnread));

  const uploadSummary = useMemo(() => {
    if (!tasks.length) return { percent: 0, state: 'uploading' as const, activeCount: 0, label: '' };
    const uploadingTasks = tasks.filter((task) => task.status === 'uploading');
    const hasError = tasks.some((task) => task.status === 'error');
    const allSuccess = tasks.every((task) => task.status === 'success');
    const totalBytes = uploadingTasks.reduce((sum, task) => sum + (Number.isFinite(task.total) && task.total > 0 ? task.total : 0), 0);
    const loadedBytes = uploadingTasks.reduce((sum, task) => sum + (Number.isFinite(task.loaded) && task.loaded > 0 ? task.loaded : 0), 0);
    const percent = uploadingTasks.length > 0
      ? (totalBytes > 0
        ? Math.max(0, Math.min(100, Math.round((loadedBytes / totalBytes) * 100)))
        : Math.round(uploadingTasks.reduce((sum, task) => sum + (task.progress || 0), 0) / uploadingTasks.length))
      : allSuccess ? 100 : Math.round(tasks.reduce((sum, task) => sum + (task.progress || 0), 0) / tasks.length);
    const state = allSuccess ? 'success' as const : (hasError && uploadingTasks.length === 0 ? 'error' as const : 'uploading' as const);
    const label = state === 'success' ? 'تکمیل' : state === 'error' ? 'خطا' : `${toPersianNumber(String(percent))}٪`;
    return { percent, state, activeCount: uploadingTasks.length, label };
  }, [tasks]);

  const handleOpenNotifications = useCallback(() => {
    setAnchorRect(bellOrbRef.current?.getBoundingClientRect() || null);
    if (expanded && panelMode === 'notifications') {
      setUiNotificationOverlayExpanded(false);
      return;
    }
    setPanelMode('notifications');
    setUiNotificationOverlayExpanded(true);
  }, [expanded, panelMode]);

  const handleOpenUploads = useCallback(() => {
    setAnchorRect(uploadOrbRef.current?.getBoundingClientRect() || null);
    if (expanded && panelMode === 'uploads') {
      setUiNotificationOverlayExpanded(false);
      return;
    }
    setPanelMode('uploads');
    setUiNotificationOverlayExpanded(true);
  }, [expanded, panelMode]);

  const showBellOrb = !suppressed && (liveCall || items.length > 0 || (expanded && panelMode !== 'uploads'));
  const showUploadOrb = tasks.length > 0;
  const showPanel = expanded && (!suppressed || (panelMode === 'uploads' && tasks.length > 0));
  if (!showBellOrb && !showUploadOrb) return null;

  const uploadAccentColor = uploadSummary.state === 'error'
    ? token.colorError
    : uploadSummary.state === 'success'
      ? token.colorSuccess
      : token.colorPrimary;

  return (
    <div dir="rtl">
      {showBellOrb ? (
        <DraggableFloatingOrb
          kind="bell"
          isMobile={isMobile}
          ariaLabel={liveCall ? "نمایش تماس فعال" : "نمایش اعلان‌ها"}
          ariaExpanded={expanded && panelMode === 'notifications'}
          onActivate={handleOpenNotifications}
          onAnchorChange={(rect) => { if (panelMode === 'notifications') setAnchorRect(rect); }}
          orbRef={bellOrbRef}
        >
          <span
            className={`taze-floating-orb-surface${liveCall ? ' animate-pulse' : ''}`}
            style={{
              background: liveCall ? '#15803d' : token.colorBgElevated,
              borderColor: liveCall ? '#22c55e' : effectiveUnread > 0 ? token.colorPrimary : token.colorBorderSecondary,
              boxShadow: liveCall ? '0 0 0 4px rgba(34,197,94,0.28)' : undefined,
            }}
          >
            {liveCall ? <PhoneFilled className="text-xl text-white" /> : <BellOrbSvg
              color={effectiveUnread > 0 ? token.colorPrimary : token.colorTextSecondary}
              animate={effectiveUnread > 0 && !expanded}
            />}
          </span>
          {!liveCall ? (
            <span
              className="taze-floating-orb-badge"
              style={{
                background: effectiveUnread > 0 ? token.colorPrimary : token.colorBgElevated,
                color: effectiveUnread > 0 ? '#ffffff' : token.colorTextSecondary,
                borderColor: effectiveUnread > 0 ? token.colorBgElevated : token.colorBorderSecondary,
              }}
            >
              {bellCountText}
            </span>
          ) : null}
        </DraggableFloatingOrb>
      ) : null}

      {showUploadOrb ? (
        <DraggableFloatingOrb
          kind="upload"
          isMobile={isMobile}
          ariaLabel="نمایش آپلودها"
          ariaExpanded={expanded && panelMode === 'uploads'}
          onActivate={handleOpenUploads}
          onAnchorChange={(rect) => { if (panelMode === 'uploads') setAnchorRect(rect); }}
          orbRef={uploadOrbRef}
          defaultOffsetIndex={showBellOrb ? 1 : 0}
        >
          <span className="relative inline-flex">
            <span
              className="taze-floating-orb-surface"
              style={{
                background: token.colorBgElevated,
                borderColor: uploadAccentColor,
              }}
            >
              <UploadOrbSvg color={uploadAccentColor} state={uploadSummary.state} />
            </span>
            {tasks.length > 1 ? (
              <span
                className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white"
                style={{
                  background: uploadAccentColor,
                  border: `1.5px solid ${token.colorBgElevated}`,
                }}
              >
                {toPersianNumber(String(tasks.length))}
              </span>
            ) : null}
          </span>
          <span
            className="taze-floating-upload-badge"
            style={{
              background: uploadSummary.state === 'success' ? token.colorSuccess : token.colorBgElevated,
              borderColor: uploadSummary.state === 'success' ? token.colorSuccess : uploadAccentColor,
              color: uploadSummary.state === 'success' ? '#ffffff' : uploadAccentColor,
            }}
          >
            <span className="text-[10px] font-bold leading-none tabular-nums">
              {uploadSummary.label}
            </span>
            {uploadSummary.state !== 'success' ? (
              <span className="taze-floating-upload-track" style={{ background: token.colorFillSecondary }}>
                <span
                  className={`taze-floating-upload-fill block${uploadSummary.state === 'uploading' ? ' is-active' : ''}`}
                  style={{
                    width: `${uploadSummary.percent}%`,
                    backgroundColor: uploadAccentColor,
                  }}
                />
              </span>
            ) : null}
          </span>
        </DraggableFloatingOrb>
      ) : null}

      {showPanel ? (
        <Suspense fallback={null}>
          <NotificationOverlayPanel
            mode={suppressed ? 'uploads' : panelMode}
            anchorRect={anchorRect}
            onClose={() => setUiNotificationOverlayExpanded(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
};

export default UploadProgressOverlay;
