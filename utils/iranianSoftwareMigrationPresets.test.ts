import { describe, expect, it } from 'vitest';
import {
  applyCurrencyConversion,
  generateSqlServerExtractorScript,
  getSoftwarePresetById,
  IRANIAN_SOFTWARE_PRESETS,
} from './iranianSoftwareMigrationPresets';

describe('iranianSoftwareMigrationPresets', () => {
  it('includes all core Iranian software presets', () => {
    const ids = IRANIAN_SOFTWARE_PRESETS.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(['mahak', 'sepidar', 'holoo', 'baran', 'hesabfa', 'dasht', 'parsian', 'ghias', 'parmis', 'general_excel']),
    );
  });

  it('applies currency conversion accurately', () => {
    expect(applyCurrencyConversion(150000, 'none')).toBe(150000);
    expect(applyCurrencyConversion(150000, 'irr_to_irt')).toBe(15000);
    expect(applyCurrencyConversion(15000, 'irt_to_irr')).toBe(150000);
  });

  it('generates a strictly read-only SQL Server extractor script', () => {
    const script = generateSqlServerExtractorScript('sepidar');
    expect(script).toContain('ApplicationIntent=ReadOnly');
    expect(script).toContain('SELECT TOP (100000)');
    expect(script).not.toMatch(/^\s*(DELETE|UPDATE|DROP|ALTER|TRUNCATE)\s+/im);
    expect(getSoftwarePresetById('sepidar')?.nameFa).toBe('سپیدار سیستم');
  });
});
