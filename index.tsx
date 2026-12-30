import "./index.css";
import { resolveSmartThemeMode, THEME_STORAGE_KEY } from "./theme/brandTheme";
import { applyBrandingRuntime, getSafeInitialBranding, loadRuntimeBranding, persistRuntimeBranding } from "./utils/brandingRuntime";
import { isCustomerPortalPath } from "./utils/customerPortalRouting";

const container = document.getElementById("root");

const shouldUseStandalonePublicBootstrap = (pathname: string) => {
  const normalizedPath = String(pathname || "").split(/[?#]/)[0] || "/";
  return (
    normalizedPath.startsWith("/inquiry")
    || normalizedPath.startsWith("/i/")
    || normalizedPath.startsWith("/d/")
    || normalizedPath === "/payment/callback"
    || normalizedPath === "/instagram/callback"
    || normalizedPath.startsWith("/site/")
    || normalizedPath.startsWith("/card/")
    || isCustomerPortalPath(normalizedPath)
  );
};

const bootstrapAndRender = async () => {
  const useStandalonePublicBootstrap = shouldUseStandalonePublicBootstrap(window.location.pathname);
  if (!useStandalonePublicBootstrap && !isMarketingHost && (window as any)?.Capacitor?.Plugins?.TazeAlerts?.consumeRoute) {
    try {
      const [{ consumeInitialNativeRoute }, { getSelectedOrganizationId }] = await Promise.all([
        import("./utils/nativeAlertActions"),
        import("./utils/organizationContext"),
      ]);
      const pending = await consumeInitialNativeRoute(150);
      if (pending?.route) {
        const activeOrg = getSelectedOrganizationId();
        if (!pending.org || !activeOrg || pending.org === activeOrg) {
          window.history.replaceState(null, "", pending.route);
        } else {
          (window as any).__TAZE_PENDING_NATIVE_ROUTE__ = pending;
        }
      }
    } catch {
      // Never block app startup if native route inspection fails.
    }
  }
  const appModulePromise = useStandalonePublicBootstrap
    ? import("./publicRouteApp")
    : isMarketingHost
      ? import("./marketingSiteApp")
      : import("./initDayjs").then(() => import("./App"));
  const runtimeBrandingPromise = loadRuntimeBranding()
    .then((runtimeBranding) => {
      persistRuntimeBranding(runtimeBranding);
      return runtimeBranding;
    })
    .catch(() => undefined);

  const bootstrapModule = await appModulePromise;
  const mount = "mountMarketingSiteApp" in bootstrapModule
    ? bootstrapModule.mountMarketingSiteApp
    : "mountPublicRouteApp" in bootstrapModule
      ? bootstrapModule.mountPublicRouteApp
      : bootstrapModule.mountApp;
  mount(container!);
  // index.html hides crawler content before first paint; noscript restores it
  // for readers without JavaScript. Never show that content as a loading page.
  window.requestAnimationFrame(() => {
    document.documentElement.classList.add("js");
  });
  if (!useStandalonePublicBootstrap) {
    await runtimeBrandingPromise;
  }
};

applyBrandingRuntime(getSafeInitialBranding());

const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
const initialDarkMode = savedTheme === "dark" || (savedTheme !== "light" && resolveSmartThemeMode() === "dark");
const isMarketingHost = /^(www\.)?tazesystem\.ir$/i.test(window.location.hostname);
document.documentElement.classList.toggle("dark", !isMarketingHost && initialDarkMode);

const isStandalonePwa = () => {
  const byMedia = window.matchMedia?.("(display-mode: standalone)")?.matches;
  const byNavigator = Boolean((window.navigator as any)?.standalone);
  return Boolean(byMedia || byNavigator);
};

const persistInstalledPwaStorage = () => {
  if (!isStandalonePwa()) return;
  if (!("storage" in navigator) || typeof navigator.storage?.persist !== "function") return;
  void navigator.storage.persist().catch(() => undefined);
};

const DYNAMIC_IMPORT_FAILURE_PATTERN = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i;

const isDynamicImportFailure = (reason: unknown) => {
  const message = reason instanceof Error ? reason.message : String(reason || "");
  return DYNAMIC_IMPORT_FAILURE_PATTERN.test(message);
};

const recoverFromDynamicImportFailure = () => {
  // هنگام جابه‌جایی build یا قطع گذرای شبکه، ممکن است فایل chunk موردنیازِ
  // صفحه در همان لحظه دریافت نشود. یک بازخوانی کنترل‌شده شِل تازه را می‌گیرد؛
  // marker از حلقهٔ بازخوانی در اتصال واقعاً خراب جلوگیری می‌کند.
  const reloadMarker = `tazesystem:dynamic-import-reload:${__TAZESYSTEM_APP_VERSION__}`;
  try {
    if (window.sessionStorage.getItem(reloadMarker)) return;
    window.sessionStorage.setItem(reloadMarker, "1");
  } catch {
    // اگر Session Storage در دسترس نباشد، مرورگر باز هم یک تلاش بازیابی دارد.
  }
  window.location.reload();
};

if (import.meta.env.PROD) {
  window.addEventListener("vite:preloadError", (event) => {
    if (!isDynamicImportFailure(event.payload)) return;
    event.preventDefault();
    recoverFromDynamicImportFailure();
  });

  window.addEventListener("unhandledrejection", (event) => {
    if (!isDynamicImportFailure(event.reason)) return;
    event.preventDefault();
    recoverFromDynamicImportFailure();
  });
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const serviceWorkerUrl = `${import.meta.env.BASE_URL}sw.js?v=${encodeURIComponent(__TAZESYSTEM_APP_VERSION__)}`;
    void navigator.serviceWorker
      .register(serviceWorkerUrl, { updateViaCache: "none" })
      .then((registration) => {
        void registration.update().catch(() => undefined);
        persistInstalledPwaStorage();
      })
      .catch(() => undefined);
  });
}

void bootstrapAndRender().catch((error) => {
  if (isDynamicImportFailure(error)) recoverFromDynamicImportFailure();
  const placeholder = document.querySelector('.app-startup-placeholder');
  if (!placeholder) return;
  placeholder.setAttribute('aria-label', 'بارگذاری سامانه انجام نشد');
  const retryLink = document.createElement('a');
  retryLink.href = window.location.href;
  retryLink.textContent = 'تلاش دوباره برای بارگذاری سامانه';
  placeholder.replaceChildren(retryLink);
});
