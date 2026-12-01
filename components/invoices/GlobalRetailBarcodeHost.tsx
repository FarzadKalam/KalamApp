import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { MODULES } from '../../moduleRegistry';
import { supabase } from '../../supabaseClient';
import { BRANDING_UPDATED_EVENT } from '../../theme/brandTheme';
import { appFeedback } from '../../utils/appFeedback';
import { hasQrScanFeature } from '../../utils/saasPlanFeatures';
import { hasCurrentOrgPlanModule } from '../../utils/saasPlanModules';
import {
  LOCAL_SCANNER_INPUT, RETAIL_BARCODE_CONTEXT, RETAIL_BARCODE_INPUT, type RetailBarcodeContext, type ScannerPayload,
  classifyScannerPayload, findProductByRetailBarcode, installRetailBarcodeReader,
  parseInternalRecordScan, publishRetailBarcode,
} from '../../utils/retailBarcode';

type Props = {
  orgId: string;
  canLookupProduct: boolean;
  canCreate: boolean;
  canOpenRecord: (moduleId: string) => boolean;
};

export default function GlobalRetailBarcodeHost({ orgId, canLookupProduct, canCreate, canOpenRecord }: Props) {
  const location = useLocation();
  const route = useRef(location);
  route.current = location;
  const canOpen = useRef(canOpenRecord);
  canOpen.current = canOpenRecord;

  useEffect(() => {
    const controller = new AbortController();
    let stopReader: (() => void) | undefined;
    let settingsRevision = 0;
    let productsInPlan = false;
    const handleInput = async (event: Event) => {
      const payload = (event as CustomEvent<ScannerPayload>).detail;
      if (!payload) return;
      if (payload.fromKeyboardScanner && !window.dispatchEvent(new CustomEvent(LOCAL_SCANNER_INPUT, {
        detail: payload, cancelable: true,
      }))) return;
      const scan = classifyScannerPayload(payload);
      const startingRoute = route.current;
      const startingSettings = settingsRevision;
      const isCurrent = () => !controller.signal.aborted && startingRoute.key === route.current.key && startingSettings === settingsRevision;
      const open = (path: string) => {
        if (isCurrent()) window.open(path, '_blank', 'noopener,noreferrer');
      };
      if (!scan.barcode || !canLookupProduct || !productsInPlan) {
        if (!scan.identifiedScan) return;
        const record = parseInternalRecordScan(scan.value, window.location.origin);
        if (record && (record.moduleId !== 'products' || productsInPlan)
          && Object.prototype.hasOwnProperty.call(MODULES, record.moduleId) && canOpen.current(record.moduleId)) {
          appFeedback.info({
            key: 'retail-barcode-result', title: 'کد یک رکورد کلام‌اپ',
            actions: [{ key: 'open', label: 'نمایش رکورد', onClick: () => open(record.path) }],
          });
          return;
        }
        appFeedback.info({ key: 'retail-barcode-result', title: 'این کد برای جست‌وجوی سراسری قابل استفاده نیست.' });
        return;
      }
      const context: RetailBarcodeContext = {};
      window.dispatchEvent(new CustomEvent(RETAIL_BARCODE_CONTEXT, { detail: context }));
      if (context.blocked) return;
      try {
        const product = await findProductByRetailBarcode(supabase, orgId, scan.barcode, controller.signal);
        if (!isCurrent()) return;
        if (product) {
          const addToCart = product.status === 'active' ? context.addToCart : undefined;
          const needsConfirmation = payload.fromKeyboardScanner && !scan.retailFormat;
          if (addToCart && !needsConfirmation && await addToCart(product)) return;
          if (!isCurrent()) return;
          appFeedback.info({
            key: 'retail-barcode-result',
            title: product.name || 'کالای اسکن‌شده',
            description: context.addToCart && product.status !== 'active' ? 'این کالا برای فروش فعال نیست.' : undefined,
            actions: addToCart && needsConfirmation
              ? [{ key: 'add', label: 'افزودن به سبد', onClick: async () => {
                if (isCurrent() && !await addToCart(product) && isCurrent()) {
                  appFeedback.info('برای افزودن به سبد فعلی، کالا را دوباره اسکن کنید.');
                }
              } }]
              : [{ key: 'open', label: 'نمایش کالا', onClick: () => open(`/products/${product.id}`) }],
          });
          return;
        }
        const productContext = Boolean(context.addToCart) || /^\/products(?:\/|$)/.test(startingRoute.pathname);
        if (!productContext && !scan.identifiedScan) return;
        appFeedback.info({
          key: 'retail-barcode-result',
          title: productContext ? 'کالایی با این بارکد پیدا نشد' : 'رکوردی برای این کد پیدا نشد',
          actions: productContext && canCreate ? [{ key: 'create', label: 'ثبت کالای جدید', onClick: () => open(`/products/create?barcode=${scan.barcode}`) }] : undefined,
        });
      } catch {
        if (isCurrent()) appFeedback.error({ key: 'retail-barcode-result', title: 'بررسی بارکد انجام نشد.' });
      }
    };
    const refreshSettings = async () => {
      const revision = ++settingsRevision;
      stopReader?.();
      stopReader = undefined;
      const [{ data, error }, inPlan, productsEnabled] = await Promise.all([
        supabase.from('company_settings').select('qr_scan_enabled').eq('org_id', orgId)
          .order('updated_at', { ascending: false }).limit(1).abortSignal(controller.signal).maybeSingle(),
        hasQrScanFeature(),
        hasCurrentOrgPlanModule('products', { defaultEnabled: true }),
      ]);
      if (controller.signal.aborted || revision !== settingsRevision || error || !data?.qr_scan_enabled || !inPlan) return;
      productsInPlan = productsEnabled;
      const stopKeys = installRetailBarcodeReader(publishRetailBarcode);
      window.addEventListener(RETAIL_BARCODE_INPUT, handleInput);
      stopReader = () => {
        stopKeys();
        window.removeEventListener(RETAIL_BARCODE_INPUT, handleInput);
      };
    };
    const sync = () => { void refreshSettings().catch(() => undefined); };
    sync();
    window.addEventListener(BRANDING_UPDATED_EVENT, sync);
    return () => {
      controller.abort();
      stopReader?.();
      window.removeEventListener(BRANDING_UPDATED_EVENT, sync);
    };
  }, [orgId, canCreate, canLookupProduct]);

  return null;
}
