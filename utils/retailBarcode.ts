import { digitsToEnglish } from './persianSearchText';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuidLikeValue } from './optionHelpers';

export const RETAIL_BARCODE_INPUT = 'kalam:retail-barcode-input';
export const RETAIL_BARCODE_CONTEXT = 'kalam:retail-barcode-context';
export const LOCAL_SCANNER_INPUT = 'kalam:local-scanner-input';
export const RETAIL_BARCODE_PREFIX = 'F9';
const SCAN_KEY_GAP_MS = 55;
const PREFIXED_KEY_GAP_MS = 350;

export const normalizeRetailBarcode = (value: unknown): string | null => {
  const digits = digitsToEnglish(value).trim();
  if (!/^(?:\d{8}|\d{12,14})$/.test(digits)) return null;
  const code = digits.padStart(14, '0');
  const sum = [...code].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 1 : 3), 0);
  // Restricted-circulation, refund and coupon codes have their own checkout flows.
  if (!/[1-9]/.test(code) || sum % 10 !== 0 || /^0(?:02|04|05|2\d|98\d|99)/.test(code)) return null;
  return code;
};

export type BarcodedProduct = {
  id: string;
  name: string;
  status: string;
  image_url: string | null;
  sell_price: number | null;
  stock: number | null;
  main_unit: string | null;
};

export type RetailBarcodeContext = {
  blocked?: boolean;
  addToCart?: (product: BarcodedProduct) => Promise<boolean>;
};

export type ScannerPayload = { raw: string; format?: string; identifiedScan?: boolean; fromKeyboardScanner?: boolean };

export const classifyScannerPayload = ({ raw, format, identifiedScan }: ScannerPayload) => {
  const text = String(raw || '').trim();
  const aim = /^\]([A-Za-z]\d)/.exec(text);
  const value = aim ? text.slice(3) : text;
  const retailFormat = Boolean(aim
    ? /^(E0|E4)$/.test(aim[1])
    : (format && /^(EAN_8|EAN_13|UPC_A)$/.test(format)) || (format === 'ITF' && value.length === 14));
  const barcode = !retailFormat && (format || aim) ? null : normalizeRetailBarcode(value);
  return { barcode, retailFormat, value, identifiedScan: Boolean(identifiedScan || format || aim) };
};

export const parseInternalRecordScan = (value: string, origin: string) => {
  try {
    const url = new URL(value, origin);
    const parts = url.pathname.split('/').filter(Boolean);
    const [moduleId, recordId] = parts;
    if (url.origin === origin && parts.length === 2 && /^[a-z][a-z0-9_]*$/.test(moduleId) && isUuidLikeValue(recordId)) {
      return { moduleId, recordId, path: url.pathname };
    }
  } catch { /* This can be an opaque code. */ }
  return null;
};

export const publishRetailBarcode = (payload: ScannerPayload) =>
  window.dispatchEvent(new CustomEvent(RETAIL_BARCODE_INPUT, { detail: payload }));

export async function findProductByRetailBarcode(supabase: SupabaseClient, orgId: string, barcode: string, signal?: AbortSignal) {
  const query = supabase.from('products')
    .select('id,name,status,image_url,sell_price,stock,main_unit')
    .eq('org_id', orgId)
    .eq('retail_barcode', barcode)
    .limit(1);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw error;
  return data as BarcodedProduct | null;
}

export const installRetailBarcodeReader = (handleScan: (payload: ScannerPayload) => void) => {
  let buffer = '';
  let prefixed = false;
  let lastKeyAt = 0;

  const reset = () => { buffer = ''; prefixed = false; lastKeyAt = 0; };
  const keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) {
      reset();
      return;
    }
    const now = performance.now();
    if (now - lastKeyAt > (prefixed ? PREFIXED_KEY_GAP_MS : SCAN_KEY_GAP_MS)) reset();
    const target = event.target;
    if (target instanceof Element && target.closest('[data-local-scanner]')) {
      if (event.key === RETAIL_BARCODE_PREFIX) event.preventDefault();
      reset();
      return;
    }
    if (event.key === RETAIL_BARCODE_PREFIX) {
      event.preventDefault();
      event.stopPropagation();
      reset();
      prefixed = true;
      lastKeyAt = now;
      return;
    }
    if (!prefixed && target instanceof Element && target.closest(
      'input,textarea,select,button,a,[role="textbox"],[role="combobox"],[contenteditable]:not([contenteditable="false"])'
    )) {
      reset();
      return;
    }
    if (event.key === 'Enter') {
      const payload = { raw: buffer, identifiedScan: prefixed, fromKeyboardScanner: true };
      const dispatch = Boolean(buffer && (prefixed || normalizeRetailBarcode(buffer)));
      if (prefixed || dispatch) {
        event.preventDefault();
        event.stopPropagation();
      }
      reset();
      if (dispatch) handleScan(payload);
      return;
    }
    const digit = digitsToEnglish(event.key);
    if (event.key === 'Escape' || (!prefixed && (!/^\d$/.test(digit) || buffer.length >= 14))) {
      reset();
      return;
    }
    if (prefixed) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (prefixed && event.key.length !== 1) return;
    if (buffer.length < 512) buffer += digit;
    lastKeyAt = now;
  };

  window.addEventListener('keydown', keydown, true);
  window.addEventListener('blur', reset);
  return () => {
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('blur', reset);
  };
};
