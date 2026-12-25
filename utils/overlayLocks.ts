const isElementVisible = (element: Element) => {
  if (typeof window === 'undefined') return false;
  const node = element as HTMLElement;
  const style = window.getComputedStyle(node);
  if (
    style.display === 'none'
    || style.visibility === 'hidden'
    || style.opacity === '0'
    || style.pointerEvents === 'none'
  ) {
    return false;
  }
  if (node.getAttribute('aria-hidden') === 'true') return false;
  const rect = node.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};

const isLeavingOverlay = (node: HTMLElement) => {
  const cls = String(node.className || '');
  if (/\b(?:leave|leave-active|leave-start)\b/.test(cls)) return true;
  if (node.querySelector('.ant-zoom-leave, .ant-fade-leave, .ant-move-left-leave, .ant-move-right-leave')) {
    return true;
  }
  return false;
};

const hasVisibleBlockingOverlay = () => {
  if (typeof document === 'undefined') return false;
  // Check active Drawer wrappers and Modal wraps while ignoring portals that are
  // hidden, aria-hidden, pointer-events: none, or stuck mid-leave animation.
  return Array.from(document.querySelectorAll('.ant-drawer-open, .ant-modal-wrap'))
    .some((element) => {
      const node = element as HTMLElement;
      if (node.getAttribute('aria-hidden') === 'true') return false;
      if (isLeavingOverlay(node)) return false;
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
        return false;
      }
      if (node.classList.contains('ant-drawer-open')) {
        const mask = node.querySelector<HTMLElement>('.ant-drawer-mask');
        const panel = node.querySelector<HTMLElement>('.ant-drawer-content-wrapper');
        if (mask || panel) {
          const maskStyle = mask ? window.getComputedStyle(mask) : null;
          const panelStyle = panel ? window.getComputedStyle(panel) : null;
          const maskInert = !mask || !maskStyle || maskStyle.display === 'none' || maskStyle.visibility === 'hidden' || maskStyle.pointerEvents === 'none';
          const panelInert = !panel || !panelStyle || panelStyle.display === 'none' || panelStyle.visibility === 'hidden' || panelStyle.pointerEvents === 'none';
          if (maskInert && panelInert) return false;
        }
      }
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
};

export const releaseTransientOverlayLocks = () => {
  if (typeof document === 'undefined') return;
  // Never change document-level interaction state while a genuinely active
  // overlay owns it.
  if (hasVisibleBlockingOverlay()) return;

  // Ant Design / rc-drawer may keep a faded or stale mask mounted until a
  // transition completes. Make non-visible remnants strictly inert so they can
  // never absorb clicks and freeze the page.
  document.querySelectorAll<HTMLElement>('.ant-drawer-mask, .ant-modal-mask').forEach((mask) => {
    const parentDrawer = mask.closest('.ant-drawer');
    const staleClosedDrawer = parentDrawer && !parentDrawer.classList.contains('ant-drawer-open');
    if ((staleClosedDrawer || !isElementVisible(mask)) && mask.style.pointerEvents !== 'none') {
      mask.style.pointerEvents = 'none';
    }
  });
  document.querySelectorAll<HTMLElement>('.ant-drawer:not(.ant-drawer-open) .ant-drawer-content-wrapper').forEach((panel) => {
    if (panel.style.pointerEvents !== 'none') panel.style.pointerEvents = 'none';
  });

  document.documentElement.style.pointerEvents = '';
  document.documentElement.style.overflow = '';
  document.documentElement.style.overflowY = '';
  document.body.style.pointerEvents = '';
  document.body.style.touchAction = '';
  document.body.style.userSelect = '';

  document.body.classList.remove('ant-scrolling-effect');
  document.body.style.overflow = '';
  document.body.style.overflowX = '';
  document.body.style.overflowY = '';
  document.body.style.position = '';
  document.body.style.width = '';
  document.body.style.paddingRight = '';
  document.body.style.paddingLeft = '';
};

export const scheduleOverlayLockRelease = (delay = 180) => {
  if (typeof window === 'undefined') return undefined;
  const timers = [delay, delay + 180, delay + 420].map((timeout) => window.setTimeout(() => {
    if (typeof window === 'undefined') return;
    releaseTransientOverlayLocks();
    window.requestAnimationFrame(() => releaseTransientOverlayLocks());
  }, timeout));
  return () => timers.forEach((timer) => window.clearTimeout(timer));
};
