import { describe, expect, it } from 'vitest';
import {
  buildWooOrderLineItemRef,
  buildWooProductEndpoint,
  formatWooVariationName,
  isWooProductExternalId,
  parseWooExternalProductId,
} from './woo-variations';

describe('WooCommerce variation helpers', () => {
  it('accepts both simple product IDs and parent:variation composite IDs', () => {
    expect(isWooProductExternalId('120')).toBe(true);
    expect(isWooProductExternalId('120:455')).toBe(true);
    expect(isWooProductExternalId('120:')).toBe(false);
    expect(isWooProductExternalId('abc')).toBe(false);
  });

  it('parses simple and variation IDs cleanly', () => {
    expect(parseWooExternalProductId('120')).toEqual({
      parentId: '120',
      variationId: null,
      isVariation: false,
    });
    expect(parseWooExternalProductId('120:455')).toEqual({
      parentId: '120',
      variationId: '455',
      isVariation: true,
    });
    expect(parseWooExternalProductId('invalid')).toBeNull();
  });

  it('builds the correct WooCommerce REST endpoint for simple products and variations', () => {
    expect(buildWooProductEndpoint('120')).toBe('products/120');
    expect(buildWooProductEndpoint('120:455')).toBe('products/120/variations/455');
    expect(() => buildWooProductEndpoint('bad')).toThrow();
  });

  it('formats Persian variation display names from parent name and attributes', () => {
    expect(
      formatWooVariationName('کارت ویزیت', {
        id: 455,
        attributes: [
          { name: 'روکش', option: 'سلفون مات' },
          { name: 'تیراژ', option: '۱۰۰۰ عدد' },
        ],
      })
    ).toBe('کارت ویزیت (روکش: سلفون مات، تیراژ: ۱۰۰۰ عدد)');
  });

  it('builds WooCommerce order line item references with variation_id when linked to a variation', () => {
    expect(buildWooOrderLineItemRef('120')).toEqual({ product_id: 120 });
    expect(buildWooOrderLineItemRef('120:455')).toEqual({ product_id: 120, variation_id: 455 });
  });
});
