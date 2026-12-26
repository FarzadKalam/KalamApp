import { describe, expect, it } from 'vitest';
import { buildQrSvgData, buildQrSvgPath } from './simpleQrSvg';

describe('simpleQrSvg', () => {
  it('generates a valid QR matrix with finder patterns for APK download URLs', () => {
    const url = 'https://app.tazesystem.ir/downloads/tazesystem-android-4.47.0.apk';
    const data = buildQrSvgData(url);

    expect(data.version).toBeGreaterThanOrEqual(3);
    expect(data.size).toBe(17 + data.version * 4);
    expect(data.modules.length).toBe(data.size);
    expect(data.modules[0].length).toBe(data.size);

    // Top-left finder pattern center 3x3 is all dark; corners are dark.
    expect(data.modules[0][0]).toBe(true);
    expect(data.modules[6][6]).toBe(true);
    expect(data.modules[3][3]).toBe(true);
    expect(data.modules[1][1]).toBe(false);

    // Top-right and bottom-left finder pattern centers
    expect(data.modules[3][data.size - 4]).toBe(true);
    expect(data.modules[data.size - 4][3]).toBe(true);

    // Dark module required by QR spec
    expect(data.modules[data.size - 8][8]).toBe(true);

    const path = buildQrSvgPath(data);
    expect(path.startsWith('M')).toBe(true);
    expect(path.length).toBeGreaterThan(200);
  });

  it('throws cleanly when payload exceeds version 10 L capacity', () => {
    expect(() => buildQrSvgData('a'.repeat(300))).toThrow();
  });
});
