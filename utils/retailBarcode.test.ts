import { describe, expect, it, vi } from 'vitest';
import {
  classifyScannerPayload, installRetailBarcodeReader, normalizeRetailBarcode, parseInternalRecordScan,
} from './retailBarcode';

describe('retail barcode identification', () => {
  it('normalizes EAN and equivalent UPC forms without losing leading zeros', () => {
    expect(normalizeRetailBarcode('۴۰۰۶۳۸۱۳۳۳۹۳۱')).toBe('04006381333931');
    expect(normalizeRetailBarcode('036000291452')).toBe(normalizeRetailBarcode('0036000291452'));
    expect(normalizeRetailBarcode('4006381333930')).toBeNull();
    expect(normalizeRetailBarcode('2000000000008')).toBeNull();
    expect(normalizeRetailBarcode('9900000000004')).toBeNull();
  });

  it('keeps numeric QR codes and external URLs out of product lookup', () => {
    expect(classifyScannerPayload({ raw: ']E04006381333931' }).barcode).toBe('04006381333931');
    expect(classifyScannerPayload({ raw: ']E34006381333931' }).barcode).toBeNull();
    expect(classifyScannerPayload({ raw: ']Q14006381333931' }).barcode).toBeNull();
    expect(classifyScannerPayload({ raw: '4006381333931', format: 'QR_CODE' }).barcode).toBeNull();
    const path = '/shelves/10000000-0000-4000-8000-000000000001';
    expect(parseInternalRecordScan(path, 'https://app.example')?.moduleId).toBe('shelves');
    expect(parseInternalRecordScan(`https://external.example${path}`, 'https://app.example')).toBeNull();
  });
});

describe('keyboard scanner routing', () => {
  const press = (target: EventTarget, key: string) => target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );

  it('lets ordinary typing and explicitly focused scanner controls own their input', () => {
    const callback = vi.fn();
    const stop = installRetailBarcodeReader(callback);
    const input = document.body.appendChild(document.createElement('input'));
    try {
      for (const key of '4006381333931') expect(press(input, key)).toBe(true);
      expect(press(input, 'Enter')).toBe(true);
      input.setAttribute('data-local-scanner', '');
      press(input, 'F9');
      for (const key of '4006381333931') expect(press(input, key)).toBe(true);
      expect(press(input, 'Enter')).toBe(true);
      expect(callback).not.toHaveBeenCalled();
    } finally {
      input.remove();
      stop();
    }
  });

  it('captures the complete prefixed QR without typing it into an open form', () => {
    const callback = vi.fn();
    const stop = installRetailBarcodeReader(callback);
    const input = document.body.appendChild(document.createElement('input'));
    const raw = ']Q1https://app.example/shelves/10000000-0000-4000-8000-000000000001';
    try {
      expect(press(input, 'F9')).toBe(false);
      for (const key of raw) expect(press(input, key)).toBe(false);
      expect(press(input, 'Enter')).toBe(false);
      expect(callback).toHaveBeenCalledWith({ raw, identifiedScan: true, fromKeyboardScanner: true });
    } finally {
      input.remove();
      stop();
    }
  });
});
